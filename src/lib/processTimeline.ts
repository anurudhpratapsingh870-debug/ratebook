import type { DisputeRecord } from './sampleSuiteData';

export type TimelineStepState = 'done' | 'live' | 'pending';

export interface TimelineActor {
  name: string;
  role?: string;
}

export interface ProcessTimelineItem {
  id: string;
  title: string;
  detail: string;
  state: TimelineStepState;
  timestamp?: string;
  metric?: string;
  actor?: TimelineActor;
}

export interface TimelineSummary {
  total: number;
  doneCount: number;
  liveCount: number;
  pendingCount: number;
  progressPct: number;
  statusLabel: string;
  liveTitle: string | null;
}

export interface InitialsAvatarSpec {
  initials: string;
  bgHex: string;
  textHex: string;
  ringHex: string;
}

const AVATAR_PALETTE: ReadonlyArray<{ bgHex: string; textHex: string; ringHex: string }> = [
  { bgHex: '#EEF2FF', textHex: '#3730A3', ringHex: '#C7D2FE' }, // Indigo
  { bgHex: '#ECFDF5', textHex: '#065F46', ringHex: '#A7F3D0' }, // Emerald
  { bgHex: '#F0FDFA', textHex: '#115E59', ringHex: '#99F6E4' }, // Teal
  { bgHex: '#EFF6FF', textHex: '#1E40AF', ringHex: '#BFDBFE' }, // Cobalt
  { bgHex: '#FFFBEB', textHex: '#92400E', ringHex: '#FDE68A' }, // Amber
  { bgHex: '#F4F4F5', textHex: '#18181B', ringHex: '#E4E4E7' }, // Zinc
  { bgHex: '#FDF2F8', textHex: '#9D174D', ringHex: '#FBCFE8' }, // Rose
];

export function deriveInitialsAvatarData(rawName: string): InitialsAvatarSpec {
  const cleaned = String(rawName ?? '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);

  let initials = 'RB';
  if (tokens.length === 1) {
    initials = tokens[0].slice(0, 2).toUpperCase();
  } else if (tokens.length >= 2) {
    initials = `${tokens[0][0]}${tokens[1][0]}`.toUpperCase();
  }

  let hash = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    hash = (hash * 31 + cleaned.charCodeAt(i)) >>> 0;
  }
  const palette = AVATAR_PALETTE[hash % AVATAR_PALETTE.length];

  return {
    initials,
    bgHex: palette.bgHex,
    textHex: palette.textHex,
    ringHex: palette.ringHex,
  };
}

export function computeTimelineSummary(items: ReadonlyArray<ProcessTimelineItem>): TimelineSummary {
  const total = items.length;
  let doneCount = 0;
  let liveCount = 0;
  let pendingCount = 0;
  let liveTitle: string | null = null;

  for (const item of items) {
    if (item.state === 'done') {
      doneCount += 1;
    } else if (item.state === 'live') {
      liveCount += 1;
      if (!liveTitle) liveTitle = item.title;
    } else {
      pendingCount += 1;
    }
  }

  const progressPct = total === 0 ? 0 : Math.round((doneCount / total) * 100);
  let statusLabel = 'Queued';
  if (total > 0 && doneCount === total) {
    statusLabel = 'All Steps Verified';
  } else if (liveTitle) {
    statusLabel = `Active · ${liveTitle}`;
  } else if (doneCount > 0) {
    statusLabel = `${doneCount} of ${total} Done`;
  }

  return {
    total,
    doneCount,
    liveCount,
    pendingCount,
    progressPct,
    statusLabel,
    liveTitle,
  };
}

export function buildDisputeTimelineItems(
  dispute: Pick<
    DisputeRecord,
    'status' | 'approvalStatus' | 'claimedAmount' | 'recoveredAmount' | 'qboVendorCreditId' | 'updatedAtIso'
  >,
  qboConnected: boolean
): ProcessTimelineItem[] {
  const isRejected = dispute.status === 'rejected';
  const isResolved = dispute.status === 'resolved';
  const isCountered = dispute.status === 'countered';
  const isSent = dispute.status === 'sent';

  const items: ProcessTimelineItem[] = [
    {
      id: 'drafted',
      title: 'Deterministic Variance Calculated',
      detail: 'Line-by-line invoice math checked against approved supplier baseline.',
      state: 'done',
      timestamp: dispute.updatedAtIso,
      actor: { name: 'RateBook Engine', role: 'Deterministic Audit' },
    },
    {
      id: 'sent',
      title: 'Pushback Notice Issued to Supplier',
      detail: 'Evidence table and credit calculation dispatched for vendor review.',
      state: dispute.status === 'draft' ? 'live' : 'done',
      actor: { name: 'Elena Vance', role: 'AP Lead' },
    },
    {
      id: 'review',
      title:
        dispute.approvalStatus === 'approved'
          ? 'Finance Sign-Off Approved'
          : 'Vendor Response & Internal Sign-Off',
      detail:
        dispute.approvalStatus === 'approved'
          ? 'Threshold review signed off and ready for ledger credit.'
          : isCountered
            ? 'Counter-offer logged — awaiting Finance Approver threshold review.'
            : 'Tracking supplier credit confirmation and approval policy.',
      state: isResolved
        ? 'done'
        : isRejected
          ? 'pending'
          : isSent || isCountered
            ? 'live'
            : 'pending',
      actor: { name: 'Marcus Chen', role: 'Finance Approver' },
    },
    {
      id: 'credit',
      title: dispute.qboVendorCreditId
        ? `QBO VendorCredit #${dispute.qboVendorCreditId} Posted`
        : isResolved
          ? 'Credit Memo Settled'
          : 'Post QuickBooks VendorCredit',
      detail: dispute.qboVendorCreditId
        ? 'Credit synced cleanly into accounts payable ledger.'
        : qboConnected
          ? 'Ready to write verified VendorCredit directly to QuickBooks Online.'
          : 'Record settled amount or sync to QuickBooks Online once approved.',
      state: isResolved && (dispute.qboVendorCreditId || !qboConnected)
        ? 'done'
        : isResolved
          ? 'live'
          : 'pending',
      actor: { name: 'QuickBooks Ledger', role: 'AP Write-Back' },
    },
  ];

  return items;
}

