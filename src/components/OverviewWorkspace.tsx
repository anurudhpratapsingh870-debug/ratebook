import { useState } from 'react';
import { ArrowRight, CheckCircle2, FileSpreadsheet, GitCompare, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatCurrencyValue } from '../lib/diffEngine';
import {
  computeVendorInflationSummary,
  sortSnapshotsChronologically,
  type CatalogSnapshotRecord,
  type VendorRecord,
} from '../lib/vendorHistory';
import type {
  ActionQueueItem,
  ExecutiveVerdictSummary,
  WorkbenchView,
} from '../lib/workbenchMetrics';
import { AnimatedStepper, Step } from './AnimatedStepper';
import { AnimatedCurrency } from './AnimatedNumber';
import { InitialsAvatar } from './InitialsAvatar';
import { PriceSparkline } from './PriceSparkline';

interface OverviewWorkspaceProps {
  verdict: ExecutiveVerdictSummary;
  actionQueue: ActionQueueItem[];
  vendors: VendorRecord[];
  snapshotsByVendor: Record<string, CatalogSnapshotRecord[]>;
  volumesByVendor: Record<string, Record<string, number>>;
  hasActiveDiff: boolean;
  activeCompareLabel: string;
  isSamplePreview?: boolean;
  isCleanWorkspace?: boolean;
  onExecuteQueueAction: (item: ActionQueueItem) => void;
  onNavigateView: (view: WorkbenchView) => void;
  onOpenVendor: (vendorId: string) => void;
  onLoadUsSample: () => void;
  onLoadEuSample: () => void;
  onStartCleanWorkspace?: () => void;
  onRestoreSamplePreview?: () => void;
}

