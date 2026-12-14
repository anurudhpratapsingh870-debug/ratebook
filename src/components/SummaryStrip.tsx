import { ArrowRight, CheckCircle2 } from 'lucide-react';
import type { DiffSummary, FilterTab } from '../lib/types';
import { AnimatedInteger } from './AnimatedNumber';
import { CatalogComparisonFlowGraphic } from './CraftIcons';
import { SketchAnomalyIcon } from './SketchIcons';

interface SummaryStripProps {
  summary: DiffSummary;
  activeTab?: FilterTab;
  oldFileName?: string;
  newFileName?: string;
  onQuickFilter: (tab: FilterTab) => void;
  normalizeDiffCurrency?: string;
  onToggleNormalizeDiffCurrency?: (targetCurrency: string | null) => void;
  extractionDiagnostics?: {
    model: string;
    durationMs: number;
    rowCount: number;
    missingSkuCount: number;
    warnings?: string[];
  };
}

export function SummaryStrip({
  summary,
  activeTab,
  oldFileName,
  newFileName,
  onQuickFilter,
  onToggleNormalizeDiffCurrency,
  extractionDiagnostics,
}: SummaryStripProps) {
  const totalNegativeLeaks = summary.hikeCount + summary.shrinkflationCount;
  const totalAddedRemoved = summary.addedCount + summary.removedCount;
  const avgFormatted =
    summary.avgUnitChangePct > 0
      ? `+${summary.avgUnitChangePct.toFixed(1)}%`
      : `${summary.avgUnitChangePct.toFixed(1)}%`;

  const avgToneColor =
    summary.avgUnitChangePct > 0.25
      ? 'text-[#BE123C]'
      : summary.avgUnitChangePct < -0.25
        ? 'text-[#15803D]'
        : 'text-[#111318]';

  return (
    <div className="space-y-3 mb-4 rb-banner-enter">
      {extractionDiagnostics && (
        <div className="px-4 py-2.5 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] flex flex-wrap items-center justify-between gap-2 text-xs text-[#166534]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
            <span className="font-semibold">AI Extraction Verified:</span>
            <span>
              Parsed {extractionDiagnostics.rowCount} rows in{' '}
              {(extractionDiagnostics.durationMs / 1000).toFixed(1)}s via{' '}
              {extractionDiagnostics.model}
            </span>
            {extractionDiagnostics.missingSkuCount > 0 && (
              <span className="text-[#854D0E] font-medium">
                ({extractionDiagnostics.missingSkuCount} item
                {extractionDiagnostics.missingSkuCount === 1 ? '' : 's'} matched by name)
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-[#15803D]">Zero synthetic rows</span>
        </div>
      )}

      {(summary.currencyMismatch || summary.fxNormalizedToCurrency) && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] flex flex-wrap items-center justify-between gap-3 text-sm text-[#92400E]"
        >
          <div className="flex items-start gap-3">
            <SketchAnomalyIcon className="w-5 h-5 mt-0.5 shrink-0" />
            <div>
              <span className="font-semibold">
                {summary.fxNormalizedToCurrency
                  ? `FX-Normalized to ${summary.fxNormalizedToCurrency}: `
                  : `Currency Mismatch (${summary.oldCurrency} vs ${summary.newCurrency}): `}
              </span>
              <span>
                {summary.fxNormalizedToCurrency
                  ? `Unit cost deltas are normalized into ${summary.fxNormalizedToCurrency} using live reference rates.`
                  : 'Baseline and updated files use different currencies. Percentage deltas may reflect FX changes.'}
              </span>
            </div>
          </div>

          {onToggleNormalizeDiffCurrency && (
            <div className="flex items-center gap-2 text-xs shrink-0">
              {summary.fxNormalizedToCurrency ? (
                <button
                  type="button"
                  onClick={() => onToggleNormalizeDiffCurrency(null)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-[#D97706] text-[#B45309] font-medium hover:bg-[#FEF3C7] transition-colors cursor-pointer"
                >
                  Switch to Raw Currencies
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onToggleNormalizeDiffCurrency(summary.newCurrency || 'USD')}
                  className="px-3 py-1.5 rounded-lg bg-[#D97706] text-white font-medium hover:bg-[#B45309] transition-colors cursor-pointer"
                >
                  Normalize to {summary.newCurrency || 'USD'} (Live FX)
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div data-testid="summary-strip" className="rb-surface rounded-xl overflow-hidden">
        {(oldFileName || newFileName) && (
          <div className="px-4 sm:px-5 py-2 bg-[#F8F9FB] border-b border-[#E2E6EE] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <CatalogComparisonFlowGraphic className="w-12 h-4 shrink-0" />
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span
                  className="font-medium text-[#475569] truncate max-w-[140px] sm:max-w-[200px]"
                  title={oldFileName}
                >
                  {oldFileName || 'Baseline'}
                </span>
                <span className="text-[#94A3B8] shrink-0" aria-hidden="true">
                  →
                </span>
                <span
                  className="font-semibold text-[#111318] truncate max-w-[140px] sm:max-w-[200px]"
                  title={newFileName}
                >
                  {newFileName || 'Updated'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] shrink-0 text-[#475569]">
              <span className="hidden md:inline font-medium text-[#111318]">
                {totalNegativeLeaks > 0
                  ? `${totalNegativeLeaks} price ${totalNegativeLeaks === 1 ? 'increase' : 'increases'} (${summary.shrinkflationCount} shrinkflation)`
                  : 'No unit price hikes detected'}
              </span>
              <span className="hidden md:inline text-[#CBD2DE]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums">
                {summary.primaryCurrency} · avg <strong className={avgToneColor}>{avgFormatted}</strong>
              </span>
            </div>
          </div>
        )}

        {/* Clean 4-Cell Hairline Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-[#E2E6EE]">
          <button
            type="button"
            onClick={() => onQuickFilter('all')}
            className={`relative px-4 sm:px-5 py-3.5 text-left transition-colors cursor-pointer group ${
              activeTab === 'all' ? 'bg-[#F8F9FB]' : 'bg-white hover:bg-[#FAFBFD]'
            }`}
          >
            {activeTab === 'all' && (
              <span
                className="absolute inset-x-0 top-0 h-[2px] bg-[#0D6E66]"
                aria-hidden="true"
              />
            )}
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#475569]">
              <span className="truncate">SKUs Compared</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#111318] group-hover:translate-x-0.5 transition-all shrink-0" />
            </div>
            <div className="mt-2 font-display tabular-nums text-[26px] leading-none font-bold tracking-[-0.02em] text-[#111318]">
              <AnimatedInteger value={summary.totalCompared} />
            </div>
            <div className="mt-1.5 text-xs text-[#475569] font-mono tabular-nums leading-snug">
              {summary.matchedCount} matched · avg {avgFormatted}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onQuickFilter('hikes')}
            className={`relative px-4 sm:px-5 py-3.5 text-left transition-colors cursor-pointer group ${
              activeTab === 'hikes' ? 'bg-[#F8F9FB]' : 'bg-white hover:bg-[#FAFBFD]'
            }`}
          >
            {activeTab === 'hikes' && (
              <span
                className="absolute inset-x-0 top-0 h-[2px] bg-[#BE123C]"
                aria-hidden="true"
              />
            )}
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#475569]">
              <span className="truncate">Hikes &amp; Shrink</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#BE123C] group-hover:translate-x-0.5 transition-all shrink-0" />
            </div>
            <div className="mt-2 font-display tabular-nums text-[26px] leading-none font-bold tracking-[-0.02em] text-[#BE123C]">
              <AnimatedInteger value={totalNegativeLeaks} />
            </div>
            <div className="mt-1.5 text-xs text-[#475569] font-mono tabular-nums leading-snug">
              {summary.shrinkflationCount} shrinkflation
              {summary.extremeAnomalyCount > 0
                ? ` · ${summary.extremeAnomalyCount} typo alert`
                : ` · max +${summary.maxUnitHikePct.toFixed(1)}%`}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onQuickFilter('drops')}
            className={`relative px-4 sm:px-5 py-3.5 text-left transition-colors cursor-pointer group ${
              activeTab === 'drops' ? 'bg-[#F8F9FB]' : 'bg-white hover:bg-[#FAFBFD]'
            }`}
          >
            {activeTab === 'drops' && (
              <span
                className="absolute inset-x-0 top-0 h-[2px] bg-[#15803D]"
                aria-hidden="true"
              />
            )}
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#475569]">
              <span className="truncate">Unit Cost Drops</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#15803D] group-hover:translate-x-0.5 transition-all shrink-0" />
            </div>
            <div className="mt-2 font-display tabular-nums text-[26px] leading-none font-bold tracking-[-0.02em] text-[#15803D]">
              <AnimatedInteger value={summary.dropCount} />
            </div>
            <div className="mt-1.5 text-xs text-[#475569] font-mono tabular-nums leading-snug">
              {summary.unchangedCount} unchanged SKUs
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onQuickFilter(summary.exceptionCount > 0 ? 'exceptions' : 'added_removed')
            }
            className={`relative px-4 sm:px-5 py-3.5 text-left transition-colors cursor-pointer group ${
              activeTab === 'exceptions' || activeTab === 'added_removed'
                ? 'bg-[#F8F9FB]'
                : 'bg-white hover:bg-[#FAFBFD]'
            }`}
          >
            {(activeTab === 'exceptions' || activeTab === 'added_removed') && (
              <span
                className="absolute inset-x-0 top-0 h-[2px] bg-[#B45309]"
                aria-hidden="true"
              />
            )}
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#475569]">
              <span className="truncate">Added · Removed</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#B45309] group-hover:translate-x-0.5 transition-all shrink-0" />
            </div>
            <div className="mt-2 font-display tabular-nums text-[26px] leading-none font-bold tracking-[-0.02em] text-[#111318] flex items-baseline gap-2 flex-wrap">
              <AnimatedInteger value={totalAddedRemoved} />
              {summary.exceptionCount > 0 && (
                <span className="text-[#B45309] text-xs font-semibold font-sans">
                  {summary.exceptionCount} review
                </span>
              )}
            </div>
            <div className="mt-1.5 text-xs text-[#475569] font-mono tabular-nums leading-snug">
              +{summary.addedCount} added · −{summary.removedCount} removed
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
