import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { SAMPLE_VENDOR_BUNDLES } from './sampleVendors';
import type { ColumnMapping } from './types';
import {
  chunkArray,
  createSafeRecordId,
  MAX_EMAIL_LEN,
  MAX_FILENAME_LEN,
  MAX_MONTHLY_QTY,
  MAX_SNAPSHOT_ITEMS,
  MAX_SNAPSHOT_LABEL_LEN,
  MAX_VENDOR_CATEGORY_LEN,
  MAX_VENDOR_NAME_LEN,
  MAX_VENDOR_NOTES_LEN,
  normalizeCurrencyCode,
  sanitizeColumnMapping,
  sanitizeDocId,
  SNAPSHOT_CHUNK_SIZE,
  sortSnapshotsChronologically,
  type CatalogSnapshotRecord,
  type SnapshotSkuItem,
  type VendorRecord,
} from './vendorHistory';

function sanitizeSnapshotItems(items: SnapshotSkuItem[], fallbackCurrency: string): SnapshotSkuItem[] {
  return items.slice(0, MAX_SNAPSHOT_ITEMS).map((item) => ({
    rawSku: String(item.rawSku ?? '').slice(0, 120) || 'SKU',
    normalizedSku: String(item.normalizedSku ?? '').slice(0, 120) || 'SKU',
    name: String(item.name ?? '').slice(0, 200) || 'Item',
    price: Number.isFinite(item.price) ? Number(item.price.toFixed(4)) : 0,
    packQty: Number.isFinite(item.packQty) && item.packQty > 0 ? item.packQty : 1,
    packUnit: String(item.packUnit ?? 'unit').slice(0, 24) || 'unit',
    unitCost: Number.isFinite(item.unitCost) ? Number(item.unitCost.toFixed(4)) : 0,
    currency: normalizeCurrencyCode(item.currency || fallbackCurrency),
    ...(typeof item.netContentTotal === 'number' && Number.isFinite(item.netContentTotal)
      ? {
          netContentTotal: item.netContentTotal,
          netContentDimension: item.netContentDimension ?? null,
          netContentDisplay: item.netContentDisplay ? String(item.netContentDisplay).slice(0, 48) : undefined,
        }
      : {}),
  }));
}

