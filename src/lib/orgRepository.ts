import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  createDefaultOrganization,
  type AuditLogActionType,
  type AuditLogEntry,
  type OrganizationRecord,
  type OrgMemberRecord,
  type OrgMembershipSummary,
  type OrgRole,
} from './teamGovernance';
import type { BillingCadence, PlanTierId, SubscriptionStatus } from './billingPlans';
import { createSafeRecordId } from './vendorHistory';

export function getOrgDocId(uid: string): string {
  const safe = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'workspace';
  return `org_${safe}`;
}

export async function loadOrCreateOrganizationWorkspace(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<{
  organization: OrganizationRecord;
  members: OrgMemberRecord[];
  auditLogs: AuditLogEntry[];
}> {
  const orgId = getOrgDocId(params.uid);
  const orgPath = `organizations/${orgId}`;
  const orgRef = doc(db, 'organizations', orgId);

  try {
    const snap = await getDoc(orgRef);
    if (!snap.exists()) {
      const defaults = createDefaultOrganization({
        ownerId: params.uid,
        ownerEmail: params.email,
        ownerName: params.displayName,
      });
      const memberId = defaults.members[0].id;
      const logId = createSafeRecordId('log');

      const batch = writeBatch(db);
      // 1. Parent Organization doc
      batch.set(orgRef, {
        ownerId: params.uid,
        name: defaults.organization.name.slice(0, 120),
        planTier: defaults.organization.planTier,
        billingCadence: defaults.organization.billingCadence,
        billingStatus: defaults.organization.billingStatus,
        approvalThresholdAmount: defaults.organization.approvalThresholdAmount,
        requireApprovalOnShrinkflation: defaults.organization.requireApprovalOnShrinkflation,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // 2. Initial Member entry with memberUid
      batch.set(doc(db, 'organizations', orgId, 'members', memberId), {
        ownerId: params.uid,
        orgId,
        memberUid: params.uid,
        email: defaults.members[0].email.slice(0, 254),
        displayName: defaults.members[0].displayName.slice(0, 120),
        role: 'owner',
        status: 'active',
        invitedBy: defaults.members[0].email.slice(0, 254),
        joinedAtIso: defaults.members[0].joinedAtIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // 3. Synchronous owner access grant for subcollection/scoped rule evaluation
      batch.set(doc(db, 'organizations', orgId, 'memberAccess', params.uid), {
        ownerId: params.uid,
        orgId,
        memberUid: params.uid,
        email: defaults.members[0].email.slice(0, 254),
        displayName: defaults.members[0].displayName.slice(0, 120),
        role: 'owner',
        joinedAtIso: defaults.members[0].joinedAtIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // 4. Initial audit log
      batch.set(doc(db, 'organizations', orgId, 'auditLogs', logId), {
        ownerId: params.uid,
        orgId,
        actorEmail: defaults.members[0].email.slice(0, 254),
        actorName: defaults.members[0].displayName.slice(0, 120),
        actorRole: 'owner',
        action: 'policy_updated',
        targetLabel: 'Approval Governance Policy',
        detail: defaults.auditLogs[0].detail.slice(0, 600),
        createdAt: serverTimestamp(),
      });
      // 5. User-owned workspace directory entry for instant multi-workspace switcher
      batch.set(doc(db, 'users', params.uid, 'memberships', orgId), {
        uid: params.uid,
        orgId,
        ownerId: params.uid,
        orgName: defaults.organization.name.slice(0, 120),
        role: 'owner',
        joinedAtIso: defaults.members[0].joinedAtIso,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      return {
        organization: { ...defaults.organization, id: orgId },
        members: [{ ...defaults.members[0], memberUid: params.uid }],
        auditLogs: [{ ...defaults.auditLogs[0], id: logId }],
      };
    }

    const data = snap.data();
    const rawUpdated = data.updatedAt as { toDate?: () => Date } | undefined;
    const organization: OrganizationRecord = {
      id: orgId,
      ownerId: String(data.ownerId ?? params.uid),
      name: String(data.name ?? 'RateBook Procurement Workspace'),
      planTier: (data.planTier as PlanTierId) || 'free',
      billingCadence: (data.billingCadence as BillingCadence) || 'monthly',
      billingStatus: (data.billingStatus as SubscriptionStatus) || 'active',
      approvalThresholdAmount:
        typeof data.approvalThresholdAmount === 'number' ? data.approvalThresholdAmount : 1000,
      requireApprovalOnShrinkflation: Boolean(data.requireApprovalOnShrinkflation ?? true),
      stripeCustomerId: typeof data.stripeCustomerId === 'string' ? data.stripeCustomerId : undefined,
      updatedAtIso:
        rawUpdated && typeof rawUpdated.toDate === 'function'
          ? rawUpdated.toDate().toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10),
    };

    // Ensure owner has synchronous memberAccess and memberships entry backfilled if created prior to multi-seat update
    const memberAccessRef = doc(db, 'organizations', orgId, 'memberAccess', params.uid);
    const membershipRef = doc(db, 'users', params.uid, 'memberships', orgId);
    const [accessSnap, membershipSnap] = await Promise.all([
      getDoc(memberAccessRef).catch(() => null),
      getDoc(membershipRef).catch(() => null),
    ]);

    if (!accessSnap?.exists() || !membershipSnap?.exists()) {
      const today = new Date().toISOString().slice(0, 10);
      const backfillBatch = writeBatch(db);
      if (!accessSnap?.exists()) {
        backfillBatch.set(memberAccessRef, {
          ownerId: organization.ownerId,
          orgId,
          memberUid: params.uid,
          email: (params.email || 'owner@ratebook.app').slice(0, 254),
          displayName: (params.displayName || 'Workspace Owner').slice(0, 120),
          role: 'owner',
          joinedAtIso: today,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (!membershipSnap?.exists()) {
        backfillBatch.set(membershipRef, {
          uid: params.uid,
          orgId,
          ownerId: organization.ownerId,
          orgName: organization.name,
          role: 'owner',
          joinedAtIso: today,
          updatedAt: serverTimestamp(),
        });
      }
      await backfillBatch.commit().catch(() => {});
    }

    const [membersSnap, logsSnap] = await Promise.all([
      getDocs(query(collection(db, 'organizations', orgId, 'members'), limit(50))),
      getDocs(
        query(collection(db, 'organizations', orgId, 'auditLogs'), orderBy('createdAt', 'desc'), limit(60))
      ),
    ]);

    const members: OrgMemberRecord[] = membersSnap.docs.map((m) => {
      const md = m.data();
      return {
        id: m.id,
        email: String(md.email ?? ''),
        displayName: String(md.displayName ?? 'Member'),
        role: (md.role as OrgRole) || 'buyer',
        status: md.status === 'invited' ? 'invited' : 'active',
        invitedBy: String(md.invitedBy ?? ''),
        joinedAtIso: String(md.joinedAtIso ?? new Date().toISOString().slice(0, 10)),
        memberUid: typeof md.memberUid === 'string' && md.memberUid ? md.memberUid : undefined,
      };
    });

    const auditLogs: AuditLogEntry[] = logsSnap.docs.map((l) => {
      const ld = l.data();
      const rawCreated = ld.createdAt as { toDate?: () => Date } | undefined;
      return {
        id: l.id,
        actorEmail: String(ld.actorEmail ?? ''),
        actorName: String(ld.actorName ?? 'User'),
        actorRole: (ld.actorRole as OrgRole) || 'owner',
        action: (ld.action as AuditLogActionType) || 'policy_updated',
        targetLabel: String(ld.targetLabel ?? ''),
        detail: String(ld.detail ?? ''),
        createdAtIso:
          rawCreated && typeof rawCreated.toDate === 'function'
            ? rawCreated.toDate().toISOString()
            : new Date().toISOString(),
      };
    });

    return { organization, members, auditLogs };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, orgPath);
  }
}

export async function updateOrganizationPolicy(
  orgId: string,
  patch: {
    name?: string;
    approvalThresholdAmount?: number;
    requireApprovalOnShrinkflation?: boolean;
  }
): Promise<void> {
  const path = `organizations/${orgId}`;
  const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof patch.name === 'string' && patch.name.trim()) {
    updatePayload.name = patch.name.trim().slice(0, 120);
  }
  if (typeof patch.approvalThresholdAmount === 'number') {
    updatePayload.approvalThresholdAmount = Math.max(
      0,
      Math.min(10_000_000, Math.round(patch.approvalThresholdAmount * 100) / 100)
    );
  }
  if (typeof patch.requireApprovalOnShrinkflation === 'boolean') {
    updatePayload.requireApprovalOnShrinkflation = patch.requireApprovalOnShrinkflation;
  }
  try {
    await updateDoc(doc(db, 'organizations', orgId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateOrganizationPlan(
  _orgId: string,
  _patch: {
    planTier: PlanTierId;
    billingCadence: BillingCadence;
    billingStatus: SubscriptionStatus;
  }
): Promise<void> {
  // Billing tier mutations in Firestore are server/webhook verified to prevent client-side tier escalation.
  return Promise.resolve();
}

export async function inviteOrgMemberRecord(params: {
  ownerId: string;
  orgId: string;
  email: string;
  displayName: string;
  role: OrgRole;
  invitedBy: string;
}): Promise<OrgMemberRecord> {
  const memberId = createSafeRecordId('mem');
  const path = `organizations/${params.orgId}/members/${memberId}`;
  const joinedAtIso = new Date().toISOString().slice(0, 10);
  const cleanEmail = params.email.trim().toLowerCase().slice(0, 254);
  const cleanName = params.displayName.trim().slice(0, 120) || cleanEmail.split('@')[0] || 'Member';
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'members', memberId), {
      ownerId: params.ownerId,
      orgId: params.orgId,
      email: cleanEmail,
      displayName: cleanName,
      role: params.role,
      status: 'invited',
      invitedBy: params.invitedBy.trim().slice(0, 254),
      joinedAtIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: memberId,
      email: cleanEmail,
      displayName: cleanName,
      role: params.role,
      status: 'invited',
      invitedBy: params.invitedBy,
      joinedAtIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadOrganizationById(orgId: string): Promise<{
  organization: OrganizationRecord;
  members: OrgMemberRecord[];
  auditLogs: AuditLogEntry[];
}> {
  const orgPath = `organizations/${orgId}`;
  const orgRef = doc(db, 'organizations', orgId);

  try {
    const snap = await getDoc(orgRef);
    if (!snap.exists()) {
      throw new Error(`Workspace ${orgId} not found.`);
    }

    const data = snap.data();
    const rawUpdated = data.updatedAt as { toDate?: () => Date } | undefined;
    const organization: OrganizationRecord = {
      id: orgId,
      ownerId: String(data.ownerId ?? ''),
      name: String(data.name ?? 'RateBook Procurement Workspace'),
      planTier: (data.planTier as PlanTierId) || 'free',
      billingCadence: (data.billingCadence as BillingCadence) || 'monthly',
      billingStatus: (data.billingStatus as SubscriptionStatus) || 'active',
      approvalThresholdAmount:
        typeof data.approvalThresholdAmount === 'number' ? data.approvalThresholdAmount : 1000,
      requireApprovalOnShrinkflation: Boolean(data.requireApprovalOnShrinkflation ?? true),
      stripeCustomerId: typeof data.stripeCustomerId === 'string' ? data.stripeCustomerId : undefined,
      updatedAtIso:
        rawUpdated && typeof rawUpdated.toDate === 'function'
          ? rawUpdated.toDate().toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10),
    };

    const [membersSnap, logsSnap] = await Promise.all([
      getDocs(query(collection(db, 'organizations', orgId, 'members'), limit(50))),
      getDocs(
        query(collection(db, 'organizations', orgId, 'auditLogs'), orderBy('createdAt', 'desc'), limit(60))
      ),
    ]);

    const members: OrgMemberRecord[] = membersSnap.docs.map((m) => {
      const md = m.data();
      return {
        id: m.id,
        email: String(md.email ?? ''),
        displayName: String(md.displayName ?? 'Member'),
        role: (md.role as OrgRole) || 'buyer',
        status: md.status === 'invited' ? 'invited' : 'active',
        invitedBy: String(md.invitedBy ?? ''),
        joinedAtIso: String(md.joinedAtIso ?? new Date().toISOString().slice(0, 10)),
        memberUid: typeof md.memberUid === 'string' && md.memberUid ? md.memberUid : undefined,
      };
    });

    const auditLogs: AuditLogEntry[] = logsSnap.docs.map((l) => {
      const ld = l.data();
      const rawCreated = ld.createdAt as { toDate?: () => Date } | undefined;
      return {
        id: l.id,
        actorEmail: String(ld.actorEmail ?? ''),
        actorName: String(ld.actorName ?? 'User'),
        actorRole: (ld.actorRole as OrgRole) || 'owner',
        action: (ld.action as AuditLogActionType) || 'policy_updated',
        targetLabel: String(ld.targetLabel ?? ''),
        detail: String(ld.detail ?? ''),
        createdAtIso:
          rawCreated && typeof rawCreated.toDate === 'function'
            ? rawCreated.toDate().toISOString()
            : new Date().toISOString(),
      };
    });

    return { organization, members, auditLogs };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, orgPath);
  }
}

export async function listUserOrgMemberships(uid: string): Promise<OrgMembershipSummary[]> {
  const path = `users/${uid}/memberships`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'memberships'), limit(25)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        orgId: d.id,
        ownerId: String(data.ownerId ?? ''),
        orgName: String(data.orgName ?? 'Workspace'),
        role: (data.role as OrgRole) || 'buyer',
        joinedAtIso: String(data.joinedAtIso ?? new Date().toISOString().slice(0, 10)),
        isOwner: String(data.ownerId ?? '') === uid || data.role === 'owner',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function claimOrgInviteByEmail(params: {
  orgId: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<OrgMembershipSummary> {
  const cleanEmail = params.email.trim().toLowerCase();
  const today = new Date().toISOString().slice(0, 10);
  const memberAccessRef = doc(db, 'organizations', params.orgId, 'memberAccess', params.uid);

  // 1. Check if user already has active synchronous memberAccess
  const existingAccess = await getDoc(memberAccessRef);
  if (existingAccess.exists()) {
    const accessData = existingAccess.data();
    const orgSnap = await getDoc(doc(db, 'organizations', params.orgId));
    const orgName = orgSnap.data()?.name || 'Shared Workspace';
    const membership: OrgMembershipSummary = {
      orgId: params.orgId,
      ownerId: String(accessData.ownerId ?? ''),
      orgName,
      role: (accessData.role as OrgRole) || 'buyer',
      joinedAtIso: String(accessData.joinedAtIso ?? today),
      isOwner: String(accessData.ownerId ?? '') === params.uid || accessData.role === 'owner',
    };
    await setDoc(doc(db, 'users', params.uid, 'memberships', params.orgId), {
      uid: params.uid,
      orgId: params.orgId,
      ownerId: membership.ownerId,
      orgName: membership.orgName,
      role: membership.role,
      joinedAtIso: membership.joinedAtIso,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    return membership;
  }

  // 2. Locate pending invitation matching verified email
  const membersSnap = await getDocs(
    query(
      collection(db, 'organizations', params.orgId, 'members'),
      where('email', '==', cleanEmail),
      limit(10)
    )
  );
  const inviteDoc = membersSnap.docs.find((d) => d.data().status === 'invited');
  if (!inviteDoc) {
    throw new Error('No pending invitation found for your verified email address in this workspace.');
  }

  const inviteData = inviteDoc.data();
  const role = (inviteData.role as OrgRole) || 'buyer';
  const ownerId = String(inviteData.ownerId ?? '');
  const cleanDisplayName = params.displayName.trim().slice(0, 120) || cleanEmail.split('@')[0] || 'Member';

  // 3. Atomically claim invite: update members doc and create memberAccess doc
  const batch = writeBatch(db);
  batch.update(doc(db, 'organizations', params.orgId, 'members', inviteDoc.id), {
    status: 'active',
    memberUid: params.uid,
    displayName: cleanDisplayName,
    joinedAtIso: today,
    updatedAt: serverTimestamp(),
  });
  batch.set(memberAccessRef, {
    ownerId,
    orgId: params.orgId,
    memberUid: params.uid,
    inviteMemberId: inviteDoc.id,
    email: cleanEmail,
    displayName: cleanDisplayName,
    role,
    joinedAtIso: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  // 4. Now that user is verified member, read organization doc to populate membership
  const orgSnap = await getDoc(doc(db, 'organizations', params.orgId));
  const orgName = orgSnap.data()?.name || 'Shared Workspace';
  const summary: OrgMembershipSummary = {
    orgId: params.orgId,
    ownerId,
    orgName,
    role,
    joinedAtIso: today,
    isOwner: ownerId === params.uid || role === 'owner',
  };

  // 5. Store user-owned membership listing
  await setDoc(doc(db, 'users', params.uid, 'memberships', params.orgId), {
    uid: params.uid,
    orgId: params.orgId,
    ownerId,
    orgName,
    role,
    joinedAtIso: today,
    updatedAt: serverTimestamp(),
  });

  return summary;
}

export async function updateOrgMemberRoleRecord(
  orgId: string,
  memberId: string,
  role: OrgRole,
  memberUid?: string
): Promise<void> {
  const path = `organizations/${orgId}/members/${memberId}`;
  try {
    if (memberUid) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'organizations', orgId, 'members', memberId), {
        role,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'organizations', orgId, 'memberAccess', memberUid), {
        role,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'organizations', orgId, 'members', memberId), {
        role,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeOrgMemberRecord(
  orgId: string,
  memberId: string,
  memberUid?: string
): Promise<void> {
  const path = `organizations/${orgId}/members/${memberId}`;
  try {
    if (memberUid) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'organizations', orgId, 'members', memberId));
      batch.delete(doc(db, 'organizations', orgId, 'memberAccess', memberUid));
      await batch.commit();
    } else {
      await deleteDoc(doc(db, 'organizations', orgId, 'members', memberId));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function appendOrgAuditLog(params: {
  ownerId: string;
  orgId: string;
  actorEmail: string;
  actorName: string;
  actorRole: OrgRole;
  action: AuditLogActionType;
  targetLabel: string;
  detail: string;
}): Promise<AuditLogEntry> {
  const logId = createSafeRecordId('log');
  const path = `organizations/${params.orgId}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'auditLogs', logId), {
      ownerId: params.ownerId,
      orgId: params.orgId,
      actorEmail: params.actorEmail.trim().slice(0, 254) || 'buyer@ratebook.app',
      actorName: params.actorName.trim().slice(0, 120) || 'Workspace User',
      actorRole: params.actorRole,
      action: params.action,
      targetLabel: params.targetLabel.trim().slice(0, 180) || 'Workspace Event',
      detail: params.detail.trim().slice(0, 600),
      createdAt: serverTimestamp(),
    });
    return {
      id: logId,
      actorEmail: params.actorEmail,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: params.action,
      targetLabel: params.targetLabel,
      detail: params.detail,
      createdAtIso: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
