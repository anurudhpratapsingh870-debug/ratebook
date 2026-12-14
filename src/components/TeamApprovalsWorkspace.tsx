import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { getPlanDefinition } from '../lib/billingPlans';
import { formatCurrencyValue } from '../lib/diffEngine';
import type { DisputeRecord } from '../lib/sampleSuiteData';
import {
  buildAuditLogCsv,
  canApproveSpecificDispute,
  canPerformAction,
  doesDisputeRequireApproval,
  ROLE_META,
  type AuditLogActionType,
  type AuditLogEntry,
  type OrganizationRecord,
  type OrgMemberRecord,
  type OrgRole,
} from '../lib/teamGovernance';
import { ConfirmActionButton } from './ConfirmActionButton';

interface TeamApprovalsWorkspaceProps {
  organization: OrganizationRecord;
  members: OrgMemberRecord[];
  auditLogs: AuditLogEntry[];
  disputes: DisputeRecord[];
  activeRole: OrgRole;
  isAuthenticated: boolean;
  isSharedWorkspace?: boolean;
  onChangeActiveRole: (role: OrgRole) => void;
  onInviteMember: (input: {
    email: string;
    displayName: string;
    role: OrgRole;
  }) => Promise<void>;
  onChangeMemberRole: (memberId: string, role: OrgRole) => Promise<void>;
  onRemoveMember: (memberId: string) => Promise<void>;
  onUpdatePolicy: (patch: {
    name: string;
    approvalThresholdAmount: number;
    requireApprovalOnShrinkflation: boolean;
  }) => Promise<void>;
  onApproveDispute: (
    disputeId: string,
    approvalStatus: DisputeRecord['approvalStatus']
  ) => Promise<void>;
  onOpenDisputes: (disputeId?: string) => void;
  onOpenBilling: () => void;
}

type TeamTab = 'members' | 'policy' | 'audit';

const ROLE_ORDER: OrgRole[] = ['owner', 'approver', 'buyer', 'viewer'];

const ACTION_LABELS: Record<AuditLogActionType, string> = {
  member_invited: 'Member Invited',
  member_role_changed: 'Role Updated',
  member_removed: 'Member Removed',
  policy_updated: 'Policy Updated',
  dispute_approved: 'Dispute Approved',
  dispute_rejected: 'Dispute Rejected',
  dispute_logged: 'Dispute Logged',
  plan_updated: 'Plan Updated',
  settings_updated: 'Settings Updated',
};

function formatTimestampShort(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso.slice(0, 16).replace('T', ' ');
    return dt.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  } catch {
    return iso;
  }
}