export function buildInvoiceAuditTimelineItems(params: {
  hasRateCard: boolean;
  rateCardLabel: string;
  vendorName: string;
  invoiceNumber: string;
  lineCount: number;
  overchargeTotal: number;
  formattedOvercharge: string;
  hasDisputeOrMemo: boolean;
}): ProcessTimelineItem[] {
  const hasLines = params.lineCount > 0;
  const hasVariance = params.overchargeTotal > 0.05;

  return [
    {
      id: 'rate-card',
      title: 'Approved Rate Card Loaded',
      detail: params.hasRateCard
        ? `${params.vendorName} · ${params.rateCardLabel}`
        : 'Select a saved supplier baseline snapshot or live catalog.',
      state: params.hasRateCard ? 'done' : 'live',
      actor: { name: params.vendorName, role: 'Contract Baseline' },
    },
    {
      id: 'line-math',
      title: 'Row-by-Row Unit & Pack Math Verified',
      detail: hasLines
        ? `${params.lineCount} billed line(s) checked deterministically with zero rounding guesswork.`
        : 'Waiting for CSV, Excel, or PDF invoice lines.',
      state: params.hasRateCard && hasLines ? 'done' : params.hasRateCard ? 'live' : 'pending',
      actor: { name: 'Deterministic Verifier', role: 'Local Engine' },
    },
    {
      id: 'variance-review',
      title: hasVariance
        ? `Overcharges Isolated (${params.formattedOvercharge})`
        : 'Tolerance & Surcharge Inspection',
      detail: hasVariance
        ? 'Flagged unit-price drift, pack shrinkage, or unapproved fees ready for recovery.'
        : hasLines
          ? 'All lines match approved unit rates within configured tolerances.'
          : 'Pending invoice lines.',
      state:
        params.hasRateCard && hasLines
          ? params.hasDisputeOrMemo || !hasVariance
            ? 'done'
            : 'live'
          : 'pending',
      actor: { name: 'AP Audit Desk', role: 'Variance Check' },
    },
    {
      id: 'credit-action',
      title: params.hasDisputeOrMemo
        ? 'Dispute & Credit Memo Tracked'
        : 'Issue Credit Memo / Dispute Claim',
      detail: params.hasDisputeOrMemo
        ? `Invoice #${params.invoiceNumber || 'Draft'} logged to Disputes & Recovery Ledger.`
        : 'Draft supplier pushback email or save directly to the Audit Ledger.',
      state: params.hasDisputeOrMemo ? 'done' : hasVariance ? 'pending' : 'pending',
      actor: { name: 'Finance Sign-Off', role: 'Credit Recovery' },
    },
  ];
}

export interface TrustWorkflowPreset {
  id: string;
  tabLabel: string;
  heading: string;
  subtitle: string;
  footerTag: string;
  items: ProcessTimelineItem[];
}

