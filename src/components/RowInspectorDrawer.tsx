import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, TrendingUp, X } from 'lucide-react';
import { formatCurrencyValue } from '../lib/diffEngine';
import type { DiffRow } from '../lib/types';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';
import type { SkuHistorySummary } from '../lib/vendorHistory';
import { PriceSparkline } from './PriceSparkline';

interface RowInspectorDrawerProps {
  row: DiffRow | null;
  skuHistory?: SkuHistorySummary | null;
  vendorName?: string | null;
  monthlyQtyMap: Record<string, number>;
  canStepPrev?: boolean;
  canStepNext?: boolean;
  onStepRow?: (direction: 'prev' | 'next') => void;
  onChangeMonthlyQty: (
    rowKey: string,
    qty: number,
    persistNow?: boolean,
    rawSku?: string
  ) => void;
  onSaveMatchToCrosswalk?: (oldSku: string, newSku: string, productName?: string) => void;
  onClose: () => void;
}

export function RowInspectorDrawer({
  row,
  skuHistory = null,
  vendorName = null,
  monthlyQtyMap,
  canStepPrev = false,
  canStepNext = false,
  onStepRow,
  onChangeMonthlyQty,
  onSaveMatchToCrosswalk,
  onClose,
}: RowInspectorDrawerProps) {
  const [qtyInput, setQtyInput] = useState('25');
  const [crosswalkSavedForId, setCrosswalkSavedForId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const isOpen = Boolean(row || skuHistory);
  const activeKey = skuHistory?.normalizedSku ?? row?.id ?? '';
  const activeRawSku = row?.sku ?? skuHistory?.rawSku ?? '';
  const activeName = row?.name ?? skuHistory?.name ?? '';
  const activeCurrency = row?.currency ?? skuHistory?.currency ?? 'USD';

  useModalFocusTrap(isOpen, dialogRef, onClose);

  useEffect(() => {
    if (!isOpen) return;
    const saved =
      (skuHistory && monthlyQtyMap[skuHistory.normalizedSku] !== undefined
        ? monthlyQtyMap[skuHistory.normalizedSku]
        : undefined) ??
      (row && monthlyQtyMap[row.id] !== undefined ? monthlyQtyMap[row.id] : undefined) ??
      skuHistory?.monthlyQty;
    setQtyInput(String(saved ?? 25));
  }, [isOpen, row, skuHistory, monthlyQtyMap]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (
        onStepRow &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        document.activeElement?.tagName !== 'INPUT'
      ) {
        e.preventDefault();
        if (e.key === 'ArrowDown' && canStepNext) onStepRow('next');
        if (e.key === 'ArrowUp' && canStepPrev) onStepRow('prev');
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onStepRow, canStepNext, canStepPrev]);

  if (!isOpen) return null;

  const parsedQty = Math.max(0, Number.parseFloat(qtyInput) || 0);
  const effectiveDeltaPerUnit =
    row?.unitCostDelta !== undefined && row?.unitCostDelta !== null
      ? row.unitCostDelta
      : skuHistory
        ? skuHistory.latestUnitCost - skuHistory.firstUnitCost
        : null;
  const monthlyUnitImpact =
    effectiveDeltaPerUnit !== null ? effectiveDeltaPerUnit * parsedQty : null;
  const annualUnitImpact = monthlyUnitImpact !== null ? monthlyUnitImpact * 12 : null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#111318]/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="row-inspector-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#F8F9FB] h-full border-l border-[#E2E6EE] flex flex-col overflow-hidden shadow-2xl rb-slide-in-right"
      >
        <div className="px-6 py-4 bg-white border-b border-[#E2E6EE] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono tabular-nums text-xs text-[#475569]">
              {activeRawSku}
              {vendorName ? ` · ${vendorName}` : ''}
              {row?.matchMethod === 'normalized_sku' && row.oldSku
                ? ` · matched from ${row.oldSku}`
                : row?.matchMethod === 'fuzzy_confirmed' && row.oldSku
                  ? ` · linked from ${row.oldSku}`
                  : ''}
            </div>
            <h2
              id="row-inspector-title"
              className="font-display text-base font-semibold text-[#111318] mt-0.5 leading-snug"
            >
              {activeName}
            </h2>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onStepRow && (canStepPrev || canStepNext) && (
              <>
                <button
                  type="button"
                  disabled={!canStepPrev}
                  onClick={() => onStepRow('prev')}
                  aria-label="Previous SKU"
                  title="Previous SKU (↑)"
                  className="p-1.5 text-[#475569] hover:text-[#111318] disabled:opacity-30 rounded-lg hover:bg-[#F1F4F8] cursor-pointer"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={!canStepNext}
                  onClick={() => onStepRow('next')}
                  aria-label="Next SKU"
                  title="Next SKU (↓)"
                  className="p-1.5 text-[#475569] hover:text-[#111318] disabled:opacity-30 rounded-lg hover:bg-[#F1F4F8] cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close row inspector"
              className="p-1.5 text-[#475569] hover:text-[#111318] rounded-lg hover:bg-[#F1F4F8] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {row?.matchMethod === 'fuzzy_confirmed' && row.oldSku && row.sku && onSaveMatchToCrosswalk && (
            <div className="p-3.5 rounded-xl bg-[#F0FDFA] border border-[#99F6E4] flex items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                <div className="font-semibold text-[#0D6E66]">Confirmed SKU Rename</div>
                <div className="font-mono text-[#111318] mt-0.5 truncate">
                  {row.oldSku} → {row.sku}
                </div>
              </div>
              <button
                type="button"
                disabled={crosswalkSavedForId === row.id}
                onClick={() => {
                  onSaveMatchToCrosswalk(row.oldSku!, row.sku, row.name);
                  setCrosswalkSavedForId(row.id);
                }}
                className="rb-btn-primary px-3 py-1.5 text-[11px] font-medium rounded-lg shrink-0 disabled:opacity-65 cursor-pointer whitespace-nowrap"
              >
                {crosswalkSavedForId === row.id ? 'Saved to Crosswalk' : 'Save Match to Crosswalk'}
              </button>
            </div>
          )}

          {/* 12-Month Historical Sparkline Section */}
          {skuHistory && skuHistory.points.length > 0 && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-[#0D6E66]" />
                  <h3 className="font-display text-xs font-semibold text-[#475569]">
                    12-Month Unit Cost History ({skuHistory.points.length} snapshots)
                  </h3>
                </div>
                <span
                  data-testid="inspector-cumulative-pct"
                  className={`font-mono tabular-nums text-xs font-bold whitespace-nowrap shrink-0 ${
                    skuHistory.cumulativeUnitChangePct > 0.5
                      ? 'text-[#BE123C]'
                      : skuHistory.cumulativeUnitChangePct < -0.5
                        ? 'text-[#15803D]'
                        : 'text-[#475569]'
                  }`}
                >
                  {skuHistory.cumulativeUnitChangePct > 0 ? '+' : ''}
                  {skuHistory.cumulativeUnitChangePct.toFixed(1)}% total
                </span>
              </div>

              <PriceSparkline
                points={skuHistory.points}
                currency={skuHistory.currency}
                variant="detailed"
                ariaLabel={`${skuHistory.rawSku} 12-month unit cost history`}
              />
            </div>
          )}

          {/* Direct Two-File Diff Verification */}
          {row && (
            <div>
              <h3 className="font-display text-xs font-semibold text-[#475569]">
                Unit Cost Verification
              </h3>
              <div className="mt-3 divide-y divide-[#E2E6EE] border-t border-b border-[#E2E6EE] text-sm">
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <span className="text-[#475569]">Baseline (Old)</span>
                  <span className="font-mono tabular-nums text-[#111318] text-right">
                    {row.oldItem ? (
                      <>
                        {formatCurrencyValue(row.oldItem.price, row.oldItem.currency)} ÷{' '}
                        {row.oldItem.packQty} ={' '}
                        <strong className="font-semibold">
                          {formatCurrencyValue(row.oldItem.unitCost, row.oldItem.currency)}
                        </strong>
                        /{row.oldItem.packUnit}
                      </>
                    ) : (
                      'Not in baseline'
                    )}
                  </span>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-4">
                  <span className="text-[#475569]">Updated (New)</span>
                  <span className="font-mono tabular-nums text-[#111318] text-right">
                    {row.newItem ? (
                      <>
                        {formatCurrencyValue(row.newItem.price, row.newItem.currency)} ÷{' '}
                        {row.newItem.packQty} ={' '}
                        <strong className="font-semibold">
                          {formatCurrencyValue(row.newItem.unitCost, row.newItem.currency)}
                        </strong>
                        /{row.newItem.packUnit}
                      </>
                    ) : (
                      'Removed from updated catalog'
                    )}
                  </span>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-4">
                  <span className="text-[#475569]">Line Price Change</span>
                  <span className="font-mono tabular-nums text-[#475569]">
                    {row.priceDelta !== null && row.priceDeltaPct !== null
                      ? `${row.priceDelta > 0 ? '+' : ''}${formatCurrencyValue(row.priceDelta, row.currency)} (${row.priceDeltaPct > 0 ? '+' : ''}${row.priceDeltaPct.toFixed(2)}%)`
                      : '—'}
                  </span>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-4">
                  <div>
                    <span className="font-medium text-[#111318]">True Unit Cost Change</span>
                    {row.oldNormalizedRateLabel && row.newNormalizedRateLabel && (
                      <div className="font-mono tabular-nums text-[11px] text-[#BE123C] mt-0.5">
                        Normalized: {row.oldNormalizedRateLabel} → {row.newNormalizedRateLabel}
                      </div>
                    )}
                  </div>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      (row.unitCostDeltaPct ?? 0) > 0.05
                        ? 'text-[#BE123C]'
                        : (row.unitCostDeltaPct ?? 0) < -0.05
                          ? 'text-[#15803D]'
                          : 'text-[#475569]'
                    }`}
                  >
                    {row.unitCostDelta !== null && row.unitCostDeltaPct !== null
                      ? `${row.unitCostDelta > 0 ? '+' : ''}${formatCurrencyValue(row.unitCostDelta, row.currency)} (${row.unitCostDeltaPct > 0 ? '+' : ''}${row.unitCostDeltaPct.toFixed(2)}%)`
                      : '—'}
                  </span>
                </div>
              </div>

              {row.status === 'shrinkflation' && !row.netContentShrinkNote && (
                <p className="mt-3 text-xs text-[#9F1239] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3.5 py-2.5 leading-relaxed">
                  Pack-size shrinkflation detected: the printed line price changed by{' '}
                  <span className="font-mono tabular-nums font-semibold">
                    {row.priceDeltaPct?.toFixed(1)}%
                  </span>
                  , but the pack dropped from{' '}
                  <span className="font-mono tabular-nums font-semibold">
                    {row.oldItem?.packQty}
                  </span>{' '}
                  to{' '}
                  <span className="font-mono tabular-nums font-semibold">
                    {row.newItem?.packQty}
                  </span>
                  , pushing your real per-unit cost up by{' '}
                  <span className="font-mono tabular-nums font-semibold">
                    +{row.unitCostDeltaPct?.toFixed(1)}%
                  </span>
                  .
                </p>
              )}

              {row.netContentShrinkNote && (
                <p className="mt-3 text-xs text-[#9F1239] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3.5 py-2.5 leading-relaxed">
                  <strong className="font-semibold">Weight / Volume Shrinkflation:</strong>{' '}
                  {row.netContentShrinkNote}
                  {row.oldNormalizedRateLabel && row.newNormalizedRateLabel ? (
                    <>
                      {' '}
                      — effective normalized rate rose from{' '}
                      <span className="font-mono tabular-nums font-semibold">
                        {row.oldNormalizedRateLabel}
                      </span>{' '}
                      to{' '}
                      <span className="font-mono tabular-nums font-semibold">
                        {row.newNormalizedRateLabel}
                      </span>{' '}
                      (
                      <span className="font-mono tabular-nums font-semibold">
                        +{row.unitCostDeltaPct?.toFixed(1)}%
                      </span>
                      ).
                    </>
                  ) : null}
                </p>
              )}

              {row.extremeAnomaly && (
                <p className="mt-3 text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3.5 py-2.5 leading-relaxed">
                  Extreme anomaly flagged (≥50% jump). Confirm with your vendor that this is not a
                  decimal-point or unit-of-measure typo before updating store prices.
                </p>
              )}
            </div>
          )}

          {effectiveDeltaPerUnit !== null && (
            <div className="pt-4 border-t border-[#E2E6EE]">
              <h3 className="font-display text-xs font-semibold text-[#475569]">
                Margin Impact Calculator
              </h3>
              <p className="text-xs text-[#475569] mt-1">
                {vendorName
                  ? `Monthly unit volume is saved for ${vendorName} when you finish editing.`
                  : 'Enter how many individual units you buy per month to see the exact cash impact.'}
              </p>

              <div className="mt-3">
                <label
                  htmlFor="inspector-monthly-qty"
                  className="block text-xs font-medium text-[#111318] mb-1.5"
                >
                  Monthly Units Purchased
                </label>
                <input
                  id="inspector-monthly-qty"
                  type="number"
                  min={0}
                  step={1}
                  value={qtyInput}
                  onChange={(e) => {
                    setQtyInput(e.target.value);
                    const val = Math.max(0, Number.parseFloat(e.target.value) || 0);
                    onChangeMonthlyQty(activeKey, val, false, activeRawSku);
                  }}
                  onBlur={() => {
                    const val = Math.max(0, Number.parseFloat(qtyInput) || 0);
                    onChangeMonthlyQty(activeKey, val, true, activeRawSku);
                  }}
                  className="w-full px-3 py-2 font-mono tabular-nums text-sm bg-white border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-px bg-[#E2E6EE] border border-[#E2E6EE] rounded-lg overflow-hidden">
                <div className="p-3.5 bg-white">
                  <div className="text-xs text-[#475569]">Monthly Cost Impact</div>
                  <div
                    data-testid="inspector-monthly-impact"
                    className={`mt-1 font-mono tabular-nums text-lg font-semibold ${
                      (monthlyUnitImpact ?? 0) > 0
                        ? 'text-[#BE123C]'
                        : (monthlyUnitImpact ?? 0) < 0
                          ? 'text-[#15803D]'
                          : 'text-[#111318]'
                    }`}
                  >
                    {monthlyUnitImpact !== null
                      ? `${monthlyUnitImpact > 0 ? '+' : ''}${formatCurrencyValue(monthlyUnitImpact, activeCurrency)}`
                      : '—'}
                  </div>
                </div>

                <div className="p-3.5 bg-white">
                  <div className="text-xs text-[#475569]">Annualized Impact</div>
                  <div
                    data-testid="inspector-annual-impact"
                    className={`mt-1 font-mono tabular-nums text-lg font-semibold ${
                      (annualUnitImpact ?? 0) > 0
                        ? 'text-[#BE123C]'
                        : (annualUnitImpact ?? 0) < 0
                          ? 'text-[#15803D]'
                          : 'text-[#111318]'
                    }`}
                  >
                    {annualUnitImpact !== null
                      ? `${annualUnitImpact > 0 ? '+' : ''}${formatCurrencyValue(annualUnitImpact, activeCurrency)}`
                      : '—'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {row && (
            <div className="pt-4 border-t border-[#E2E6EE] text-xs text-[#475569] space-y-1.5 font-mono tabular-nums">
              <div className="font-display font-semibold text-[#475569]">Source Row Trace</div>
              {row.oldItem && (
                <div>
                  Baseline row #{row.oldItem.sourceRowNumber} · raw price &quot;
                  {row.oldItem.rawPrice}&quot; · pack from {row.oldItem.packSource}
                </div>
              )}
              {row.newItem && (
                <div>
                  Updated row #{row.newItem.sourceRowNumber} · raw price &quot;
                  {row.newItem.rawPrice}&quot; · pack from {row.newItem.packSource}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