export async function syncUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = (user.displayName ?? '').slice(0, 120);
  const email = (user.email ?? '').slice(0, MAX_EMAIL_LEN);
  const photoURL = (user.photoURL ?? '').slice(0, 500);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserVendors(
  uid: string,
  orgId?: string,
  isSharedOrg?: boolean
): Promise<VendorRecord[]> {
  const path = 'vendors';
  try {
    const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    const baseConstraint = isSharedOrg && orgId ? where('orgId', '==', orgId) : where('ownerId', '==', uid);
    for (let page = 0; page < 10; page++) {
      const q: Query<DocumentData> = cursor
        ? query(collection(db, path), baseConstraint, startAfter(cursor), limit(50))
        : query(collection(db, path), baseConstraint, limit(50));
      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      allDocs.push(...snap.docs);
      if (snap.docs.length < 50) break;
      cursor = snap.docs[snap.docs.length - 1];
    }

    const vendors: VendorRecord[] = allDocs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        orgId: typeof data.orgId === 'string' && data.orgId ? data.orgId : undefined,
        name: String(data.name ?? 'Unnamed Vendor'),
        category: String(data.category ?? ''),
        currency: normalizeCurrencyCode(String(data.currency ?? 'USD')),
        contactEmail: String(data.contactEmail ?? ''),
        notes: String(data.notes ?? ''),
        defaultMapping: sanitizeColumnMapping(data.defaultMapping),
        snapshotCount: typeof data.snapshotCount === 'number' ? data.snapshotCount : 0,
        latestSnapshotDate: String(data.latestSnapshotDate ?? ''),
        latestSkuCount: typeof data.latestSkuCount === 'number' ? data.latestSkuCount : 0,
      };
    });
    vendors.sort((a, b) => a.name.localeCompare(b.name));
    return vendors;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadVendorDetail(
  uid: string,
  vendorId: string,
  ownerIdOverride?: string
): Promise<{
  snapshots: CatalogSnapshotRecord[];
  skuVolumes: Record<string, number>;
}> {
  const snapshotsPath = `vendors/${vendorId}/snapshots`;
  const volumesPath = `vendors/${vendorId}/skuVolumes`;
  const targetOwnerId = ownerIdOverride || uid;

  let snapshots: CatalogSnapshotRecord[] = [];
  let skuVolumes: Record<string, number> = {};

  try {
    const snapDocsAll: QueryDocumentSnapshot<DocumentData>[] = [];
    let snapCursor: QueryDocumentSnapshot<DocumentData> | null = null;
    for (let page = 0; page < 10; page++) {
      const snapQ: Query<DocumentData> = snapCursor
        ? query(
            collection(db, 'vendors', vendorId, 'snapshots'),
            where('ownerId', '==', targetOwnerId),
            startAfter(snapCursor),
            limit(50)
          )
        : query(
            collection(db, 'vendors', vendorId, 'snapshots'),
            where('ownerId', '==', targetOwnerId),
            limit(50)
          );
      const snapPage: QuerySnapshot<DocumentData> = await getDocs(snapQ);
      snapDocsAll.push(...snapPage.docs);
      if (snapPage.docs.length < 50) break;
      snapCursor = snapPage.docs[snapPage.docs.length - 1];
    }

    const hydrated = await Promise.all(
      snapDocsAll.map(async (d) => {
        const data = d.data();
        const inlineItems = Array.isArray(data.items) ? (data.items as SnapshotSkuItem[]) : [];
        const expectedSkuCount = typeof data.skuCount === 'number' ? data.skuCount : inlineItems.length;
        const expectedChunks = typeof data.chunkCount === 'number' ? data.chunkCount : 0;

        let allItems = inlineItems;
        if (expectedChunks > 0 || expectedSkuCount > inlineItems.length) {
          const chunkQ = query(
            collection(db, 'vendors', vendorId, 'snapshots', d.id, 'chunks'),
            where('ownerId', '==', targetOwnerId),
            limit(25)
          );
          const chunkDocs = await getDocs(chunkQ);
          const sortedChunks = chunkDocs.docs
            .map((cd) => cd.data())
            .sort((a, b) => Number(a.chunkIndex ?? 0) - Number(b.chunkIndex ?? 0));
          for (const chunkData of sortedChunks) {
            if (Array.isArray(chunkData.items)) {
              allItems = allItems.concat(chunkData.items as SnapshotSkuItem[]);
            }
          }
        }

        return {
          id: d.id,
          ownerId: String(data.ownerId ?? targetOwnerId),
          vendorId: String(data.vendorId ?? vendorId),
          label: String(data.label ?? 'Catalog Snapshot'),
          effectiveDate: String(data.effectiveDate ?? '2026-01-01'),
          fileName: String(data.fileName ?? 'catalog.csv'),
          currency: normalizeCurrencyCode(String(data.currency ?? 'USD')),
          skuCount: expectedSkuCount,
          items: allItems,
        };
      })
    );
    snapshots = sortSnapshotsChronologically(hydrated);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, snapshotsPath);
  }

  try {
    const volDocsAll: QueryDocumentSnapshot<DocumentData>[] = [];
    let volCursor: QueryDocumentSnapshot<DocumentData> | null = null;
    for (let page = 0; page < 15; page++) {
      const volQ: Query<DocumentData> = volCursor
        ? query(
            collection(db, 'vendors', vendorId, 'skuVolumes'),
            where('ownerId', '==', targetOwnerId),
            startAfter(volCursor),
            limit(200)
          )
        : query(
            collection(db, 'vendors', vendorId, 'skuVolumes'),
            where('ownerId', '==', targetOwnerId),
            limit(200)
          );
      const volPage: QuerySnapshot<DocumentData> = await getDocs(volQ);
      volDocsAll.push(...volPage.docs);
      if (volPage.docs.length < 200) break;
      volCursor = volPage.docs[volPage.docs.length - 1];
    }

    const nextVols: Record<string, number> = {};
    for (const d of volDocsAll) {
      const data = d.data();
      const key = String(data.normalizedSku ?? d.id);
      const qty = typeof data.monthlyQty === 'number' ? data.monthlyQty : 0;
      nextVols[key] = qty;
    }
    skuVolumes = nextVols;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, volumesPath);
  }

  return { snapshots, skuVolumes };
}

