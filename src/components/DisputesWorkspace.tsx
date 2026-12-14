import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Lock,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatCurrencyValue } from '../lib/diffEngine';
import {
  buildDisputesRecoveryCsv,
  computeDisputeKpisInBaseCurrency,
} from '../lib/pipelineAdapters';
import { buildDisputeTimelineItems } from '../lib/processTimeline';
import type { DisputeRecord } from '../lib/sampleSuiteData';
import {
  canApproveSpecificDispute,
  canPerformAction,
  doesDisputeRequireApproval,
  ROLE_META,
  type OrganizationRecord,
  type OrgRole,
} from '../lib/teamGovernance';
import type { VendorRecord } from '../lib/vendorHistory';
import { ConfirmActionButton } from './ConfirmActionButton';
import { InitialsAvatar } from './InitialsAvatar';
import { ProcessTimeline } from './ProcessTimeline';

interface DisputesWorkspaceProps {
  disputes: DisputeRecord[];
  vendors: VendorRecord[];
  baseCurrency: string;
  fxToUsd?: Record<string, number>;
  highlightedDisputeId?: string | null;
  isAuthenticated: boolean;
  activeRole?: OrgRole;
  organization?: OrganizationRecord;
  qboConnected?: boolean;
  onNavigateTeam?: () => void;
  onOpenSettings?: () => void;
  onCreateDispute: (
    dispute: Omit<DisputeRecord, 'id' | 'ownerId' | 'updatedAtIso'>
  ) => Promise<string | void>;
  onUpdateNegotiation: (
    disputeId: string,
    patch: {
      status: DisputeRecord['status'];
      recoveredAmount: number;
      counterOfferNote: string;
    }
  ) => Promise<void>;
  onUpdateApproval: (
    disputeId: string,
    approvalStatus: DisputeRecord['approvalStatus']
  ) => Promise<void>;
  onPostQboVendorCredit?: (
    dispute: DisputeRecord
  ) => Promise<{ ok: boolean; mode?: 'live' | 'preview'; vendorCreditId?: string; message: string }>;
  onDeleteDispute: (disputeId: string) => Promise<void>;
}

type DisputeFilter = 'all' | 'open' | 'resolved' | 'needs_approval';

const STATUS_LABELS: Record<DisputeRecord['status'], string> = {
  draft: 'Draft',
  sent: 'Sent to Vendor',
  countered: 'Counter-Offer',
  resolved: 'Resolved / Credit Issued',
  rejected: 'Closed / Unresolved',
};

const STEPPER_STAGES: { id: DisputeRecord['status']; label: string }[] = [
  { id: 'draft', label: 'Draft' },
  { id: 'sent', label: 'Sent' },
  { id: 'countered', label: 'Countered' },
  { id: 'resolved', label: 'Resolved' },
];

function getStepIndex(status: DisputeRecord['status']): number {
  if (status === 'draft') return 0;
  if (status === 'sent') return 1;
  if (status === 'countered') return 2;
  return 3;
}

