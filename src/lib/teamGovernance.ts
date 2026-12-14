import type { BillingCadence, PlanTierId, SubscriptionStatus } from './billingPlans';
import type { DisputeRecord } from './sampleSuiteData';

export type OrgRole = 'owner' | 'approver' | 'buyer' | 'viewer';

export type GovernanceAction =
  | 'edit_catalogs'
  | 'log_dispute'
  | 'approve_dispute'
  | 'manage_team'
  | 'manage_billing'
  | 'manage_settings'
  | 'export_data';

export interface OrgMemberRecord {
  id: string;
  email: string;
  displayName: string;
  role: OrgRole;
  status: 'active' | 'invited';
  invitedBy: string;
  joinedAtIso: string;
  memberUid?: string;
}

export interface OrgMembershipSummary {
  orgId: string;
  ownerId: string;
  orgName: string;
  role: OrgRole;
  joinedAtIso: string;
  isOwner: boolean;
}

export type AuditLogActionType =
  | 'member_invited'
  | 'member_role_changed'
  | 'member_removed'
  | 'policy_updated'
  | 'dispute_approved'
  | 'dispute_rejected'
  | 'dispute_logged'
  | 'plan_updated'
  | 'settings_updated';

export interface AuditLogEntry {
  id: string;
  actorEmail: string;
  actorName: string;
  actorRole: OrgRole;
  action: AuditLogActionType;
  targetLabel: string;
  detail: string;
  createdAtIso: string;
}

export interface OrganizationRecord {
  id: string;
  ownerId: string;
  name: string;
  planTier: PlanTierId;
  billingCadence: BillingCadence;
  billingStatus: SubscriptionStatus;
  approvalThresholdAmount: number;
  requireApprovalOnShrinkflation: boolean;
  stripeCustomerId?: string;
  updatedAtIso: string;
}

export const ROLE_META: Record<
  OrgRole,
  { label: string; shortLabel: string; summary: string; permissions: GovernanceAction[] }
> = {
  owner: {
    label: 'Workspace Owner',
    shortLabel: 'Owner',
    summary: 'Full access to procurement workflows, team roles, approval policy, and billing.',
    permissions: [
      'edit_catalogs',
      'log_dispute',
      'approve_dispute',
      'manage_team',
      'manage_billing',
      'manage_settings',
      'export_data',
    ],
  },
  approver: {
    label: 'Finance Approver',
    shortLabel: 'Approver',
    summary: 'Reviews and signs off on supplier disputes, credit memos, and audit compliance.',
    permissions: ['approve_dispute', 'export_data'],
  },
  buyer: {
    label: 'Procurement Buyer',
    shortLabel: 'Buyer',
    summary: 'Uploads price lists, audits invoices, levels RFQs, and logs claims for sign-off.',
    permissions: ['edit_catalogs', 'log_dispute', 'export_data'],
  },
  viewer: {
    label: 'Read-Only Analyst',
    shortLabel: 'Viewer',
    summary: 'Inspects dashboards, sparklines, and exports reports with no write mutations.',
    permissions: ['export_data'],
  },
};

export function canPerformAction(role: OrgRole, action: GovernanceAction): boolean {
  return ROLE_META[role]?.permissions.includes(action) ?? false;
}

export function doesDisputeRequireApproval(
  dispute: Pick<DisputeRecord, 'claimedAmount' | 'type'>,
  policy: Pick<OrganizationRecord, 'approvalThresholdAmount' | 'requireApprovalOnShrinkflation'>
): boolean {
  if (policy.requireApprovalOnShrinkflation && dispute.type === 'shrinkflation') {
    return true;
  }
  return dispute.claimedAmount >= Math.max(0, policy.approvalThresholdAmount);
}

export function canApproveSpecificDispute(
  role: OrgRole,
  dispute: Pick<DisputeRecord, 'claimedAmount' | 'type'>,
  policy: Pick<OrganizationRecord, 'approvalThresholdAmount' | 'requireApprovalOnShrinkflation'>
): { allowed: boolean; reason: string } {
  if (role === 'owner' || role === 'approver') {
    return { allowed: true, reason: `${ROLE_META[role].label} sign-off authority verified.` };
  }
  if (role === 'viewer') {
    return {
      allowed: false,
      reason: 'Read-Only Analysts cannot approve or modify supplier disputes.',
    };
  }
  // Buyer role: allowed to self-approve small claims below threshold unless shrinkflation lock applies
  const requiresFinance = doesDisputeRequireApproval(dispute, policy);
  if (!requiresFinance) {
    return {
      allowed: true,
      reason: `Under $${policy.approvalThresholdAmount.toLocaleString()} approval threshold.`,
    };
  }
  return {
    allowed: false,
    reason:
      policy.requireApprovalOnShrinkflation && dispute.type === 'shrinkflation'
        ? 'Policy requires Finance Approver or Owner sign-off on pack shrinkflation claims.'
        : `Claims at or above $${policy.approvalThresholdAmount.toLocaleString()} require a Finance Approver or Owner.`,
  };
}