export async function createVendor(
  uid: string,
  input: {
    name: string;
    category: string;
    currency: string;
    contactEmail: string;
    notes: string;
    defaultMapping?: ColumnMapping;
    orgId?: string;
    ownerIdOverride?: string;
  }
): Promise<VendorRecord> {
  const vendorId = createSafeRecordId('vendor');
  const path = `vendors/${vendorId}`;
  const cleanMapping = sanitizeColumnMapping(input.defaultMapping);
  const currency = normalizeCurrencyCode(input.currency);
  const ownerId = input.ownerIdOverride || uid;

  const payload: Record<string, unknown> = {
    ownerId,
    ...(input.orgId ? { orgId: input.orgId } : {}),
    name: input.name.trim().slice(0, MAX_VENDOR_NAME_LEN),
    category: input.category.trim().slice(0, MAX_VENDOR_CATEGORY_LEN),
    currency,
    contactEmail: input.contactEmail.trim().slice(0, MAX_EMAIL_LEN),
    notes: input.notes.trim().slice(0, MAX_VENDOR_NOTES_LEN),
    defaultMapping: cleanMapping,
    snapshotCount: 0,
    latestSnapshotDate: '',
    latestSkuCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'vendors', vendorId), payload);
    return {
      id: vendorId,
      ownerId,
      ...(input.orgId ? { orgId: input.orgId } : {}),
      name: String(payload.name),
      category: String(payload.category),
      currency: String(payload.currency),
      contactEmail: String(payload.contactEmail),
      notes: String(payload.notes),
      defaultMapping: cleanMapping,
      snapshotCount: 0,
      latestSnapshotDate: '',
      latestSkuCount: 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateVendorProfile(
  vendorId: string,
  patch: Partial<{
    name: string;
    category: string;
    currency: string;
    contactEmail: string;
    notes: string;
  }>
): Promise<void> {
  const path = `vendors/${vendorId}`;
  try {
    const updatePayload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.name !== undefined) {
      updatePayload.name = patch.name.trim().slice(0, MAX_VENDOR_NAME_LEN);
    }
    if (patch.category !== undefined) {
      updatePayload.category = patch.category.trim().slice(0, MAX_VENDOR_CATEGORY_LEN);
    }
    if (patch.currency !== undefined) {
      updatePayload.currency = normalizeCurrencyCode(patch.currency);
    }
    if (patch.contactEmail !== undefined) {
      updatePayload.contactEmail = patch.contactEmail.trim().slice(0, MAX_EMAIL_LEN);
    }
    if (patch.notes !== undefined) {
      updatePayload.notes = patch.notes.trim().slice(0, MAX_VENDOR_NOTES_LEN);
    }
    await updateDoc(doc(db, 'vendors', vendorId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveVendorMapping(
  vendorId: string,
  mapping: ColumnMapping
): Promise<void> {
  const path = `vendors/${vendorId}`;
  try {
    await updateDoc(doc(db, 'vendors', vendorId), {
      defaultMapping: sanitizeColumnMapping(mapping),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveCatalogSnapshot(
  uid: string,
  vendor: VendorRecord,
  existingSnapshots: CatalogSnapshotRecord[],
  input: {
    label: string;
    effectiveDate: string;
    fileName: string;
    currency: string;
    items: SnapshotSkuItem[];
    mapping?: ColumnMapping;
  }
): Promise<CatalogSnapshotRecord> {
  const snapshotId = createSafeRecordId('snap');
  const path = `vendors/${vendor.id}/snapshots/${snapshotId}`;
  const docOwnerId = vendor.ownerId || uid;
  const currency = normalizeCurrencyCode(input.currency || vendor.currency);
  const cleanItems = sanitizeSnapshotItems(input.items, currency);
  const cleanLabel = input.label.trim().slice(0, MAX_SNAPSHOT_LABEL_LEN);
  const cleanFileName = input.fileName.trim().slice(0, MAX_FILENAME_LEN) || 'catalog.csv';

  const newSnap: CatalogSnapshotRecord = {
    id: snapshotId,
    ownerId: docOwnerId,
    vendorId: vendor.id,
    label: cleanLabel,
    effectiveDate: input.effectiveDate,
    fileName: cleanFileName,
    currency,
    skuCount: cleanItems.length,
    items: cleanItems,
  };

  const allSorted = sortSnapshotsChronologically([...existingSnapshots, newSnap]);
  const latest = allSorted[allSorted.length - 1];

  try {
    const chunks = chunkArray(cleanItems, SNAPSHOT_CHUNK_SIZE);
    const primaryItems = chunks[0] ?? [];
    const overflowChunks = chunks.slice(1);

    const batch = writeBatch(db);
    batch.set(doc(db, 'vendors', vendor.id, 'snapshots', snapshotId), {
      ownerId: docOwnerId,
      vendorId: vendor.id,
      label: newSnap.label,
      effectiveDate: newSnap.effectiveDate,
      fileName: newSnap.fileName,
      currency: newSnap.currency,
      skuCount: newSnap.skuCount,
      chunkCount: overflowChunks.length,
      items: primaryItems,
      createdAt: serverTimestamp(),
    });

    overflowChunks.forEach((chunkItems, idx) => {
      const chunkIndex = idx + 1;
      const chunkId = `chunk_${chunkIndex}`;
      batch.set(doc(db, 'vendors', vendor.id, 'snapshots', snapshotId, 'chunks', chunkId), {
        ownerId: docOwnerId,
        vendorId: vendor.id,
        snapshotId,
        chunkIndex,
        items: chunkItems,
        createdAt: serverTimestamp(),
      });
    });

    const vendorUpdate: Record<string, unknown> = {
      snapshotCount: Math.min(500, allSorted.length),
      latestSnapshotDate: latest.effectiveDate,
      latestSkuCount: latest.skuCount,
      updatedAt: serverTimestamp(),
    };
    if (input.mapping) {
      vendorUpdate.defaultMapping = sanitizeColumnMapping(input.mapping);
    }
    batch.update(doc(db, 'vendors', vendor.id), vendorUpdate);

    await batch.commit();
    return newSnap;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCatalogSnapshot(
  vendorId: string,
  snapshotId: string,
  remainingSnapshots: CatalogSnapshotRecord[],
  uid?: string
): Promise<void> {
  const path = `vendors/${vendorId}/snapshots/${snapshotId}`;
  const sorted = sortSnapshotsChronologically(remainingSnapshots);
  const latest = sorted.length > 0 ? sorted[sorted.length - 1] : null;

  try {
    const batch = writeBatch(db);
    if (uid) {
      const chunkSnap = await getDocs(
        query(
          collection(db, 'vendors', vendorId, 'snapshots', snapshotId, 'chunks'),
          where('ownerId', '==', uid),
          limit(25)
        )
      );
      chunkSnap.docs.forEach((cd) => batch.delete(cd.ref));
    }
    batch.delete(doc(db, 'vendors', vendorId, 'snapshots', snapshotId));
    batch.update(doc(db, 'vendors', vendorId), {
      snapshotCount: sorted.length,
      latestSnapshotDate: latest?.effectiveDate ?? '',
      latestSkuCount: latest?.skuCount ?? 0,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteVendorWorkspace(uid: string, vendorId: string): Promise<void> {
  const path = `vendors/${vendorId}`;
  try {
    const snapDocs: QueryDocumentSnapshot<DocumentData>[] = [];
    let snapCursor: QueryDocumentSnapshot<DocumentData> | null = null;
    for (let page = 0; page < 10; page++) {
      const snapQ: Query<DocumentData> = snapCursor
        ? query(
            collection(db, 'vendors', vendorId, 'snapshots'),
            where('ownerId', '==', uid),
            startAfter(snapCursor),
            limit(50)
          )
        : query(
            collection(db, 'vendors', vendorId, 'snapshots'),
            where('ownerId', '==', uid),
            limit(50)
          );
      const res: QuerySnapshot<DocumentData> = await getDocs(snapQ);
      snapDocs.push(...res.docs);
      if (res.docs.length < 50) break;
      snapCursor = res.docs[res.docs.length - 1];
    }

    const volDocs: QueryDocumentSnapshot<DocumentData>[] = [];
    let volCursor: QueryDocumentSnapshot<DocumentData> | null = null;
    for (let page = 0; page < 15; page++) {
      const volQ: Query<DocumentData> = volCursor
        ? query(
            collection(db, 'vendors', vendorId, 'skuVolumes'),
            where('ownerId', '==', uid),
            startAfter(volCursor),
            limit(200)
          )
        : query(
            collection(db, 'vendors', vendorId, 'skuVolumes'),
            where('ownerId', '==', uid),
            limit(200)
          );
      const res: QuerySnapshot<DocumentData> = await getDocs(volQ);
      volDocs.push(...res.docs);
      if (res.docs.length < 200) break;
      volCursor = res.docs[res.docs.length - 1];
    }

    const chunkDocLists = await Promise.all(
      snapDocs.map((sd) =>
        getDocs(
          query(
            collection(db, 'vendors', vendorId, 'snapshots', sd.id, 'chunks'),
            where('ownerId', '==', uid),
            limit(25)
          )
        )
      )
    );

    const refsToDelete = [
      ...chunkDocLists.flatMap((list) => list.docs.map((d) => d.ref)),
      ...snapDocs.map((d) => d.ref),
      ...volDocs.map((d) => d.ref),
      doc(db, 'vendors', vendorId),
    ];

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const batch = writeBatch(db);
      refsToDelete.slice(i, i + 400).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSkuVolume(
  uid: string,
  vendorId: string,
  normalizedSku: string,
  rawSku: string,
  monthlyQty: number,
  ownerIdOverride?: string
): Promise<void> {
  const skuKey = sanitizeDocId(normalizedSku, 'sku');
  const path = `vendors/${vendorId}/skuVolumes/${skuKey}`;
  const clampedQty = Math.max(0, Math.min(MAX_MONTHLY_QTY, Number.isFinite(monthlyQty) ? monthlyQty : 0));
  const ownerId = ownerIdOverride || uid;

  try {
    const ref = doc(db, 'vendors', vendorId, 'skuVolumes', skuKey);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ownerId,
        vendorId,
        normalizedSku: normalizedSku.slice(0, 128),
        rawSku: rawSku.slice(0, 128),
        monthlyQty: clampedQty,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        rawSku: rawSku.slice(0, 128),
        monthlyQty: clampedQty,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedSampleVendorsToCloud(uid: string): Promise<VendorRecord[]> {
  const path = 'vendors';
  try {
    const batch = writeBatch(db);
    const created: VendorRecord[] = [];

    // 2 vendors + 7 snapshots = 9 total documents (<= 10 docs quota efficiency guard)
    for (const bundle of SAMPLE_VENDOR_BUNDLES) {
      const vendorId = createSafeRecordId(bundle.vendor.id.replace('sample_', ''));
      const latestSnap = bundle.snapshots[bundle.snapshots.length - 1];

      batch.set(doc(db, 'vendors', vendorId), {
        ownerId: uid,
        name: bundle.vendor.name,
        category: bundle.vendor.category,
        currency: bundle.vendor.currency,
        contactEmail: bundle.vendor.contactEmail,
        notes: bundle.vendor.notes,
        defaultMapping: sanitizeColumnMapping(bundle.vendor.defaultMapping),
        snapshotCount: bundle.snapshots.length,
        latestSnapshotDate: latestSnap.effectiveDate,
        latestSkuCount: latestSnap.skuCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const snap of bundle.snapshots) {
        const snapId = createSafeRecordId('snap');
        batch.set(doc(db, 'vendors', vendorId, 'snapshots', snapId), {
          ownerId: uid,
          vendorId,
          label: snap.label,
          effectiveDate: snap.effectiveDate,
          fileName: snap.fileName,
          currency: snap.currency,
          skuCount: snap.items.length,
          items: sanitizeSnapshotItems(snap.items, snap.currency),
          createdAt: serverTimestamp(),
        });
      }

      created.push({
        ...bundle.vendor,
        id: vendorId,
        ownerId: uid,
        isSamplePreview: false,
      });
    }

    await batch.commit();
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAllUserCloudData(uid: string): Promise<void> {
  // 1. Delete all user-owned vendors and subcollections
  const userVendors = await listUserVendors(uid);
  for (const v of userVendors) {
    await deleteVendorWorkspace(uid, v.id);
  }

  // 2. Delete all disputes owned by user
  try {
    const dispQ = query(collection(db, 'disputes'), where('ownerId', '==', uid), limit(100));
    const dispDocs = await getDocs(dispQ);
    if (!dispDocs.empty) {
      const batch = writeBatch(db);
      dispDocs.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'disputes');
  }

  // 3. Delete syncedBills owned by user
  try {
    const billsQ = query(collection(db, 'syncedBills'), where('ownerId', '==', uid), limit(150));
    const billDocs = await getDocs(billsQ);
    if (!billDocs.empty) {
      const batch = writeBatch(db);
      billDocs.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'syncedBills');
  }

  // 4. Delete anonymized benchmarkContributions owned by user
  try {
    const benchQ = query(
      collection(db, 'benchmarkContributions'),
      where('ownerId', '==', uid),
      limit(150)
    );
    const benchDocs = await getDocs(benchQ);
    if (!benchDocs.empty) {
      const batch = writeBatch(db);
      benchDocs.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'benchmarkContributions');
  }

  // 5. Delete organization memberAccess and members before deleting parent organization doc
  // (members delete rule reads parent org ownership; auditLogs remain append-only per rules)
  const safeOrgSuffix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'workspace';
  const orgId = `org_${safeOrgSuffix}`;
  try {
    const accessQ = query(
      collection(db, 'organizations', orgId, 'memberAccess'),
      limit(100)
    );
    const accessDocs = await getDocs(accessQ);
    if (!accessDocs.empty) {
      const batch = writeBatch(db);
      accessDocs.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }

    const memQ = query(
      collection(db, 'organizations', orgId, 'members'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const memDocs = await getDocs(memQ);
    if (!memDocs.empty) {
      const batch = writeBatch(db);
      memDocs.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, 'organizations', orgId));
  } catch {
    // Ignore if org does not exist
  }

  // 5b. Delete user membership pointers (/users/{uid}/memberships)
  try {
    const userMemQ = query(collection(db, 'users', uid, 'memberships'), limit(50));
    const userMemDocs = await getDocs(userMemQ);
    if (!userMemDocs.empty) {
      const batch = writeBatch(db);
      userMemDocs.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch {
    // Ignore if not present
  }

  // 6. Delete workspaceSettings and workspaceDrafts
  try {
    await deleteDoc(doc(db, 'workspaceSettings', uid));
  } catch {
    // Ignore if not present
  }
  try {
    await deleteDoc(doc(db, 'workspaceDrafts', uid));
  } catch {
    // Ignore if not present
  }
}