export function DisputesWorkspace({
  disputes,
  vendors,
  baseCurrency,
  fxToUsd,
  highlightedDisputeId,
  isAuthenticated,
  activeRole = 'owner',
  organization,
  qboConnected = false,
  onNavigateTeam,
  onOpenSettings,
  onCreateDispute,
  onUpdateNegotiation,
  onUpdateApproval,
  onPostQboVendorCredit,
  onDeleteDispute,
}: DisputesWorkspaceProps) {
  const [filter, setFilter] = useState<DisputeFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(highlightedDisputeId ?? null);
  const [showManualForm, setShowManualForm] = useState(false);

  const policy = {
    approvalThresholdAmount: organization?.approvalThresholdAmount ?? 1000,
    requireApprovalOnShrinkflation: organization?.requireApprovalOnShrinkflation ?? true,
  };
  const canMutateDisputes =
    canPerformAction(activeRole, 'log_dispute') || canPerformAction(activeRole, 'approve_dispute');
  const canDeleteDisputes = canPerformAction(activeRole, 'manage_team');

  useEffect(() => {
    if (highlightedDisputeId) {
      setExpandedId(highlightedDisputeId);
      setFilter('all');
    }
  }, [highlightedDisputeId]);

  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? '');
  const [type, setType] = useState<DisputeRecord['type']>('price_hike');
  const [referenceLabel, setReferenceLabel] = useState('');
  const [claimedAmount, setClaimedAmount] = useState('450');
  const [note, setNote] = useState('');
  const [creating, setCreating] = useState(false);

  const [draftAmounts, setDraftAmounts] = useState<Record<string, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [qboCreditBusyId, setQboCreditBusyId] = useState<string | null>(null);
  const [qboCreditFeedback, setQboCreditFeedback] = useState<{
    disputeId: string;
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const kpis = useMemo(
    () => computeDisputeKpisInBaseCurrency(disputes, baseCurrency || 'USD', fxToUsd),
    [disputes, baseCurrency, fxToUsd]
  );

  const filteredDisputes = useMemo(() => {
    return disputes.filter((d) => {
      if (filter === 'open') {
        return d.status === 'draft' || d.status === 'sent' || d.status === 'countered';
      }
      if (filter === 'resolved') return d.status === 'resolved';
      if (filter === 'needs_approval') return d.approvalStatus === 'pending';
      return true;
    });
  }, [disputes, filter]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!referenceLabel.trim()) return;
    const vendor = vendors.find((v) => v.id === vendorId) ?? vendors[0];
    setCreating(true);
    try {
      await onCreateDispute({
        vendorId: vendor?.id ?? 'custom',
        vendorName: vendor?.name ?? 'Supplier',
        type,
        referenceLabel: referenceLabel.trim(),
        currency: vendor?.currency ?? 'USD',
        claimedAmount: Math.max(0, parseFloat(claimedAmount) || 0),
        recoveredAmount: 0,
        status: 'sent',
        approvalStatus: 'pending',
        counterOfferNote: note.trim(),
        emailSubject: `Price & Credit Review — ${referenceLabel.trim()}`,
        emailBody: note.trim() || 'Logged manual supplier price/credit dispute for tracking.',
      });
      setReferenceLabel('');
      setClaimedAmount('450');
      setNote('');
      setShowManualForm(false);
    } finally {
      setCreating(false);
    }
  };

  const commitInlineSave = async (
    dispute: DisputeRecord,
    overrideStatus?: DisputeRecord['status']
  ) => {
    const rawAmt = draftAmounts[dispute.id];
    const parsedRecovered =
      rawAmt !== undefined ? Math.max(0, parseFloat(rawAmt) || 0) : dispute.recoveredAmount;
    const nextNote =
      draftNotes[dispute.id] !== undefined ? draftNotes[dispute.id] : dispute.counterOfferNote;
    const nextStatus = overrideStatus ?? dispute.status;

    setBusyId(dispute.id);
    try {
      await onUpdateNegotiation(dispute.id, {
        status: nextStatus,
        recoveredAmount: parsedRecovered,
        counterOfferNote: nextNote,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickResolveFull = async (dispute: DisputeRecord) => {
    setBusyId(dispute.id);
    try {
      const targetRecovered =
        dispute.recoveredAmount > 0 ? dispute.recoveredAmount : dispute.claimedAmount;
      await onUpdateNegotiation(dispute.id, {
        status: 'resolved',
        recoveredAmount: targetRecovered,
        counterOfferNote:
          dispute.counterOfferNote ||
          `Resolved — full credit memo of ${formatCurrencyValue(targetRecovered, dispute.currency)} issued.`,
      });
      setDraftAmounts((prev) => ({ ...prev, [dispute.id]: String(targetRecovered) }));
    } finally {
      setBusyId(null);
    }
  };

  const handleExportRecoveryCsv = () => {
    const csv = buildDisputesRecoveryCsv(disputes);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RateBook_Disputes_Recovery_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <section className="py-7 space-y-6 rb-fade-in">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E2E6EE]">
        <div>
          <div className="text-xs font-semibold text-[#0D6E66]">
            Supplier Negotiations, Credit Memos &amp; Recovery ROI
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] mt-1">
            Disputes &amp; Dollars Recovered
          </h1>
          <p className="text-sm text-[#475569] mt-1.5 max-w-2xl">
            Track every pushback email and invoice credit memo from draft to resolved savings, with
            audit-ready buyer &amp; owner sign-off on vendor counter-offers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {disputes.length > 0 && (
            <button
              type="button"
              onClick={handleExportRecoveryCsv}
              className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#475569]" />
              Export Recovery CSV
            </button>
          )}
          <button
            type="button"
            disabled={!canMutateDisputes}
            title={
              canMutateDisputes
                ? 'Log a manual supplier price or credit dispute'
                : `${ROLE_META[activeRole].label} role cannot create disputes`
            }
            onClick={() => setShowManualForm((v) => !v)}
            className="rb-btn-ink inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {showManualForm ? 'Close Form' : 'Log Manual Dispute'}
          </button>
        </div>
      </div>

      {/* RBAC & Governance Policy Context Bar */}
      {activeRole !== 'owner' && (
        <div
          data-testid="disputes-rbac-notice"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-xs text-[#92400E]"
        >
          <span className="inline-flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0 text-[#B45309]" />
            <span>
              <strong>{ROLE_META[activeRole].label} access:</strong>{' '}
              {activeRole === 'viewer'
                ? 'Read-only inspection mode. Dispute mutations and approvals are locked.'
                : activeRole === 'buyer'
                  ? `Claims >= ${formatCurrencyValue(policy.approvalThresholdAmount, 'USD').replace(/\.00$/, '')}${policy.requireApprovalOnShrinkflation ? ' and pack shrinkflation cases' : ''} require Finance Approver or Owner sign-off.`
                  : 'Finance Approver sign-off authority active. All decisions are written to the Audit Trail.'}
            </span>
          </span>
          {onNavigateTeam && (
            <button
              type="button"
              onClick={onNavigateTeam}
              className="text-xs font-medium text-[#92400E] underline hover:text-[#78350F] whitespace-nowrap cursor-pointer"
            >
              Manage Roles
            </button>
          )}
        </div>
      )}

      {/* 4-KPI ROI Recovery Strip */}
      <div className="rb-surface grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E6EE] rounded-xl overflow-hidden">
        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">
            Total Recovered ({kpis.baseCurrency})
          </div>
          <div
            data-testid="disputes-total-recovered"
            className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#15803D]"
          >
            {formatCurrencyValue(kpis.totalRecovered, kpis.baseCurrency)}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            {kpis.hasMixedCurrencies
              ? `FX normalized to ${kpis.baseCurrency}`
              : isAuthenticated
                ? 'Synced to cloud ledger'
                : 'Saved locally in browser'}
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">
            Open Claimed Value ({kpis.baseCurrency})
          </div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#BE123C]">
            {formatCurrencyValue(kpis.totalClaimedOpen, kpis.baseCurrency)}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">Pending credit or price rollback</div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Active Negotiations</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
            {kpis.activeCount}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            {disputes.length} total cases logged
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Pending Buyer Sign-Off</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#B45309]">
            {kpis.pendingApprovals}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">Awaiting buyer / owner sign-off</div>
        </div>
      </div>

      {/* Optional Manual Dispute Creation Form */}
      {showManualForm && (
        <form
          onSubmit={(e) => void handleManualSubmit(e)}
          className="rb-surface rounded-xl p-5 grid grid-cols-1 md:grid-cols-6 gap-3 items-end"
        >
          <div className="md:col-span-2">
            <label htmlFor="disp-vendor" className="block text-xs font-medium text-[#475569] mb-1">
              Supplier
            </label>
            <select
              id="disp-vendor"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
            >
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.currency})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="disp-type" className="block text-xs font-medium text-[#475569] mb-1">
              Issue Type
            </label>
            <select
              id="disp-type"
              value={type}
              onChange={(e) => setType(e.target.value as DisputeRecord['type'])}
              className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
            >
              <option value="price_hike">Price Hike</option>
              <option value="shrinkflation">Pack Shrinkflation</option>
              <option value="invoice_overcharge">Invoice Overcharge</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label htmlFor="disp-ref" className="block text-xs font-medium text-[#475569] mb-1">
              Reference / Invoice / Catalog Label
            </label>
            <input
              id="disp-ref"
              type="text"
              required
              value={referenceLabel}
              onChange={(e) => setReferenceLabel(e.target.value)}
              placeholder="Q4 Olive Oil +14% Pushback"
              className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
            />
          </div>
          <div>
            <label htmlFor="disp-claimed" className="block text-xs font-medium text-[#475569] mb-1">
              Claimed Amount
            </label>
            <input
              id="disp-claimed"
              type="number"
              step="0.01"
              min="0"
              required
              value={claimedAmount}
              onChange={(e) => setClaimedAmount(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
            />
          </div>
          <div className="md:col-span-5">
            <label htmlFor="disp-note" className="block text-xs font-medium text-[#475569] mb-1">
              Negotiation Summary / Counter-Offer Note
            </label>
            <input
              id="disp-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Requested credit memo or Q3 price lock through next quarter..."
              className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="rb-btn-primary px-4 py-2 text-xs font-medium disabled:opacity-60 rounded-lg cursor-pointer"
          >
            {creating ? 'Saving...' : 'Create Case'}
          </button>
        </form>
      )}

      {/* Segmented Filter Bar */}
      <div className="inline-flex flex-wrap items-center gap-0.5 p-1 bg-[#E2E6EE]/70 rounded-lg">
        {(
          [
            { id: 'all', label: `All Cases (${disputes.length})` },
            { id: 'open', label: `Open (${kpis.activeCount})` },
            {
              id: 'resolved',
              label: `Resolved (${disputes.filter((d) => d.status === 'resolved').length})`,
            },
            { id: 'needs_approval', label: `Needs Sign-Off (${kpis.pendingApprovals})` },
          ] as { id: DisputeFilter; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              filter === tab.id
                ? 'bg-white text-[#111318] shadow-xs'
                : 'text-[#475569] hover:text-[#111318]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Dispute Cards Ledger */}
      <div className="space-y-3.5">
        {filteredDisputes.length === 0 ? (
          <div className="rb-surface rounded-xl p-8 text-center text-xs text-[#475569]">
            No dispute records match this filter. Log a dispute directly from{' '}
            <strong>Invoices</strong> or <strong>Compare</strong> pushback drafts.
          </div>
        ) : (
          filteredDisputes.map((d) => {
            const amountValue =
              draftAmounts[d.id] !== undefined ? draftAmounts[d.id] : String(d.recoveredAmount);
            const noteValue =
              draftNotes[d.id] !== undefined ? draftNotes[d.id] : d.counterOfferNote;
            const isExpanded = expandedId === d.id;
            const isHighlighted = highlightedDisputeId === d.id;
            const isBusy = busyId === d.id;
            const currentStepIdx = getStepIndex(d.status);
            const approvalCheck = canApproveSpecificDispute(activeRole, d, policy);
            const requiresFinanceSignOff = doesDisputeRequireApproval(d, policy);

            return (
              <div
                key={d.id}
                data-testid={`dispute-card-${d.id}`}
                className={`bg-white border rounded-xl overflow-hidden transition-colors shadow-[0_1px_2px_rgba(17,17,19,0.03)] ${
                  isHighlighted
                    ? 'border-[#15803D] ring-2 ring-[#15803D]/20'
                    : 'border-[#E2E6EE]'
                }`}
              >
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <InitialsAvatar name={d.vendorName} size="xs" />
                        <span className="font-display text-sm font-semibold text-[#111318]">
                          {d.vendorName}
                        </span>
                        <span className="text-[#CBD2DE]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#475569]">
                          {d.type === 'invoice_overcharge'
                            ? 'Invoice Overcharge'
                            : d.type === 'shrinkflation'
                              ? 'Pack Shrinkflation'
                              : 'Price Hike'}
                        </span>
                        <span className="text-[#CBD2DE]" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-[#475569]">{d.updatedAtIso}</span>
                        {requiresFinanceSignOff && d.approvalStatus === 'pending' && (
                          <>
                            <span className="text-[#CBD2DE]" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-medium text-[#B45309]">
                              Finance Sign-Off Policy
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-sm font-medium text-[#111318]">{d.referenceLabel}</div>
                      <div className="text-xs text-[#475569] font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>
                          Claimed:{' '}
                          <span className="font-semibold text-[#BE123C]">
                            {formatCurrencyValue(d.claimedAmount, d.currency)}
                          </span>
                        </span>
                        <span className="text-[#CBD2DE]" aria-hidden="true">
                          ·
                        </span>
                        <span>
                          Recovered:{' '}
                          <span className="font-semibold text-[#15803D]">
                            {formatCurrencyValue(d.recoveredAmount, d.currency)}
                          </span>
                        </span>
                        {d.qboVendorCreditId && (
                          <>
                            <span className="text-[#CBD2DE]" aria-hidden="true">
                              ·
                            </span>
                            <span
                              data-testid={`dispute-qbo-credit-${d.id}`}
                              className="font-semibold text-[#0D6E66]"
                            >
                              QBO Credit {d.qboVendorCreditId}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Negotiation Status, Quick Resolve, QBO Credit Write-Back & Recovered Input */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {d.status !== 'resolved' && d.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={isBusy || !canMutateDisputes}
                          title={
                            canMutateDisputes
                              ? 'Mark resolved with full claimed credit'
                              : `${ROLE_META[activeRole].label} role is read-only`
                          }
                          onClick={() => void handleQuickResolveFull(d)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer active:scale-[0.98]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Resolve Full Credit
                        </button>
                      )}

                      {onPostQboVendorCredit &&
                        !d.qboVendorCreditId &&
                        (d.status === 'resolved' || d.approvalStatus === 'approved') && (
                          <button
                            type="button"
                            data-testid={`post-qbo-credit-${d.id}`}
                            disabled={qboCreditBusyId === d.id || !canMutateDisputes}
                            title={
                              qboConnected
                                ? 'Write a QuickBooks Online VendorCredit directly to your QBO ledger'
                                : 'Create a VendorCredit preview (connect QuickBooks Online in Integrations for live write-back)'
                            }
                            onClick={async () => {
                              setQboCreditBusyId(d.id);
                              setQboCreditFeedback(null);
                              try {
                                const res = await onPostQboVendorCredit(d);
                                setQboCreditFeedback({
                                  disputeId: d.id,
                                  tone: res.ok ? (res.mode === 'live' ? 'success' : 'info') : 'error',
                                  message: res.message,
                                });
                              } finally {
                                setQboCreditBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#0D6E66] bg-[#F0FDFA] border border-[#99F6E4] hover:bg-[#CCFBF1] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {qboCreditBusyId === d.id
                              ? 'Posting...'
                              : qboConnected
                                ? 'Post Credit to QBO'
                                : 'Post QBO Credit'}
                          </button>
                        )}

                      <select
                        aria-label={`Negotiation status for ${d.referenceLabel}`}
                        value={d.status}
                        disabled={isBusy || !canMutateDisputes}
                        onChange={(e) =>
                          void commitInlineSave(d, e.target.value as DisputeRecord['status'])
                        }
                        className="px-2.5 py-1.5 text-xs font-medium bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg text-[#111318] disabled:opacity-55 cursor-pointer"
                      >
                        {Object.entries(STATUS_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>

                      <div className="inline-flex items-center gap-1 bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg px-2 py-1">
                        <span className="text-[11px] text-[#475569] font-mono">Recovered</span>
                        <input
                          aria-label={`Recovered amount for ${d.referenceLabel}`}
                          type="number"
                          min={0}
                          step="0.01"
                          value={amountValue}
                          onChange={(e) =>
                            setDraftAmounts((prev) => ({ ...prev, [d.id]: e.target.value }))
                          }
                          className="w-20 text-right font-mono tabular-nums text-xs font-semibold bg-white border border-[#CBD2DE] rounded px-1.5 py-0.5 text-[#15803D]"
                        />
                        <button
                          type="button"
                          disabled={isBusy || !canMutateDisputes}
                          onClick={() => void commitInlineSave(d)}
                          className="rb-btn-ink px-2 py-0.5 text-[11px] font-medium rounded disabled:opacity-45 cursor-pointer"
                        >
                          Save
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : d.id)}
                        aria-label="Toggle dispute details"
                        className="p-1.5 text-[#475569] hover:text-[#111318] border border-[#CBD2DE] rounded-lg cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {qboCreditFeedback && qboCreditFeedback.disputeId === d.id && (
                    <div
                      className={`px-3.5 py-2 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 ${
                        qboCreditFeedback.tone === 'success'
                          ? 'bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D]'
                          : qboCreditFeedback.tone === 'error'
                            ? 'bg-[#FFF1F2] border border-[#FECDD3] text-[#BE123C]'
                            : 'bg-[#F0FDFA] border border-[#99F6E4] text-[#0D6E66]'
                      }`}
                    >
                      <span>{qboCreditFeedback.message}</span>
                      {!qboConnected && onOpenSettings && (
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          className="font-semibold underline underline-offset-2 whitespace-nowrap cursor-pointer"
                        >
                          Connect QuickBooks Online →
                        </button>
                      )}
                    </div>
                  )}

                  {/* 4-Stage Negotiation Progress Stepper */}
                  <div className="grid grid-cols-4 gap-2 pt-1" aria-label="Dispute progress">
                    {STEPPER_STAGES.map((stage, idx) => {
                      const isRejected = d.status === 'rejected';
                      const completed = !isRejected && idx <= currentStepIdx;
                      const isFinalResolved = stage.id === 'resolved' && d.status === 'resolved';
                      return (
                        <div key={stage.id} className="space-y-1">
                          <div
                            className={`h-1 rounded-full transition-colors ${
                              isRejected
                                ? 'bg-[#E2E6EE]'
                                : isFinalResolved
                                  ? 'bg-[#15803D]'
                                  : completed
                                    ? 'bg-[#0D6E66]'
                                    : 'bg-[#E2E6EE]'
                            }`}
                          />
                          <div
                            className={`text-[11px] font-medium ${
                              isRejected
                                ? 'text-[#475569]'
                                : isFinalResolved
                                  ? 'text-[#15803D]'
                                  : completed
                                    ? 'text-[#111318]'
                                    : 'text-[#475569]'
                            }`}
                          >
                            {stage.label}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Buyer Sign-Off & Counter-Offer Footer */}
                <div className="px-4 sm:px-5 py-3 bg-[#F8F9FB] border-t border-[#E2E6EE] flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex-1 flex items-center gap-2 min-w-0">
                    <input
                      aria-label={`Counter-offer note for ${d.referenceLabel}`}
                      type="text"
                      disabled={!canMutateDisputes}
                      value={noteValue}
                      onChange={(e) =>
                        setDraftNotes((prev) => ({ ...prev, [d.id]: e.target.value }))
                      }
                      onBlur={() => {
                        if (canMutateDisputes && noteValue !== d.counterOfferNote) {
                          void commitInlineSave(d);
                        }
                      }}
                      placeholder="Add vendor counter-offer or credit memo number..."
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318] disabled:bg-[#F1F4F8]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#475569]">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Sign-Off:
                    </span>
                    {d.approvalStatus === 'approved' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approved
                      </span>
                    ) : d.approvalStatus === 'rejected' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#BE123C]">
                        <XCircle className="w-3.5 h-3.5" />
                        Rejected
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-[#B45309]">Pending</span>
                    )}

                    <button
                      type="button"
                      disabled={isBusy || d.approvalStatus === 'approved' || !approvalCheck.allowed}
                      title={approvalCheck.reason}
                      onClick={() => void onUpdateApproval(d.id, 'approved')}
                      className="px-2.5 py-1 text-[11px] font-medium text-[#15803D] bg-white border border-[#BBF7D0] hover:bg-[#F0FDF4] disabled:opacity-40 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || d.approvalStatus === 'rejected' || !approvalCheck.allowed}
                      title={approvalCheck.reason}
                      onClick={() => void onUpdateApproval(d.id, 'rejected')}
                      className="px-2.5 py-1 text-[11px] font-medium text-[#BE123C] bg-white border border-[#FECDD3] hover:bg-[#FFF1F2] disabled:opacity-40 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                    >
                      Reject
                    </button>
                    <ConfirmActionButton
                      disabled={isBusy || !canDeleteDisputes}
                      title={
                        canDeleteDisputes
                          ? `Delete dispute ${d.referenceLabel}`
                          : 'Only Workspace Owners can delete disputes'
                      }
                      onConfirm={() => void onDeleteDispute(d.id)}
                      confirmLabel="Delete?"
                      ariaLabel={`Delete dispute ${d.referenceLabel}`}
                      idleContent={<Trash2 className="w-3.5 h-3.5" />}
                      idleClassName="p-1.5 text-[#475569] hover:text-[#BE123C] rounded-md hover:bg-[#FFF1F2] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    />
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-5 py-4 border-t border-[#E2E6EE] bg-[#FAFAFA] space-y-4">
                    <ProcessTimeline
                      compact
                      testId={`dispute-timeline-${d.id}`}
                      title={`Recovery Progression · ${d.vendorName}`}
                      subtitle={d.referenceLabel}
                      items={buildDisputeTimelineItems(d, qboConnected)}
                      footerText="Audit-logged negotiation & sign-off trail"
                    />
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-[#111318]">
                        Email Subject:{' '}
                        <span className="font-mono font-normal">{d.emailSubject || '—'}</span>
                      </div>
                      <pre className="p-3.5 bg-white border border-[#E2E6EE] rounded-lg text-xs font-mono text-[#111318] whitespace-pre-wrap leading-relaxed">
                        {d.emailBody || 'No email body attached.'}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