export function OverviewWorkspace({
  verdict,
  actionQueue,
  vendors,
  snapshotsByVendor,
  volumesByVendor,
  hasActiveDiff,
  activeCompareLabel,
  isSamplePreview = false,
  isCleanWorkspace = false,
  onExecuteQueueAction,
  onNavigateView,
  onOpenVendor,
  onLoadUsSample,
  onLoadEuSample,
  onStartCleanWorkspace,
  onRestoreSamplePreview,
}: OverviewWorkspaceProps) {
  const [hoveredSegment, setHoveredSegment] = useState<string | null>(null);

  const vendorWatchlist = vendors.map((vendor) => {
    const snaps = sortSnapshotsChronologically(snapshotsByVendor[vendor.id] ?? []);
    const vols = volumesByVendor[vendor.id] ?? {};
    const summary = computeVendorInflationSummary(snaps, vols);
    const leadSku = summary.skuHistories[0] ?? null;
    return { vendor, snaps, summary, leadSku };
  });

  const SEGMENT_META: Record<
    'recovered' | 'open_claims' | 'invoice' | 'rfq',
    { color: string; targetView: WorkbenchView }
  > = {
    recovered: { color: '#15803D', targetView: 'disputes' },
    open_claims: { color: '#0D6E66', targetView: 'disputes' },
    invoice: { color: '#BE123C', targetView: 'invoices' },
    rfq: { color: '#2563EB', targetView: 'rfq' },
  };
  const breakdownSegments = verdict.breakdownSegments.map((seg) => ({
    ...seg,
    amount: Math.max(0, seg.amount),
    color: SEGMENT_META[seg.id].color,
    targetView: SEGMENT_META[seg.id].targetView,
  }));
  const segmentTotal = breakdownSegments.reduce((acc, s) => acc + s.amount, 0);
  const barDenominator = segmentTotal || 1;
  const activeHoverSeg = breakdownSegments.find((s) => s.id === hoveredSegment) ?? null;

  const isFreshCleanWorkspace = isCleanWorkspace && vendors.length === 0 && !hasActiveDiff;
  const [showGuidedWalkthrough, setShowGuidedWalkthrough] = useState<boolean>(isFreshCleanWorkspace);
  const [guideStep, setGuideStep] = useState<number>(hasActiveDiff ? 2 : 1);

  return (
    <section className="py-5 sm:py-6 space-y-5">
      <AnimatePresence initial={false}>
        {(isFreshCleanWorkspace || showGuidedWalkthrough) && (
          <motion.div
            key="overview-guided-stepper"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            data-testid="overview-quickstart-strip"
          >
            <AnimatedStepper
              variant="workbench"
              compact
              currentStep={guideStep}
              onStepChange={setGuideStep}
              onFinalStepCompleted={() => {
                setShowGuidedWalkthrough(false);
                onNavigateView('invoices');
              }}
              backButtonText="Back"
              nextButtonText="Continue"
              completeButtonText="Open 90-Day Bill Guard"
            >
              <Step
                label="Compare Catalogs"
                title="01. Drop Old & New Supplier Price Lists"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5 text-xs text-[#475569] max-w-xl">
                    <p>
                      Compare Excel, CSV, or PDF price lists directly in your browser to surface
                      pack-size shrinkflation, SKU drift, and unit-cost jumps.
                    </p>
                    <p className="font-mono text-[11px] text-[#0D6E66] font-medium">
                      {hasActiveDiff
                        ? `Active comparison ready: ${activeCompareLabel}`
                        : 'Status: Ready for your first catalog diff or specimen'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onNavigateView('compare')}
                      className="rb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      Open Price Checker
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {!hasActiveDiff && (
                      <button
                        type="button"
                        onClick={onLoadUsSample}
                        className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        Load US Sample
                      </button>
                    )}
                  </div>
                </div>
              </Step>

              <Step
                label="Lock Rate Cards"
                title="02. Save Supplier Baselines & Crosswalk SKUs"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5 text-xs text-[#475569] max-w-xl">
                    <p>
                      Save audited price lists as permanent supplier snapshots to track 12-month
                      inflation trajectories and lock approved contract rates.
                    </p>
                    <p className="font-mono text-[11px] text-[#0D6E66] font-medium">
                      {vendors.length > 0
                        ? `${vendors.length} supplier workspace(s) currently tracked`
                        : 'No suppliers saved yet — save directly from Price Checker'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateView('vendors')}
                    className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open Vendors &amp; Index
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </Step>

              <Step
                label="Guard AP Bills"
                title="03. Audit 90 Days of Bills & Recover Credits"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5 text-xs text-[#475569] max-w-xl">
                    <p>
                      Reconcile QuickBooks Online bills, Gmail attachments, or uploaded PDF invoices
                      against your locked rate cards and issue VendorCredits for variances.
                    </p>
                    <p className="font-mono text-[11px] text-[#111318] font-medium">
                      {verdict.invoiceOverchargeBase > 0
                        ? `Flagged invoice leakage: ${formatCurrencyValue(verdict.invoiceOverchargeBase, verdict.baseCurrency)}`
                        : 'Ready to audit QuickBooks Online or PDF bills'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateView('settings')}
                    className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Connect QuickBooks / Drive
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </Step>
            </AnimatedStepper>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Unified Single-Elevation Executive Financial Desk */}
      <div className="rb-banner-enter rb-surface rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-[#E2E6EE]">
        {/* Left 7 Cols: Focal Spend Position & Composition Bar */}
        <div className="lg:col-span-7 flex flex-col justify-between bg-white">
          <div className="p-5 sm:p-7 border-b border-[#E2E6EE] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
              <div className="flex items-center gap-3">
                <span className="font-semibold text-[#111318]">Executive Spend Summary</span>
                {!isFreshCleanWorkspace && (
                  <button
                    type="button"
                    data-testid="overview-guided-walkthrough-toggle"
                    onClick={() => setShowGuidedWalkthrough((prev) => !prev)}
                    className="inline-flex items-center gap-1 font-medium text-[#0D6E66] hover:text-[#0A5650] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    {showGuidedWalkthrough ? 'Hide 3-Step Guide' : '3-Step Workflow'}
                  </button>
                )}
              </div>
              <span className="tabular-nums font-mono text-[11px] inline-flex flex-wrap items-center gap-2">
                <span
                  className={
                    isSamplePreview ? 'text-[#B45309] font-medium' : 'text-[#0D6E66] font-medium'
                  }
                >
                  {isSamplePreview ? 'Demo Workspace Preview' : 'Live Workspace Data'}
                </span>
                {isSamplePreview && onStartCleanWorkspace && (
                  <>
                    <span aria-hidden="true" className="text-[#CBD2DE]">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={onStartCleanWorkspace}
                      className="font-sans font-semibold text-[#111318] hover:text-[#0D6E66] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                    >
                      Start Clean
                    </button>
                  </>
                )}
                {isCleanWorkspace && vendors.length === 0 && onRestoreSamplePreview && (
                  <>
                    <span aria-hidden="true" className="text-[#CBD2DE]">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={onRestoreSamplePreview}
                      className="font-sans font-semibold text-[#0D6E66] hover:text-[#0A5650] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                    >
                      Restore Samples
                    </button>
                  </>
                )}
                <span aria-hidden="true" className="text-[#CBD2DE]">
                  ·
                </span>
                <span>
                  {verdict.baseCurrency} ·{' '}
                  {isFreshCleanWorkspace ? 'Getting Started' : `${actionQueue.length} open items`}
                </span>
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="font-display tabular-nums text-4xl sm:text-[44px] leading-none font-bold tracking-[-0.03em] text-[#111318]">
                  <AnimatedCurrency
                    testId="overview-verdict-total"
                    value={verdict.totalProtectedAndRecoverableBase}
                    currency={verdict.baseCurrency}
                  />
                </h1>
                <span className="text-sm font-medium text-[#475569]">
                  recoverable &amp; protected across your pipeline
                </span>
              </div>
              <p className="text-[13px] text-[#475569] max-w-xl leading-relaxed">
                {isFreshCleanWorkspace
                  ? 'Your workspace is clean and ready. Upload two supplier price lists, connect Gmail & Drive, or create your first supplier workspace.'
                  : actionQueue.length > 0
                    ? `${actionQueue.length} prioritized items need review across invoices, retail margins, RFQs, and supplier claims — converted at live ECB rates.`
                    : 'All procurement queues are clear across catalogs, invoices, margins, and claims.'}
              </p>
            </div>

            {/* Interactive Proportional Spend Breakdown Bar */}
            <div className="pt-1 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[#475569]">
                <span className="font-medium truncate">
                  {activeHoverSeg
                    ? `${activeHoverSeg.label}: ${formatCurrencyValue(activeHoverSeg.amount, verdict.baseCurrency)} (${Math.round((activeHoverSeg.amount / barDenominator) * 100)}%)`
                    : 'Pipeline Value Composition'}
                </span>
                <span className="tabular-nums font-mono text-[11px] text-[#475569] shrink-0">
                  {formatCurrencyValue(segmentTotal, verdict.baseCurrency)} tracked
                </span>
              </div>

              <div
                className="h-2 w-full rounded-full bg-[#F1F4F8] overflow-hidden flex gap-0.5"
                role="group"
                aria-label="Pipeline financial breakdown"
              >
                {breakdownSegments.map((seg) => {
                  const pct = Math.max(seg.amount > 0 ? 4 : 0, (seg.amount / barDenominator) * 100);
                  if (pct === 0) return null;
                  const dimmed = hoveredSegment !== null && hoveredSegment !== seg.id;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onMouseEnter={() => setHoveredSegment(seg.id)}
                      onMouseLeave={() => setHoveredSegment(null)}
                      onFocus={() => setHoveredSegment(seg.id)}
                      onBlur={() => setHoveredSegment(null)}
                      onClick={() => onNavigateView(seg.targetView)}
                      aria-label={`${seg.label}: ${formatCurrencyValue(seg.amount, verdict.baseCurrency)}`}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: seg.color,
                        opacity: dimmed ? 0.35 : 1,
                      }}
                      className="h-full first:rounded-l-full last:rounded-r-full rb-bar-grow transition-opacity duration-150 cursor-pointer"
                    />
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#475569]">
                {breakdownSegments.map((seg) => (
                  <button
                    key={seg.id}
                    type="button"
                    onMouseEnter={() => setHoveredSegment(seg.id)}
                    onMouseLeave={() => setHoveredSegment(null)}
                    onClick={() => onNavigateView(seg.targetView)}
                    className="inline-flex items-center gap-1.5 hover:text-[#111318] transition-colors cursor-pointer"
                  >
                    <span
                      className="w-2.5 h-1.5 rounded-[1px] shrink-0"
                      style={{ backgroundColor: seg.color }}
                      aria-hidden="true"
                    />
                    <span>{seg.label}</span>
                    <span className="tabular-nums font-medium text-[#111318]">
                      {formatCurrencyValue(seg.amount, verdict.baseCurrency)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Grounded Action Strip */}
          <div className="px-5 sm:px-7 py-3.5 bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {hasActiveDiff ? (
                <button
                  type="button"
                  onClick={() => onNavigateView('compare')}
                  className="rb-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <GitCompare className="w-3.5 h-3.5 text-[#2DD4BF]" />
                  Resume Audit ({activeCompareLabel})
                </button>
              ) : isCleanWorkspace ? (
                <button
                  type="button"
                  onClick={() => onNavigateView('compare')}
                  className="rb-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <GitCompare className="w-3.5 h-3.5 text-[#2DD4BF]" />
                  Upload Price Lists
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onLoadUsSample}
                  className="rb-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <GitCompare className="w-3.5 h-3.5 text-[#2DD4BF]" />
                  Run US Sample Audit
                </button>
              )}
              <button
                type="button"
                onClick={onLoadEuSample}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#0D6E66]" />
                Load EU Catalog (EUR)
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigateView('compare')}
              className="text-xs font-semibold text-[#0D6E66] hover:text-[#0A5650] inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
            >
              Upload your files
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Right 5 Cols: Clean Hairline-Divided 2x2 Financial Readout Matrix */}
        <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 border-t lg:border-t-0 border-[#E2E6EE] bg-white">
          <button
            type="button"
            onClick={() => onNavigateView('invoices')}
            className="p-5 sm:p-6 text-left flex flex-col justify-between border-b sm:border-r border-[#E2E6EE] hover:bg-[#FAFBFD] transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#475569]">
              <span>Invoice Leakage</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#BE123C] group-hover:translate-x-0.5 transition-all" />
            </div>
            <div className="mt-4 space-y-1.5">
              <div
                className={`font-display tabular-nums text-[26px] leading-tight font-bold tracking-[-0.02em] ${
                  verdict.invoiceOverchargeBase > 0 ? 'text-[#BE123C]' : 'text-[#15803D]'
                }`}
              >
                <AnimatedCurrency
                  value={verdict.invoiceOverchargeBase}
                  currency={verdict.baseCurrency}
                  prefix={verdict.invoiceOverchargeBase > 0 ? '+' : ''}
                />
              </div>
              <div className="text-xs text-[#475569]">
                {verdict.invoiceOverchargeBase > 0
                  ? 'Overbilled vs approved rate card'
                  : 'All invoice lines verified'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateView('rfq')}
            className="p-5 sm:p-6 text-left flex flex-col justify-between border-b border-[#E2E6EE] hover:bg-[#FAFBFD] transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#475569]">
              <span>RFQ Split Savings</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#0D6E66] group-hover:translate-x-0.5 transition-all" />
            </div>
            <div className="mt-4 space-y-1.5">
              <div className="font-display tabular-nums text-[26px] leading-tight font-bold tracking-[-0.02em] text-[#0D6E66]">
                <AnimatedCurrency
                  value={verdict.rfqSavingsBase}
                  currency={verdict.baseCurrency}
                  prefix={verdict.rfqSavingsBase > 0 ? '-' : ''}
                />
              </div>
              <div className="text-xs text-[#475569]">Lowest landed split quote</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateView('margins')}
            className="p-5 sm:p-6 text-left flex flex-col justify-between border-b sm:border-b-0 sm:border-r border-[#E2E6EE] hover:bg-[#FAFBFD] transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#475569]">
              <span>Margin Breaches</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#B45309] group-hover:translate-x-0.5 transition-all" />
            </div>
            <div className="mt-4 space-y-1.5">
              <div
                className={`font-display tabular-nums text-[26px] leading-tight font-bold tracking-[-0.02em] ${
                  verdict.breachedSkuCount > 0 ? 'text-[#B45309]' : 'text-[#15803D]'
                }`}
              >
                {verdict.breachedSkuCount}
                <span className="text-xs font-medium text-[#64748B] ml-2">
                  of {verdict.totalStoreSkuCount} SKUs
                </span>
              </div>
              <div className="text-xs text-[#475569]">
                {verdict.annualMarginErosionBase > 0
                  ? `-${formatCurrencyValue(verdict.annualMarginErosionBase, verdict.baseCurrency)}/yr gross profit at risk`
                  : verdict.breachedSkuCount > 0
                    ? 'Below target gross margin floor'
                    : 'All SKUs above margin floor'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateView('disputes')}
            className="p-5 sm:p-6 text-left flex flex-col justify-between hover:bg-[#FAFBFD] transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#475569]">
              <span>Recovered Claims</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#15803D] group-hover:translate-x-0.5 transition-all" />
            </div>
            <div className="mt-4 space-y-1.5">
              <div className="font-display tabular-nums text-[26px] leading-tight font-bold tracking-[-0.02em] text-[#15803D]">
                <AnimatedCurrency
                  value={verdict.disputesRecoveredBase}
                  currency={verdict.baseCurrency}
                />
              </div>
              <div className="text-xs text-[#475569] tabular-nums whitespace-nowrap">
                {verdict.openDisputeCount} open · {verdict.pendingApprovalCount} pending review
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Main Operational Split: Priority Action Queue (8 cols) + Supplier Watchlist (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Priority Action Queue */}
        <div className="lg:col-span-8 rb-surface rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EE] flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#111318]">
                {isFreshCleanWorkspace ? 'Getting Started' : 'Priority Action Queue'}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                {isFreshCleanWorkspace
                  ? 'Two quick steps to start catching hidden price hikes and invoice overcharges'
                  : 'Live exceptions across invoices, margins, catalogs, and open vendor claims'}
              </p>
            </div>
            <span className="tabular-nums font-mono text-xs font-semibold text-[#111318]">
              {isFreshCleanWorkspace ? '2 steps' : `${actionQueue.length} open`}
            </span>
          </div>

          {isFreshCleanWorkspace ? (
            <div className="divide-y divide-[#E2E6EE]">
              <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FAFBFD] transition-colors">
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-semibold text-[#0D6E66]">Step 1 · Price Compare</div>
                  <div className="font-display text-[14px] font-semibold text-[#111318]">
                    Upload your baseline &amp; updated supplier price lists
                  </div>
                  <p className="text-xs text-[#475569]">
                    Drop PDF, Excel, or CSV catalogs — or pull directly from Google Drive and Gmail
                    attachments.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateView('compare')}
                  className="rb-btn-primary inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open Compare
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FAFBFD] transition-colors">
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-semibold text-[#0D6E66]">Step 2 · Integrations</div>
                  <div className="font-display text-[14px] font-semibold text-[#111318]">
                    Connect Gmail, Google Drive, Sheets, or ERP webhooks
                  </div>
                  <p className="text-xs text-[#475569]">
                    Import price sheets straight from supplier emails and export audited diffs to
                    Google Sheets.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateView('settings')}
                  className="rb-btn-secondary inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open Integrations
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : actionQueue.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CheckCircle2 className="w-6 h-6 text-[#15803D] mx-auto" />
              <p className="text-sm font-medium text-[#111318]">All procurement queues clear</p>
              <p className="text-xs text-[#475569]">
                Upload a new supplier price list or invoice to check for fresh variances.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E6EE]">
              {actionQueue.map((item) => (
                <div
                  key={item.id}
                  data-testid={`queue-item-${item.id}`}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FAFBFD] transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span
                        className={`font-semibold ${
                          item.severity === 'critical'
                            ? 'text-[#BE123C]'
                            : item.severity === 'warning'
                              ? 'text-[#B45309]'
                              : 'text-[#15803D]'
                        }`}
                      >
                        {item.severity === 'critical'
                          ? 'Action Required'
                          : item.severity === 'warning'
                            ? 'Needs Review'
                            : 'Savings Ready'}
                      </span>
                      <span className="text-[#CBD2DE]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[#475569]">{item.stageLabel}</span>
                      <span className="text-[#CBD2DE]" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`tabular-nums font-mono font-medium ${
                          item.severity === 'critical'
                            ? 'text-[#BE123C]'
                            : item.severity === 'opportunity'
                              ? 'text-[#15803D]'
                              : 'text-[#111318]'
                        }`}
                      >
                        {item.impactLabel}
                      </span>
                    </div>

                    <div className="font-display text-[14px] font-semibold text-[#111318] leading-snug">
                      {item.title}
                    </div>
                    <p className="text-xs text-[#475569] leading-relaxed">{item.detail}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onExecuteQueueAction(item)}
                    className="rb-btn-secondary inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer group"
                  >
                    {item.ctaLabel}
                    <ArrowRight className="w-3.5 h-3.5 text-[#475569] group-hover:text-[#0D6E66] group-hover:translate-x-0.5 transition-all" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right 4 Cols: Supplier Watchlist */}
        <div className="lg:col-span-4">
          <div className="rb-surface rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E6EE] flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#111318]">
                  Supplier Watchlist
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">12-month unit cost trajectory</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateView('vendors')}
                className="text-xs font-semibold text-[#0D6E66] hover:text-[#0A5650] whitespace-nowrap cursor-pointer"
              >
                View all
              </button>
            </div>

            <div className="divide-y divide-[#E2E6EE]">
              {vendorWatchlist.length === 0 ? (
                <div className="px-5 py-8 text-center space-y-2">
                  <p className="text-xs font-medium text-[#111318]">No suppliers tracked yet</p>
                  <p className="text-xs text-[#475569]">
                    Create your first supplier workspace or save a catalog diff to build 12-month
                    price memory.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigateView('vendors')}
                    className="mt-1 rb-btn-secondary px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Open Vendors
                  </button>
                </div>
              ) : (
                vendorWatchlist.map(({ vendor, snaps, summary, leadSku }) => (
                  <button
                    key={vendor.id}
                    type="button"
                    onClick={() => onOpenVendor(vendor.id)}
                    className="w-full px-5 py-4 text-left hover:bg-[#FAFBFD] transition-colors cursor-pointer space-y-2.5 group"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <InitialsAvatar name={vendor.name} size="sm" />
                        <div className="min-w-0">
                          <div className="font-display text-sm font-semibold text-[#111318] group-hover:text-[#0D6E66] transition-colors truncate">
                            {vendor.name}
                          </div>
                          <div className="text-xs text-[#475569] mt-0.5 font-mono tabular-nums">
                            {vendor.currency} · {snaps.length} snapshots
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-display tabular-nums text-sm font-bold ${
                            summary.avgCumulativeInflationPct > 0.5
                              ? 'text-[#BE123C]'
                              : summary.avgCumulativeInflationPct < -0.5
                                ? 'text-[#15803D]'
                                : 'text-[#111318]'
                          }`}
                        >
                          {summary.avgCumulativeInflationPct > 0 ? '+' : ''}
                          {summary.avgCumulativeInflationPct.toFixed(1)}%
                        </div>
                        <div className="text-[11px] text-[#475569]">avg drift</div>
                      </div>
                    </div>

                    {leadSku && leadSku.points.length >= 2 && (
                      <div className="flex items-center justify-between gap-3 pt-1">
                        <span className="text-xs text-[#475569] truncate">
                          Lead mover:{' '}
                          <span className="font-mono text-[11px] text-[#111318]">
                            {leadSku.rawSku}
                          </span>
                        </span>
                        <PriceSparkline
                          points={leadSku.points}
                          currency={leadSku.currency}
                          variant="inline"
                          ariaLabel={`${vendor.name} trend`}
                        />
                      </div>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