export const LANDING_TRUST_WORKFLOWS: TrustWorkflowPreset[] = [
  {
    id: 'catalog-audit',
    tabLabel: 'Catalog Diff Audit',
    heading: 'Q4 Supplier Catalog Verification',
    subtitle: 'Deterministic spreadsheet math — every penny traced to exact cell & pack count',
    footerTag: 'Browser-local CSV & XLSX · Zero AI training',
    items: [
      {
        id: 'parse-sheets',
        title: 'Baseline & Updated Sheets Parsed Locally',
        detail: '248 SKUs matched on code and normalized across case sizes (12-pk vs 10-pk).',
        state: 'done',
        timestamp: '09:14 UTC',
        metric: '248 / 248 SKUs',
        actor: { name: 'Claire Bennett', role: 'Procurement Lead' },
      },
      {
        id: 'shrinkflation-math',
        title: 'Pack-Size Shrinkflation & FX Calculated',
        detail: 'Sysco Cold Brew case held at $24.00 while pack fell 12→10 (+20.0% real unit hike).',
        state: 'done',
        timestamp: '09:14 UTC',
        metric: '+$1,840/yr',
        actor: { name: 'Sysco Midwest', role: 'Supplier Sheet' },
      },
      {
        id: 'controller-review',
        title: 'AP Controller Threshold Review',
        detail: 'Awaiting buyer sign-off on 3 flagged items above $1,000 annual exposure policy.',
        state: 'live',
        timestamp: 'Live step',
        metric: '3 exceptions',
        actor: { name: 'Elena Vance', role: 'AP Controller' },
      },
      {
        id: 'ratecard-lock',
        title: 'Lock Approved Q4 Rate Card Baseline',
        detail: 'Freeze verified unit prices for automatic 90-day QuickBooks Online bill checking.',
        state: 'pending',
        timestamp: 'Next',
        actor: { name: 'Marcus Chen', role: 'Finance Approver' },
      },
    ],
  },
  {
    id: 'qbo-bill-guard',
    tabLabel: '90-Day QBO Bill Guard',
    heading: 'Invoice #INV-2026-8841 Verification',
    subtitle: 'Direct line-item audit against locked Q3 supplier contract prices',
    footerTag: 'Rule-based variance checks · Auditable CSV export',
    items: [
      {
        id: 'qbo-fetch',
        title: 'QuickBooks Online Bill Lines Imported',
        detail: 'Pulled 14 billed lines from QBO and reconciled subtotal to $4,218.50 exact.',
        state: 'done',
        timestamp: '10:02 UTC',
        metric: '14 lines',
        actor: { name: 'QuickBooks Online', role: 'Read Sync' },
      },
      {
        id: 'surcharge-isolated',
        title: 'Unapproved Diesel Freight Fee Isolated',
        detail: 'Caught $68.50 line not present in signed supplier rate card schedule.',
        state: 'done',
        timestamp: '10:02 UTC',
        metric: '+$354.50 drift',
        actor: { name: 'NorthStar Foods', role: 'Billed Vendor' },
      },
      {
        id: 'credit-draft',
        title: 'Confirm Pushback Credit Memo',
        detail: 'Review calculated $354.50 itemized evidence table before dispatching email.',
        state: 'live',
        timestamp: 'Live step',
        metric: '$354.50 claim',
        actor: { name: 'Elena Vance', role: 'AP Controller' },
      },
      {
        id: 'qbo-credit',
        title: 'Post VendorCredit to QuickBooks Ledger',
        detail: 'Write offset credit back to AP once supplier confirms credit memo number.',
        state: 'pending',
        timestamp: 'Queued',
        actor: { name: 'Marcus Chen', role: 'Finance Approver' },
      },
    ],
  },
  {
    id: 'dispute-settlement',
    tabLabel: 'Credit Recovery Ledger',
    heading: 'Dispute Case #RB-409 Settlement',
    subtitle: 'Complete audit trail from variance detection to recovered cash',
    footerTag: 'Immutable approval trail · Role-gated sign-off',
    items: [
      {
        id: 'claim-logged',
        title: 'Pack Shrinkage Claim Documented',
        detail: 'Saved baseline snapshot hash and billed invoice PDF evidence into case ledger.',
        state: 'done',
        timestamp: 'Oct 14',
        metric: '$1,120.00',
        actor: { name: 'Claire Bennett', role: 'Buyer' },
      },
      {
        id: 'vendor-counter',
        title: 'Supplier Credit Confirmation Received',
        detail: 'Vendor issued Credit Memo #CM-9921 acknowledging unit overcharge.',
        state: 'done',
        timestamp: 'Oct 16',
        metric: '$1,120.00',
        actor: { name: 'Nordic Coffee Co', role: 'Supplier' },
      },
      {
        id: 'finance-signoff',
        title: 'Finance Approver Sign-Off Completed',
        detail: 'Four-eyes verification cleared claim above $1,000 governance threshold.',
        state: 'done',
        timestamp: 'Oct 17',
        metric: 'Approved',
        actor: { name: 'Marcus Chen', role: 'Finance Approver' },
      },
      {
        id: 'ledger-reconciled',
        title: 'QuickBooks VendorCredit #VC-88421 Synced',
        detail: 'Recovery posted cleanly to AP ledger; annual spend trajectory updated.',
        state: 'done',
        timestamp: 'Oct 17',
        metric: 'Settled',
        actor: { name: 'Elena Vance', role: 'AP Controller' },
      },
    ],
  },
];

export const DUAL_SIGNOFF_INSERT_ROW: ProcessTimelineItem = {
  id: 'dual-signoff-gate',
  title: 'Dual-Sign-Off Policy Check (> $1,000)',
  detail: 'Inserted governance gate: requires second Finance Approver before credit release.',
  state: 'live',
  timestamp: 'Policy rule',
  metric: '2nd approver',
  actor: { name: 'David Park', role: 'CFO Delegate' },
};