export function createDefaultOrganization(params: {
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  orgName?: string;
}): {
  organization: OrganizationRecord;
  members: OrgMemberRecord[];
  auditLogs: AuditLogEntry[];
} {
  const today = new Date().toISOString().slice(0, 10);
  const orgId = `org_${params.ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'local'}`;
  const cleanEmail = params.ownerEmail.trim() || 'buyer@ratebook.app';
  const cleanName = params.ownerName.trim() || 'Workspace Owner';

  const organization: OrganizationRecord = {
    id: orgId,
    ownerId: params.ownerId,
    name: params.orgName?.trim() || 'RateBook Procurement Workspace',
    planTier: 'free',
    billingCadence: 'monthly',
    billingStatus: 'active',
    approvalThresholdAmount: 1000,
    requireApprovalOnShrinkflation: true,
    updatedAtIso: today,
  };

  const members: OrgMemberRecord[] = [
    {
      id: `mem_${params.ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'owner'}`,
      email: cleanEmail,
      displayName: cleanName,
      role: 'owner',
      status: 'active',
      invitedBy: cleanEmail,
      joinedAtIso: today,
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'log_init_policy',
      actorEmail: cleanEmail,
      actorName: cleanName,
      actorRole: 'owner',
      action: 'policy_updated',
      targetLabel: 'Approval Governance Policy',
      detail: 'Finance Approver required for claims >= $1,000 and all pack shrinkflation disputes.',
      createdAtIso: new Date().toISOString(),
    },
  ];

  return { organization, members, auditLogs };
}

export function createSampleTeamMembersAndLogs(base: {
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
}): {
  organization: OrganizationRecord;
  members: OrgMemberRecord[];
  auditLogs: AuditLogEntry[];
} {
  const init = createDefaultOrganization({
    ...base,
    orgName: 'NorthStar Retail Group',
  });

  const members: OrgMemberRecord[] = [
    ...init.members,
    {
      id: 'mem_sample_approver',
      email: 'finance.controller@northstar-retail.example',
      displayName: 'Elena Vance (Controller)',
      role: 'approver',
      status: 'active',
      invitedBy: init.members[0].email,
      joinedAtIso: '2026-09-14',
    },
    {
      id: 'mem_sample_buyer',
      email: 'sourcing.lead@northstar-retail.example',
      displayName: 'Marcus Chen (Senior Buyer)',
      role: 'buyer',
      status: 'active',
      invitedBy: init.members[0].email,
      joinedAtIso: '2026-09-18',
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'log_sample_1',
      actorEmail: 'finance.controller@northstar-retail.example',
      actorName: 'Elena Vance (Controller)',
      actorRole: 'approver',
      action: 'dispute_approved',
      targetLabel: 'NorthStar Specialty Wholesale — Q4 Pack Shrink',
      detail: 'Approved $1,420.00 credit settlement and Q3 pack lock through March 2027.',
      createdAtIso: '2026-10-08T16:22:00.000Z',
    },
    {
      id: 'log_sample_2',
      actorEmail: 'sourcing.lead@northstar-retail.example',
      actorName: 'Marcus Chen (Senior Buyer)',
      actorRole: 'buyer',
      action: 'dispute_logged',
      targetLabel: 'EuroTech Components GmbH — Sep 2026 +14% Increase',
      detail: 'Escalated €2,640.00 claim to Finance Approver queue (exceeds $1,000 threshold).',
      createdAtIso: '2026-10-11T10:15:00.000Z',
    },
    ...init.auditLogs,
  ];

  return {
    organization: {
      ...init.organization,
      planTier: 'growth',
    },
    members,
    auditLogs,
  };
}

function escapeCsvCell(value: string): string {
  const cleaned = String(value ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(cleaned) ? `'${cleaned}` : cleaned;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildAuditLogCsv(entries: AuditLogEntry[]): string {
  const header = ['Timestamp (UTC)', 'Actor', 'Email', 'Role', 'Action', 'Target', 'Detail']
    .map(escapeCsvCell)
    .join(',');
  const rows = entries.map((e) =>
    [
      e.createdAtIso,
      e.actorName,
      e.actorEmail,
      ROLE_META[e.actorRole]?.label ?? e.actorRole,
      e.action,
      e.targetLabel,
      e.detail,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header, ...rows].join('\n');
}
