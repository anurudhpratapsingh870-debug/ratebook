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
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, getOptionalAuthHeaders, handleFirestoreError, OperationType } from './firebase';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  type DisputeRecord,
  type WorkspaceSettingsRecord,
} from './sampleSuiteData';
import type { InvoiceAuditHistoryRecord } from './invoiceGuard';
import type { SkuCrosswalkEntry, StoreProductRecord } from './marginAndErp';
import type { PersistedInvoiceDraft } from './pipelineAdapters';
import type { RfqBasketRequirement, RfqVendorQuote, SavedRfqScenario } from './rfqLeveling';
import type {
  AnonymizedBenchmarkContribution,
  BenchmarkRegion,
  BenchmarkVertical,
} from './benchmarkEngine';
import type { SyncedBillAuditStatus, SyncedBillRecord, SyncedBillSource } from './quickbooksBridge';
import { createSafeRecordId, normalizeCurrencyCode } from './vendorHistory';

export interface WorkspaceDraftsPayload {
  rfqBasket: RfqBasketRequirement[];
  rfqQuotes: RfqVendorQuote[];
  rfqSourceLabel: string | null;
  savedRfqScenarios?: SavedRfqScenario[];
  storeProducts: StoreProductRecord[];
  skuCrosswalk?: SkuCrosswalkEntry[];
  invoiceDraft: PersistedInvoiceDraft | null;
  invoiceAuditHistory?: InvoiceAuditHistoryRecord[];
}