export function TeamApprovalsWorkspace({
  organization,
  members,
  auditLogs,
  disputes,
  activeRole,
  isAuthenticated,
  isSharedWorkspace = false,
  onChangeActiveRole,
  onInviteMember,
  onChangeMemberRole,
  onRemoveMember,
  onUpdatePolicy,
  onApproveDispute,
  onOpenDisputes,
  onOpenBilling,
}: TeamApprovalsWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<TeamTab>('members');

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgRole>('buyer');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [copiedMemberId, setCopiedMemberId] = useState<string | null>(null);

  // Policy form state
  const [orgName, setOrgName] = useState(organization.name);
  const [thresholdInput, setThresholdInput] = useState(String(organization.approvalThresholdAmount));
  const [shrinkLock, setShrinkLock] = useState(organization.requireApprovalOnShrinkflation);
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Audit search & filter state
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<AuditLogActionType | 'all'>('all');
  const [busyDisputeId, setBusyDisputeId] = useState<string | null>(null);

  useEffect(() => {
    setOrgName(organization.name);
    setThresholdInput(String(organization.approvalThresholdAmount));
    setShrinkLock(organization.requireApprovalOnShrinkflation);
  }, [
    organization.name,
    organization.approvalThresholdAmount,
    organization.requireApprovalOnShrinkflation,
  ]);

  const plan = getPlanDefinition(organization.planTier);
  const canManageTeam = canPerformAction(activeRole, 'manage_team');
  const seatLimitReached = members.length >= plan.limits.maxSeats;

  const pendingDisputes = useMemo(
    () => disputes.filter((d) => d.approvalStatus === 'pending'),
    [disputes]
  );

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (auditActionFilter !== 'all' && entry.action !== auditActionFilter) {
        return false;
      }
      if (!q) return true;
      const hay =
        `${entry.actorName} ${entry.actorEmail} ${entry.targetLabel} ${entry.detail} ${entry.action}`.toLowerCase();
      return hay.includes(q);
    });
  }, [auditLogs, auditSearch, auditActionFilter]);

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    const cleanedEmail = inviteEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
      setInviteError('Enter a valid work email address.');
      return;
    }
    if (members.some((m) => m.email.toLowerCase() === cleanedEmail)) {
      setInviteError('That email is already listed in this workspace.');
      return;
    }
    if (seatLimitReached) {
      setInviteError(
        `${plan.name} includes up to ${plan.limits.maxSeats} ${plan.limits.maxSeats === 1 ? 'seat' : 'seats'}. Upgrade your plan to invite more teammates.`
      );
      return;
    }
    setInviting(true);
    try {
      await onInviteMember({
        email: cleanedEmail,
        displayName: inviteName.trim() || cleanedEmail.split('@')[0] || 'Teammate',
        role: inviteRole,
      });
      setInviteEmail('');
      setInviteName('');
      setInviteRole('buyer');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Could not invite member.');
    } finally {
      setInviting(false);
    }
  };

  const handleCopyInviteLink = async (member: OrgMemberRecord) => {
    const inviteUrl = `${window.location.origin}/?workspace=${encodeURIComponent(organization.id)}&invite=${encodeURIComponent(member.email)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedMemberId(member.id);
      window.setTimeout(() => setCopiedMemberId((prev) => (prev === member.id ? null : prev)), 2000);
    } catch {
      setCopiedMemberId(null);
    }
  };

  const handlePolicySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageTeam) return;
    setSavingPolicy(true);
    try {
      const parsedThreshold = Math.max(0, parseFloat(thresholdInput) || 0);
      await onUpdatePolicy({
        name: orgName.trim() || organization.name,
        approvalThresholdAmount: parsedThreshold,
        requireApprovalOnShrinkflation: shrinkLock,
      });
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleDisputeDecision = async (
    disputeId: string,
    decision: 'approved' | 'rejected'
  ) => {
    setBusyDisputeId(disputeId);
    try {
      await onApproveDispute(disputeId, decision);
    } finally {
      setBusyDisputeId(null);
    }
  };

  const handleExportAuditCsv = () => {
    const csv = buildAuditLogCsv(filteredAuditLogs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RateBook_Audit_Trail_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <section className="py-7 space-y-6 rb-fade-in">
      {/* Page Header & Active Role Preview Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E2E6EE]">
        <div>
          <div className="text-xs font-semibold text-[#4338CA]">
            Organization Governance &amp; Compliance
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] mt-1">
            Team &amp; Approvals
          </h1>
          <p className="text-sm text-[#475569] mt-1.5 max-w-2xl">
            Manage workspace roles, set claim approval thresholds, and inspect an append-only audit
            trail of every supplier credit decision.
          </p>
        </div>

        {/* Role Preview Switcher (or Enforced Role Pill when in shared workspace) */}
        <div className="shrink-0 space-y-1.5">
          <div className="text-[11px] font-medium text-[#475569] lg:text-right">
            {isSharedWorkspace ? 'Assigned Member Role' : 'Active Role Preview'}
          </div>
          {isSharedWorkspace ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F1F4F8] border border-[#E2E6EE] rounded-lg text-xs font-semibold text-[#111318]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0D6E66]" />
              {ROLE_META[activeRole].label}
            </div>
          ) : (
            <div
              role="group"
              aria-label="Preview active workspace role"
              className="inline-flex items-center gap-0.5 p-1 bg-[#F1F4F8] border border-[#E2E6EE] rounded-lg"
            >
              {ROLE_ORDER.map((roleId) => {
                const selected = activeRole === roleId;
                return (
                  <button
                    key={roleId}
                    type="button"
                    data-testid={`role-switch-${roleId}`}
                    onClick={() => onChangeActiveRole(roleId)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-all cursor-pointer ${
                      selected
                        ? 'bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.08)]'
                        : 'text-[#475569] hover:text-[#111318]'
                    }`}
                  >
                    {ROLE_META[roleId].shortLabel}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Hairline-Divided 4-Metric Summary Strip */}
      <div className="rb-surface grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E6EE] rounded-xl overflow-hidden">
        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Workspace Seats</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
            {members.length}
            <span className="text-sm font-normal text-[#64748B]"> / {plan.limits.maxSeats}</span>
          </div>
          <div className="text-xs text-[#475569] mt-0.5">{plan.name} plan allocation</div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Approval Threshold</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
            {formatCurrencyValue(organization.approvalThresholdAmount, 'USD').replace(/\.00$/, '')}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            {organization.requireApprovalOnShrinkflation
              ? '+ all shrinkflation claims'
              : 'Finance sign-off above limit'}
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Pending Sign-Off</div>
          <div
            className={`mt-1 font-mono tabular-nums text-2xl font-semibold ${
              pendingDisputes.length > 0 ? 'text-[#B45309]' : 'text-[#15803D]'
            }`}
          >
            {pendingDisputes.length}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            {pendingDisputes.length === 1 ? 'Claim awaiting review' : 'Claims awaiting review'}
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Audit Trail Records</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
            {auditLogs.length}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            {isAuthenticated ? 'Append-only in Firestore' : 'Saved in browser session'}
          </div>
        </div>
      </div>

      {/* Role Context Callout when Previewing Non-Owner */}
      {activeRole !== 'owner' && (
        <div
          data-testid="team-rbac-banner"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-xs text-[#92400E]"
        >
          <div className="flex items-start sm:items-center gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 text-[#B45309]" />
            <span>
              <strong>Viewing as {ROLE_META[activeRole].label}:</strong>{' '}
              {ROLE_META[activeRole].summary}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onChangeActiveRole('owner')}
            className="px-3 py-1 bg-white border border-[#FDE68A] hover:bg-[#FEF3C7] text-[#92400E] font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            Return to Owner
          </button>
        </div>
      )}

      {/* Segmented Workspace Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Team and approvals sections"
          className="inline-flex items-center gap-0.5 p-1 bg-[#F1F4F8] border border-[#E2E6EE] rounded-lg"
        >
          {(
            [
              { id: 'members', label: `Members & Roles (${members.length})` },
              {
                id: 'policy',
                label: `Approval Policy & Queue${pendingDisputes.length > 0 ? ` (${pendingDisputes.length})` : ''}`,
              },
              { id: 'audit', label: `Audit Trail (${auditLogs.length})` },
            ] as { id: TeamTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              data-testid={`team-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-white text-[#111318] shadow-[0_1px_2px_rgba(17,19,24,0.08)]'
                  : 'text-[#475569] hover:text-[#111318]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: MEMBERS & ROLES */}
      {activeTab === 'members' && (
        <div className="space-y-6 rb-fade-in">
          {/* Invite Teammate Form */}
          <form
            onSubmit={(e) => void handleInviteSubmit(e)}
            className="rb-surface rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-[#111318]">
                  Invite Team Member
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  Assign a clear role so buyers can audit catalogs while finance controls sign-off.
                </p>
              </div>
              {seatLimitReached && (
                <button
                  type="button"
                  onClick={onOpenBilling}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0D6E66] hover:text-[#0F5953] cursor-pointer whitespace-nowrap"
                >
                  Need more seats? Upgrade plan
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-4">
                <label
                  htmlFor="invite-email"
                  className="block text-xs font-medium text-[#475569] mb-1"
                >
                  Work Email
                </label>
                <input
                  id="invite-email"
                  type="email"
                  required
                  disabled={!canManageTeam || inviting}
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="controller@company.com"
                  className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] disabled:bg-[#F8F9FB] disabled:text-[#64748B]"
                />
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="invite-name"
                  className="block text-xs font-medium text-[#475569] mb-1"
                >
                  Full Name
                </label>
                <input
                  id="invite-name"
                  type="text"
                  disabled={!canManageTeam || inviting}
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Jordan Patel"
                  className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] disabled:bg-[#F8F9FB] disabled:text-[#64748B]"
                />
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="invite-role"
                  className="block text-xs font-medium text-[#475569] mb-1"
                >
                  Assigned Role
                </label>
                <select
                  id="invite-role"
                  disabled={!canManageTeam || inviting}
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as OrgRole)}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] disabled:bg-[#F8F9FB] cursor-pointer"
                >
                  <option value="approver">Finance Approver</option>
                  <option value="buyer">Procurement Buyer</option>
                  <option value="viewer">Read-Only Analyst</option>
                  <option value="owner">Workspace Owner</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={!canManageTeam || inviting || seatLimitReached}
                  className="w-full rb-btn-primary inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {inviting ? 'Sending...' : 'Invite'}
                </button>
              </div>
            </div>

            {!canManageTeam && (
              <p className="text-xs text-[#B45309]">
                Only Workspace Owners can invite teammates or edit member roles.
              </p>
            )}
            {inviteError && <p className="text-xs text-[#BE123C] font-medium">{inviteError}</p>}
          </form>

          {/* Directory Table */}
          <div className="rb-surface rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E6EE] flex items-center justify-between gap-2 bg-[#FAFAFC]">
              <h2 className="font-display text-sm font-semibold text-[#111318]">
                Workspace Members ({members.length})
              </h2>
              <span className="text-xs text-[#475569] font-mono tabular-nums">
                {organization.name}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E6EE] text-[11px] font-medium text-[#475569] bg-white">
                    <th className="py-2.5 px-5">Member</th>
                    <th className="py-2.5 px-4">Role</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Added</th>
                    <th className="py-2.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EE] text-xs">
                  {members.map((member, idx) => {
                    const isPrimaryOwner = idx === 0 && member.role === 'owner';
                    return (
                      <tr key={member.id} className="hover:bg-[#F8F9FB]/80 transition-colors">
                        <td className="py-3 px-5">
                          <div className="font-medium text-[#111318]">{member.displayName}</div>
                          <div className="text-[11px] text-[#475569] font-mono">{member.email}</div>
                        </td>
                        <td className="py-3 px-4">
                          {canManageTeam && !isPrimaryOwner ? (
                            <select
                              aria-label={`Change role for ${member.displayName}`}
                              value={member.role}
                              onChange={(e) =>
                                void onChangeMemberRole(member.id, e.target.value as OrgRole)
                              }
                              className="px-2.5 py-1 text-xs font-medium bg-white border border-[#CBD5E1] rounded-md text-[#111318] cursor-pointer"
                            >
                              <option value="owner">Workspace Owner</option>
                              <option value="approver">Finance Approver</option>
                              <option value="buyer">Procurement Buyer</option>
                              <option value="viewer">Read-Only Analyst</option>
                            </select>
                          ) : (
                            <span className="font-medium text-[#111318]">
                              {ROLE_META[member.role].label}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-xs font-medium ${
                                member.status === 'active' ? 'text-[#15803D]' : 'text-[#B45309]'
                              }`}
                            >
                              {member.status === 'active' ? 'Active' : 'Invited'}
                            </span>
                            {member.memberUid && (
                              <span
                                title="Google UID linked & verified via Firestore rules"
                                className="inline-flex items-center gap-0.5 text-[10px] font-mono px-1.5 py-0.5 text-[#0D6E66] bg-[#0D6E66]/10 rounded"
                              >
                                <ShieldCheck className="w-2.5 h-2.5" />
                                Verified
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#475569]">
                          {member.joinedAtIso}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {member.status === 'invited' && (
                              <button
                                type="button"
                                onClick={() => void handleCopyInviteLink(member)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#111318] bg-white border border-[#E2E6EE] hover:bg-[#F1F4F8] rounded-md cursor-pointer"
                              >
                                {copiedMemberId === member.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-[#15803D]" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3 text-[#475569]" />
                                    Copy Link
                                  </>
                                )}
                              </button>
                            )}
                            {canManageTeam && !isPrimaryOwner && (
                              <ConfirmActionButton
                                onConfirm={() => void onRemoveMember(member.id)}
                                confirmLabel="Remove?"
                                ariaLabel={`Remove ${member.displayName}`}
                                idleContent={<Trash2 className="w-3.5 h-3.5" />}
                                idleClassName="p-1.5 text-[#475569] hover:text-[#BE123C] rounded-md hover:bg-[#FFF1F2] transition-colors cursor-pointer"
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4-Column Hairline Role Permissions Reference */}
          <div className="rb-surface grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E6EE] rounded-xl overflow-hidden">
            {ROLE_ORDER.map((roleId) => {
              const meta = ROLE_META[roleId];
              const isSelected = activeRole === roleId;
              return (
                <div
                  key={roleId}
                  className={`p-4 space-y-2 ${isSelected ? 'bg-[#F0FDFA]/70' : 'bg-white'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-[#111318]">
                      {meta.label}
                    </span>
                    {isSelected && (
                      <span className="text-[11px] font-semibold text-[#0D6E66]">Active</span>
                    )}
                  </div>
                  <p className="text-xs text-[#475569] leading-relaxed">{meta.summary}</p>
                  <div className="pt-1 text-[11px] text-[#475569] space-y-1 border-t border-[#E2E6EE]">
                    <div>
                      Catalogs &amp; Invoices:{' '}
                      <strong className="text-[#111318]">
                        {canPerformAction(roleId, 'edit_catalogs') ? 'Write' : 'Read-only'}
                      </strong>
                    </div>
                    <div>
                      High-Value Approvals:{' '}
                      <strong className="text-[#111318]">
                        {canPerformAction(roleId, 'approve_dispute') ? 'Allowed' : 'Restricted'}
                      </strong>
                    </div>
                    <div>
                      Billing &amp; Team:{' '}
                      <strong className="text-[#111318]">
                        {canPerformAction(roleId, 'manage_team') ? 'Full Admin' : 'Read-only'}
                      </strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: APPROVAL POLICY & PENDING QUEUE */}
      {activeTab === 'policy' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 rb-fade-in">
          {/* Governance Policy Configuration */}
          <form
            onSubmit={(e) => void handlePolicySubmit(e)}
            className="lg:col-span-5 rb-surface rounded-xl p-5 space-y-4 self-start"
          >
            <div>
              <h2 className="font-display text-base font-semibold text-[#111318]">
                Approval Threshold Policy
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Enforce automatic finance sign-off before high-impact claims or pack shrinkflation
                settlements close.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="org-name-input"
                  className="block text-xs font-medium text-[#475569] mb-1"
                >
                  Organization Name
                </label>
                <input
                  id="org-name-input"
                  type="text"
                  disabled={!canManageTeam || savingPolicy}
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] disabled:bg-[#F8F9FB]"
                />
              </div>

              <div>
                <label
                  htmlFor="approval-threshold-input"
                  className="block text-xs font-medium text-[#475569] mb-1"
                >
                  Require Finance Approver Above (USD)
                </label>
                <input
                  id="approval-threshold-input"
                  type="number"
                  min={0}
                  step={50}
                  disabled={!canManageTeam || savingPolicy}
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-[#E2E6EE] rounded-lg text-[#111318] disabled:bg-[#F8F9FB]"
                />
                <p className="text-[11px] text-[#475569] mt-1">
                  Buyers can resolve claims below this threshold; anything at or above requires a
                  Finance Approver or Owner.
                </p>
              </div>

              <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={!canManageTeam || savingPolicy}
                  checked={shrinkLock}
                  onChange={(e) => setShrinkLock(e.target.checked)}
                  className="mt-0.5 rounded border-[#CBD5E1] text-[#0D6E66] focus:ring-[#0D6E66]"
                />
                <span className="text-xs text-[#111318] leading-snug">
                  Always require Finance Approver or Owner sign-off on{' '}
                  <strong>pack shrinkflation</strong> claims regardless of dollar amount.
                </span>
              </label>
            </div>

            <div className="pt-2 flex items-center justify-between gap-2 border-t border-[#E2E6EE]">
              {!canManageTeam ? (
                <span className="text-xs text-[#B45309]">Owner role required to update policy</span>
              ) : (
                <span className="text-[11px] text-[#475569]">
                  Logged automatically to Audit Trail
                </span>
              )}
              <button
                type="submit"
                disabled={!canManageTeam || savingPolicy}
                className="rb-btn-ink px-4 py-2 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {savingPolicy ? 'Saving...' : 'Save Policy'}
              </button>
            </div>
          </form>

          {/* Pending Approvals Inbox */}
          <div className="lg:col-span-7 rb-surface rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E6EE] flex items-center justify-between gap-2 bg-[#FAFAFC]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0D6E66]" />
                <h2 className="font-display text-sm font-semibold text-[#111318]">
                  Pending Approvals Queue ({pendingDisputes.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenDisputes()}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0D6E66] hover:text-[#0F5953] cursor-pointer"
              >
                Open Disputes
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {pendingDisputes.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <CheckCircle2 className="w-6 h-6 text-[#15803D] mx-auto" />
                <div className="text-sm font-medium text-[#111318]">All claims signed off</div>
                <p className="text-xs text-[#475569]">
                  No supplier disputes are currently waiting for buyer or finance approval.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E2E6EE]">
                {pendingDisputes.map((d) => {
                  const needsFinance = doesDisputeRequireApproval(d, organization);
                  const decisionCheck = canApproveSpecificDispute(activeRole, d, organization);
                  const isBusy = busyDisputeId === d.id;

                  return (
                    <div key={d.id} className="p-4 sm:p-5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 text-xs">
                            <span className="font-display font-semibold text-[#111318]">
                              {d.vendorName}
                            </span>
                            <span className="text-[#CBD5E1]">·</span>
                            <span className="text-[#475569]">
                              {d.type === 'shrinkflation'
                                ? 'Pack Shrinkflation'
                                : d.type === 'invoice_overcharge'
                                  ? 'Invoice Overcharge'
                                  : 'Price Hike'}
                            </span>
                            {needsFinance && (
                              <>
                                <span className="text-[#CBD5E1]">·</span>
                                <span className="font-medium text-[#B45309]">
                                  Finance Sign-Off Required
                                </span>
                              </>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenDisputes(d.id)}
                            className="text-left text-sm font-medium text-[#111318] hover:text-[#0D6E66] transition-colors cursor-pointer"
                          >
                            {d.referenceLabel}
                          </button>
                          <div className="text-xs font-mono tabular-nums text-[#475569]">
                            Claimed:{' '}
                            <span className="font-semibold text-[#BE123C]">
                              {formatCurrencyValue(d.claimedAmount, d.currency)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={!decisionCheck.allowed || isBusy}
                            title={decisionCheck.reason}
                            onClick={() => void handleDisputeDecision(d.id, 'approved')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-40 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={!decisionCheck.allowed || isBusy}
                            title={decisionCheck.reason}
                            onClick={() => void handleDisputeDecision(d.id, 'rejected')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#BE123C] bg-white border border-[#FECDD3] hover:bg-[#FFF1F2] disabled:opacity-40 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>
                      </div>

                      {!decisionCheck.allowed && (
                        <div className="flex items-center gap-1.5 text-[11px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-1.5">
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>{decisionCheck.reason}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: IMMUTABLE COMPLIANCE AUDIT TRAIL */}
      {activeTab === 'audit' && (
        <div className="rb-surface rounded-xl overflow-hidden rb-fade-in">
          <div className="p-4 border-b border-[#E2E6EE] bg-[#FAFAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  aria-label="Search audit log"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search actor, supplier, or event..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
                />
              </div>
              <select
                aria-label="Filter audit action type"
                value={auditActionFilter}
                onChange={(e) =>
                  setAuditActionFilter(e.target.value as AuditLogActionType | 'all')
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] cursor-pointer"
              >
                <option value="all">All Events ({auditLogs.length})</option>
                {Object.entries(ACTION_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleExportAuditCsv}
              className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#475569]" />
              Export Audit CSV
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E6EE] text-[11px] font-medium text-[#475569] bg-white">
                  <th className="py-2.5 px-5">Timestamp</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Event</th>
                  <th className="py-2.5 px-5">Target &amp; Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EE] text-xs">
                {filteredAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-5 text-center text-[#475569]">
                      No audit events match your current search or filter.
                    </td>
                  </tr>
                ) : (
                  filteredAuditLogs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-[#F8F9FB]/80 transition-colors">
                      <td className="py-3 px-5 font-mono tabular-nums text-[11px] text-[#475569] whitespace-nowrap">
                        {formatTimestampShort(entry.createdAtIso)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-[#111318]">{entry.actorName}</div>
                        <div className="text-[11px] text-[#475569]">
                          {ROLE_META[entry.actorRole]?.shortLabel ?? entry.actorRole} ·{' '}
                          <span className="font-mono">{entry.actorEmail}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            entry.action === 'dispute_approved'
                              ? 'text-[#15803D]'
                              : entry.action === 'dispute_rejected' ||
                                  entry.action === 'member_removed'
                                ? 'text-[#BE123C]'
                                : 'text-[#0D6E66]'
                          }`}
                        >
                          {ACTION_LABELS[entry.action] ?? entry.action}
                        </span>
                      </td>
                      <td className="py-3 px-5">
                        <div className="font-medium text-[#111318]">{entry.targetLabel}</div>
                        <div className="text-[11px] text-[#475569] mt-0.5">{entry.detail}</div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