export async function listUserDisputes(
  uid: string,
  orgId?: string,
  isSharedOrg?: boolean
): Promise<DisputeRecord[]> {
  const path = 'disputes';
  try {
    const q = isSharedOrg && orgId
      ? query(collection(db, path), where('orgId', '==', orgId), limit(50))
      : query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const rawUpdatedAt = data.updatedAt as
        | { toDate?: () => Date }
        | string
        | undefined;
      let updatedAtIso = '';
      if (rawUpdatedAt && typeof rawUpdatedAt === 'object' && typeof rawUpdatedAt.toDate === 'function') {
        updatedAtIso = rawUpdatedAt.toDate().toISOString().slice(0, 10);
      } else if (typeof rawUpdatedAt === 'string' && rawUpdatedAt.length >= 10) {
        updatedAtIso = rawUpdatedAt.slice(0, 10);
      } else {
        updatedAtIso = new Date().toISOString().slice(0, 10);
      }
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        orgId: data.orgId ? String(data.orgId) : undefined,
        vendorId: String(data.vendorId ?? ''),
        vendorName: String(data.vendorName ?? 'Supplier'),
        type: (data.type as DisputeRecord['type']) || 'price_hike',
        referenceLabel: String(data.referenceLabel ?? 'Dispute'),
        currency: normalizeCurrencyCode(String(data.currency ?? 'USD')),
        claimedAmount: typeof data.claimedAmount === 'number' ? data.claimedAmount : 0,
        recoveredAmount: typeof data.recoveredAmount === 'number' ? data.recoveredAmount : 0,
        status: (data.status as DisputeRecord['status']) || 'draft',
        approvalStatus: (data.approvalStatus as DisputeRecord['approvalStatus']) || 'pending',
        counterOfferNote: String(data.counterOfferNote ?? ''),
        emailSubject: String(data.emailSubject ?? ''),
        emailBody: String(data.emailBody ?? ''),
        qboVendorCreditId:
          typeof data.qboVendorCreditId === 'string' && data.qboVendorCreditId
            ? data.qboVendorCreditId
            : undefined,
        updatedAtIso,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDisputeRecord(
  uid: string,
  input: Omit<DisputeRecord, 'id' | 'ownerId' | 'updatedAtIso'>,
  orgId?: string,
  ownerIdOverride?: string
): Promise<DisputeRecord> {
  const disputeId = createSafeRecordId('disp');
  const path = `disputes/${disputeId}`;
  const docOwnerId = ownerIdOverride || uid;
  const payload: Record<string, unknown> = {
    ownerId: docOwnerId,
    vendorId: input.vendorId.slice(0, 128),
    vendorName: input.vendorName.trim().slice(0, 120) || 'Supplier',
    type: input.type,
    referenceLabel: input.referenceLabel.trim().slice(0, 160) || 'Price Dispute',
    currency: normalizeCurrencyCode(input.currency),
    claimedAmount: Math.max(0, Math.min(100_000_000, Number(input.claimedAmount) || 0)),
    recoveredAmount: Math.max(0, Math.min(100_000_000, Number(input.recoveredAmount) || 0)),
    status: input.status,
    approvalStatus: input.approvalStatus,
    counterOfferNote: input.counterOfferNote.slice(0, 600),
    emailSubject: input.emailSubject.slice(0, 200),
    emailBody: input.emailBody.slice(0, 4000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const resolvedOrgId = orgId || input.orgId;
  if (resolvedOrgId) {
    payload.orgId = resolvedOrgId;
  }

  try {
    await setDoc(doc(db, 'disputes', disputeId), payload);
    return {
      ...input,
      id: disputeId,
      ownerId: docOwnerId,
      orgId: resolvedOrgId,
      currency: String(payload.currency),
      updatedAtIso: new Date().toISOString().slice(0, 10),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDisputeNegotiation(
  disputeId: string,
  patch: {
    status: DisputeRecord['status'];
    recoveredAmount: number;
    counterOfferNote: string;
  }
): Promise<void> {
  const path = `disputes/${disputeId}`;
  try {
    await updateDoc(doc(db, 'disputes', disputeId), {
      status: patch.status,
      recoveredAmount: Math.max(0, Math.min(100_000_000, Number(patch.recoveredAmount) || 0)),
      counterOfferNote: patch.counterOfferNote.slice(0, 600),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDisputeApproval(
  disputeId: string,
  approvalStatus: DisputeRecord['approvalStatus']
): Promise<void> {
  const path = `disputes/${disputeId}`;
  try {
    await updateDoc(doc(db, 'disputes', disputeId), {
      approvalStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDisputeVendorCredit(
  disputeId: string,
  patch: {
    qboVendorCreditId: string;
    status: DisputeRecord['status'];
    recoveredAmount: number;
  }
): Promise<void> {
  const path = `disputes/${disputeId}`;
  try {
    await updateDoc(doc(db, 'disputes', disputeId), {
      qboVendorCreditId: patch.qboVendorCreditId.slice(0, 128),
      status: patch.status,
      recoveredAmount: Math.max(0, Math.min(100_000_000, Number(patch.recoveredAmount) || 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDisputeRecord(disputeId: string): Promise<void> {
  const path = `disputes/${disputeId}`;
  try {
    await deleteDoc(doc(db, 'disputes', disputeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadWorkspaceSettings(uid: string): Promise<WorkspaceSettingsRecord> {
  const path = `workspaceSettings/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'workspaceSettings', uid));
    if (!snap.exists()) {
      return {
        ...DEFAULT_WORKSPACE_SETTINGS,
        inboundAlias: `audit+${uid.slice(0, 8).toLowerCase()}@inbound.ratebook.app`,
      };
    }
    const data = snap.data();
    return {
      inboundAlias: String(data.inboundAlias ?? DEFAULT_WORKSPACE_SETTINGS.inboundAlias),
      inboundWebhookToken: String(data.inboundWebhookToken ?? DEFAULT_WORKSPACE_SETTINGS.inboundWebhookToken),
      alertMinHikePct: typeof data.alertMinHikePct === 'number' ? data.alertMinHikePct : 5,
      alertMinOvercharge: typeof data.alertMinOvercharge === 'number' ? data.alertMinOvercharge : 50,
      alertOnShrinkflation: Boolean(data.alertOnShrinkflation ?? true),
      alertOnSurcharges: Boolean(data.alertOnSurcharges ?? true),
      slackWebhookUrl: String(data.slackWebhookUrl ?? ''),
      notifyEmailEnabled: Boolean(data.notifyEmailEnabled ?? true),
      outboundWebhookUrl: String(data.outboundWebhookUrl ?? ''),
      outboundWebhookSecret: String(data.outboundWebhookSecret ?? ''),
      outboundWebhookEnabled: Boolean(data.outboundWebhookEnabled ?? false),
      outboundWebhookEvents: Array.isArray(data.outboundWebhookEvents)
        ? (data.outboundWebhookEvents as WorkspaceSettingsRecord['outboundWebhookEvents']).slice(0, 10)
        : DEFAULT_WORKSPACE_SETTINGS.outboundWebhookEvents,
      targetMarginFloorPct: typeof data.targetMarginFloorPct === 'number' ? data.targetMarginFloorPct : 48,
      baseCurrency: normalizeCurrencyCode(String(data.baseCurrency ?? 'USD')),
      invoiceToleranceAmount:
        typeof data.invoiceToleranceAmount === 'number' ? data.invoiceToleranceAmount : 0.05,
      invoiceTolerancePct:
        typeof data.invoiceTolerancePct === 'number' ? data.invoiceTolerancePct : 0,
      monthlyAiExtractions:
        typeof data.monthlyAiExtractions === 'number' ? data.monthlyAiExtractions : 0,
      aiUsageMonth: String(data.aiUsageMonth ?? new Date().toISOString().slice(0, 7)),
      benchmarkOptIn: Boolean(data.benchmarkOptIn ?? false),
      workspaceVertical: (['foodservice', 'wholesale_distribution', 'retail_cpg', 'manufacturing'].includes(
        String(data.workspaceVertical ?? '')
      )
        ? data.workspaceVertical
        : 'wholesale_distribution') as WorkspaceSettingsRecord['workspaceVertical'],
      workspaceRegion: (['us_northeast', 'us_midwest', 'us_west', 'us_south', 'eu_uk', 'global'].includes(
        String(data.workspaceRegion ?? '')
      )
        ? data.workspaceRegion
        : 'us_northeast') as WorkspaceSettingsRecord['workspaceRegion'],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveWorkspaceSettings(
  uid: string,
  settings: WorkspaceSettingsRecord
): Promise<void> {
  const path = `workspaceSettings/${uid}`;
  const validEvents = Array.isArray(settings.outboundWebhookEvents)
    ? settings.outboundWebhookEvents.slice(0, 10)
    : DEFAULT_WORKSPACE_SETTINGS.outboundWebhookEvents;
  const payload = {
    uid,
    inboundAlias: settings.inboundAlias.slice(0, 160),
    inboundWebhookToken: settings.inboundWebhookToken ? settings.inboundWebhookToken.slice(0, 128) : '',
    alertMinHikePct: Math.max(0, Math.min(100, Number(settings.alertMinHikePct) || 0)),
    alertMinOvercharge: Math.max(0, Math.min(1_000_000, Number(settings.alertMinOvercharge) || 0)),
    alertOnShrinkflation: Boolean(settings.alertOnShrinkflation),
    alertOnSurcharges: Boolean(settings.alertOnSurcharges),
    slackWebhookUrl: settings.slackWebhookUrl.trim().slice(0, 400),
    notifyEmailEnabled: Boolean(settings.notifyEmailEnabled),
    outboundWebhookUrl: (settings.outboundWebhookUrl || '').trim().slice(0, 400),
    outboundWebhookSecret: (settings.outboundWebhookSecret || '').trim().slice(0, 128),
    outboundWebhookEnabled: Boolean(settings.outboundWebhookEnabled),
    outboundWebhookEvents: validEvents,
    targetMarginFloorPct: Math.max(5, Math.min(95, Number(settings.targetMarginFloorPct) || 48)),
    baseCurrency: normalizeCurrencyCode(settings.baseCurrency),
    invoiceToleranceAmount: Math.max(0, Math.min(10000, Number(settings.invoiceToleranceAmount) || 0.05)),
    invoiceTolerancePct: Math.max(0, Math.min(100, Number(settings.invoiceTolerancePct) || 0)),
    monthlyAiExtractions: Math.max(0, Math.floor(Number(settings.monthlyAiExtractions) || 0)),
    aiUsageMonth: (settings.aiUsageMonth || new Date().toISOString().slice(0, 7)).slice(0, 10),
    benchmarkOptIn: Boolean(settings.benchmarkOptIn ?? false),
    workspaceVertical: settings.workspaceVertical ?? 'wholesale_distribution',
    workspaceRegion: settings.workspaceRegion ?? 'us_northeast',
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'workspaceSettings', uid);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        inboundAlias: payload.inboundAlias,
        inboundWebhookToken: payload.inboundWebhookToken,
        alertMinHikePct: payload.alertMinHikePct,
        alertMinOvercharge: payload.alertMinOvercharge,
        alertOnShrinkflation: payload.alertOnShrinkflation,
        alertOnSurcharges: payload.alertOnSurcharges,
        slackWebhookUrl: payload.slackWebhookUrl,
        notifyEmailEnabled: payload.notifyEmailEnabled,
        outboundWebhookUrl: payload.outboundWebhookUrl,
        outboundWebhookSecret: payload.outboundWebhookSecret,
        outboundWebhookEnabled: payload.outboundWebhookEnabled,
        outboundWebhookEvents: payload.outboundWebhookEvents,
        targetMarginFloorPct: payload.targetMarginFloorPct,
        baseCurrency: payload.baseCurrency,
        invoiceToleranceAmount: payload.invoiceToleranceAmount,
        invoiceTolerancePct: payload.invoiceTolerancePct,
        monthlyAiExtractions: payload.monthlyAiExtractions,
        aiUsageMonth: payload.aiUsageMonth,
        benchmarkOptIn: payload.benchmarkOptIn,
        workspaceVertical: payload.workspaceVertical,
        workspaceRegion: payload.workspaceRegion,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadWorkspaceDrafts(uid: string): Promise<WorkspaceDraftsPayload | null> {
  const path = `workspaceDrafts/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'workspaceDrafts', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      rfqBasket: Array.isArray(data.rfqBasket) ? (data.rfqBasket as RfqBasketRequirement[]) : [],
      rfqQuotes: Array.isArray(data.rfqQuotes) ? (data.rfqQuotes as RfqVendorQuote[]) : [],
      rfqSourceLabel:
        typeof data.rfqSourceLabel === 'string' && data.rfqSourceLabel ? data.rfqSourceLabel : null,
      savedRfqScenarios: Array.isArray(data.savedRfqScenarios)
        ? (data.savedRfqScenarios as SavedRfqScenario[])
        : [],
      storeProducts: Array.isArray(data.storeProducts)
        ? (data.storeProducts as StoreProductRecord[])
        : [],
      skuCrosswalk: Array.isArray(data.skuCrosswalk)
        ? (data.skuCrosswalk as SkuCrosswalkEntry[])
        : [],
      invoiceDraft:
        data.invoiceDraft && typeof data.invoiceDraft === 'object'
          ? (data.invoiceDraft as PersistedInvoiceDraft)
          : null,
      invoiceAuditHistory: Array.isArray(data.invoiceAuditHistory)
        ? (data.invoiceAuditHistory as InvoiceAuditHistoryRecord[])
        : [],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function saveWorkspaceDrafts(
  uid: string,
  drafts: WorkspaceDraftsPayload
): Promise<void> {
  const path = `workspaceDrafts/${uid}`;
  const cleanInvoiceDraft = drafts.invoiceDraft
    ? stripUndefinedDeep({
        vendorId: String(drafts.invoiceDraft.vendorId ?? '').slice(0, 128),
        rateCardId: String(drafts.invoiceDraft.rateCardId ?? '').slice(0, 128),
        invoiceNumber: String(drafts.invoiceDraft.invoiceNumber ?? '').slice(0, 80),
        invoiceDate: String(drafts.invoiceDraft.invoiceDate ?? '').slice(0, 20),
        lines: Array.isArray(drafts.invoiceDraft.lines)
          ? drafts.invoiceDraft.lines.slice(0, 300)
          : [],
      })
    : null;

  const payload = {
    uid,
    rfqBasket: stripUndefinedDeep(drafts.rfqBasket.slice(0, 200)),
    rfqQuotes: stripUndefinedDeep(drafts.rfqQuotes.slice(0, 25)),
    rfqSourceLabel: drafts.rfqSourceLabel ? drafts.rfqSourceLabel.slice(0, 200) : null,
    savedRfqScenarios: stripUndefinedDeep((drafts.savedRfqScenarios ?? []).slice(0, 20)),
    storeProducts: stripUndefinedDeep(drafts.storeProducts.slice(0, 500)),
    skuCrosswalk: stripUndefinedDeep((drafts.skuCrosswalk ?? []).slice(0, 250)),
    invoiceDraft: cleanInvoiceDraft,
    invoiceAuditHistory: stripUndefinedDeep((drafts.invoiceAuditHistory ?? []).slice(0, 50)),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'workspaceDrafts', uid);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        rfqBasket: payload.rfqBasket,
        rfqQuotes: payload.rfqQuotes,
        rfqSourceLabel: payload.rfqSourceLabel,
        savedRfqScenarios: payload.savedRfqScenarios,
        storeProducts: payload.storeProducts,
        skuCrosswalk: payload.skuCrosswalk,
        invoiceDraft: payload.invoiceDraft,
        invoiceAuditHistory: payload.invoiceAuditHistory,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserSyncedBills(
  uid: string,
  orgId?: string,
  isSharedOrg?: boolean
): Promise<SyncedBillRecord[]> {
  const path = 'syncedBills';
  try {
    const q = isSharedOrg && orgId
      ? query(collection(db, path), where('orgId', '==', orgId), limit(60))
      : query(collection(db, path), where('ownerId', '==', uid), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        orgId: data.orgId ? String(data.orgId) : undefined,
        source: (data.source as SyncedBillSource) || 'quickbooks',
        externalBillId: String(data.externalBillId ?? d.id),
        vendorId: String(data.vendorId ?? ''),
        vendorName: String(data.vendorName ?? 'Supplier'),
        invoiceNumber: String(data.invoiceNumber ?? 'BILL'),
        billDate: String(data.billDate ?? new Date().toISOString().slice(0, 10)).slice(0, 10),
        currency: normalizeCurrencyCode(String(data.currency ?? 'USD')),
        totalBilled: typeof data.totalBilled === 'number' ? data.totalBilled : 0,
        overchargeAmount: typeof data.overchargeAmount === 'number' ? data.overchargeAmount : 0,
        shrinkflationCount: typeof data.shrinkflationCount === 'number' ? data.shrinkflationCount : 0,
        auditStatus: (data.auditStatus as SyncedBillAuditStatus) || 'pending',
        qboVendorCreditId:
          typeof data.qboVendorCreditId === 'string' && data.qboVendorCreditId
            ? data.qboVendorCreditId
            : undefined,
        lines: Array.isArray(data.lines) ? data.lines : [],
        createdAtIso: new Date().toISOString().slice(0, 10),
        updatedAtIso: new Date().toISOString().slice(0, 10),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertSyncedBill(
  uid: string,
  bill: SyncedBillRecord,
  orgId?: string,
  ownerIdOverride?: string
): Promise<void> {
  const safeId = bill.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || createSafeRecordId('bill');
  const path = `syncedBills/${safeId}`;
  const cleanLines = stripUndefinedDeep(bill.lines.slice(0, 200));
  const docOwnerId = ownerIdOverride || uid;
  const resolvedOrgId = orgId || bill.orgId;

  try {
    const ref = doc(db, 'syncedBills', safeId);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ownerId: docOwnerId,
        ...(resolvedOrgId ? { orgId: resolvedOrgId } : {}),
        source: bill.source,
        externalBillId: bill.externalBillId.slice(0, 128),
        vendorId: bill.vendorId.slice(0, 128),
        vendorName: bill.vendorName.slice(0, 120) || 'Supplier',
        invoiceNumber: bill.invoiceNumber.slice(0, 80) || 'BILL',
        billDate: bill.billDate.slice(0, 10),
        currency: normalizeCurrencyCode(bill.currency),
        totalBilled: Math.max(0, Math.min(100_000_000, Number(bill.totalBilled) || 0)),
        overchargeAmount: Math.max(0, Math.min(100_000_000, Number(bill.overchargeAmount) || 0)),
        shrinkflationCount: Math.max(0, Math.min(300, Math.floor(Number(bill.shrinkflationCount) || 0))),
        auditStatus: bill.auditStatus,
        ...(bill.qboVendorCreditId ? { qboVendorCreditId: bill.qboVendorCreditId.slice(0, 128) } : {}),
        lines: cleanLines,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        totalBilled: Math.max(0, Math.min(100_000_000, Number(bill.totalBilled) || 0)),
        overchargeAmount: Math.max(0, Math.min(100_000_000, Number(bill.overchargeAmount) || 0)),
        shrinkflationCount: Math.max(0, Math.min(300, Math.floor(Number(bill.shrinkflationCount) || 0))),
        auditStatus: bill.auditStatus,
        ...(bill.qboVendorCreditId
          ? { qboVendorCreditId: bill.qboVendorCreditId.slice(0, 128) }
          : {}),
        lines: cleanLines,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function publishBenchmarkContributions(
  uid: string,
  rows: AnonymizedBenchmarkContribution[]
): Promise<number> {
  let written = 0;
  for (const row of rows.slice(0, 60)) {
    const safeId = row.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    if (!safeId) continue;
    const path = `benchmarkContributions/${safeId}`;
    try {
      await setDoc(doc(db, 'benchmarkContributions', safeId), {
        ownerId: uid,
        vertical: row.vertical,
        region: row.region,
        distributorKey: row.distributorKey.slice(0, 64),
        canonicalSkuKey: row.canonicalSkuKey.slice(0, 64),
        normalizedUnit: row.normalizedUnit.slice(0, 24),
        effectiveUnitPriceUsd: Math.max(0.0001, Math.min(1_000_000, row.effectiveUnitPriceUsd)),
        observedMonth: row.observedMonth.slice(0, 7),
        updatedAt: serverTimestamp(),
      });
      written += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
  return written;
}

export async function listBenchmarkPoolByVertical(
  vertical: BenchmarkVertical
): Promise<AnonymizedBenchmarkContribution[]> {
  const path = 'benchmarkContributions';
  try {
    const q = query(collection(db, path), where('vertical', '==', vertical), limit(250));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? ''),
        vertical: (data.vertical as BenchmarkVertical) || vertical,
        region: (data.region as BenchmarkRegion) || 'us_northeast',
        distributorKey: String(data.distributorKey ?? ''),
        canonicalSkuKey: String(data.canonicalSkuKey ?? ''),
        normalizedUnit: String(data.normalizedUnit ?? 'unit'),
        effectiveUnitPriceUsd: Number(data.effectiveUnitPriceUsd ?? 0),
        observedMonth: String(data.observedMonth ?? ''),
        updatedAtIso: new Date().toISOString().slice(0, 10),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function purgeUserBenchmarkContributions(uid: string): Promise<number> {
  const path = 'benchmarkContributions';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(150));
    const snap = await getDocs(q);
    let deleted = 0;
    for (const d of snap.docs) {
      await deleteDoc(d.ref);
      deleted += 1;
    }
    return deleted;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -------------------------------------------------------------
// Server-side Aggregated Benchmark API (k-anonymity pool)
// -------------------------------------------------------------

export interface ServerBenchmarkContributionItem {
  distributorName: string;
  canonicalSkuKey: string;
  normalizedUnit: string;
  effectiveUnitPriceUsd: number;
  observedMonth: string;
}

export interface ServerBenchmarkSkuQuery {
  normalizedSku: string;
  rawSku: string;
  name: string;
  normalizedUnit: string;
  userUnitPriceUsd: number;
  monthlyQty: number;
}

export interface ServerBenchmarkResponse {
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  distributorKey: string;
  distinctContributors: number;
  minCohortRequired: number;
  cohortUnlocked: boolean;
  rows: Array<{
    normalizedSku: string;
    rawSku: string;
    name: string;
    unit: string;
    userUnitPriceUsd: number;
    monthlyQty: number;
    cohortBuyerCount: number;
    p25UnitPriceUsd: number;
    medianUnitPriceUsd: number;
    p75UnitPriceUsd: number;
    userDiffPctVsMedian: number;
    potentialAnnualSavingsUsd: number;
    isOverpaying: boolean;
  }>;
  totalAnnualRenegotiationUpsideUsd: number;
}

export async function contributeServerBenchmarks(params: {
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  contributions: ServerBenchmarkContributionItem[];
}): Promise<{ success: boolean; insertedCount: number }> {
  const headers = await getOptionalAuthHeaders();
  const res = await fetch('/api/benchmarks/contribute', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `Failed to contribute benchmarks: ${res.status}`);
  }
  return res.json() as Promise<{ success: boolean; insertedCount: number }>;
}

export async function queryServerBenchmarks(params: {
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  distributorName: string;
  skus: ServerBenchmarkSkuQuery[];
}): Promise<ServerBenchmarkResponse> {
  const headers = await getOptionalAuthHeaders();
  const res = await fetch('/api/benchmarks/query', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `Failed to query benchmarks: ${res.status}`);
  }
  const body = (await res.json()) as { success: boolean; data: ServerBenchmarkResponse };
  return body.data;
}

export async function purgeServerBenchmarks(): Promise<{ success: boolean; deletedCount: number }> {
  const headers = await getOptionalAuthHeaders();
  const res = await fetch('/api/benchmarks/purge', {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `Failed to purge benchmarks: ${res.status}`);
  }
  return res.json() as Promise<{ success: boolean; deletedCount: number }>;
}

