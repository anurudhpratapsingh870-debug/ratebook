import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, FileText, Printer, X } from 'lucide-react';
import { formatCurrencyValue } from '../lib/diffEngine';
import type { DiffResult } from '../lib/types';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';

interface ExecutiveAuditBriefModalProps {
  isOpen: boolean;
  diff: DiffResult | null;
  supplierName: string;
  oldFileName: string;
  newFileName: string;
  onClose: () => void;
}

export function ExecutiveAuditBriefModal({
  isOpen,
  diff,
  supplierName,
  oldFileName,
  newFileName,
  onClose,
}: ExecutiveAuditBriefModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  useEffect(() => {
    if (!isOpen) return;
    document.body.classList.add('rb-printing-brief');
    return () => {
      document.body.classList.remove('rb-printing-brief');
    };
  }, [isOpen]);

  const reportData = useMemo(() => {
    if (!diff) return null;
    const currency = diff.summary.primaryCurrency || 'USD';
    const hikesAndShrink = diff.rows
      .filter((r) => r.status === 'hike' || r.status === 'shrinkflation')
      .sort((a, b) => (b.unitCostDeltaPct ?? 0) - (a.unitCostDeltaPct ?? 0));
    const drops = diff.rows
      .filter((r) => r.status === 'drop')
      .sort((a, b) => (a.unitCostDeltaPct ?? 0) - (b.unitCostDeltaPct ?? 0));
    const anomalies = hikesAndShrink.filter((r) => r.extremeAnomaly);
    const shrinkRows = hikesAndShrink.filter((r) => r.status === 'shrinkflation');

    const lines: string[] = [
      `EXECUTIVE SUPPLIER PRICE AUDIT BRIEF — ${supplierName}`,
      `Generated: ${new Date().toISOString().slice(0, 10)}`,
      `Comparison: ${oldFileName} -> ${newFileName}`,
      `Currency: ${currency}${diff.summary.fxNormalizedToCurrency ? ` (FX normalized to ${diff.summary.fxNormalizedToCurrency})` : ''}`,
      '',
      'KEY FINDINGS:',
      `- Total SKUs Audited: ${diff.summary.totalCompared} (${diff.summary.matchedCount} matched)`,
      `- Unit-Cost Hikes: ${diff.summary.hikeCount + diff.summary.shrinkflationCount} (incl. ${diff.summary.shrinkflationCount} hidden pack shrinkflation)`,
      `- Average Unit-Cost Change: ${diff.summary.avgUnitChangePct >= 0 ? '+' : ''}${diff.summary.avgUnitChangePct.toFixed(1)}%`,
      `- Extreme Anomaly Alerts (>=50%): ${anomalies.length}`,
      `- Price Drops: ${diff.summary.dropCount} | Added: ${diff.summary.addedCount} | Removed: ${diff.summary.removedCount}`,
      '',
      'TOP EXPOSURE SKUS:',
      ...hikesAndShrink.slice(0, 12).map((r) => {
        const oldU = r.oldItem ? formatCurrencyValue(r.oldItem.unitCost, currency) : '—';
        const newU = r.newItem ? formatCurrencyValue(r.newItem.unitCost, currency) : '—';
        const pct = r.unitCostDeltaPct !== null ? `+${r.unitCostDeltaPct.toFixed(1)}%` : 'N/A';
        const tag =
          r.status === 'shrinkflation'
            ? ' [SHRINKFLATION]'
            : r.extremeAnomaly
              ? ' [ANOMALY]'
              : '';
        return `• ${r.sku} — ${r.name}: ${oldU} -> ${newU} (${pct})${tag}`;
      }),
    ];

    return {
      currency,
      hikesAndShrink,
      drops,
      anomalies,
      shrinkRows,
      plainText: lines.join('\n'),
    };
  }, [diff, supplierName, oldFileName, newFileName]);

  if (!isOpen || !diff || !reportData) return null;

  const handleCopyBrief = async () => {
    try {
      await navigator.clipboard.writeText(reportData.plainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111318]/50 backdrop-blur-[2px] overflow-y-auto rb-print-modal-root"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exec-brief-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl bg-white rounded-xl border border-[#E2E6EE] shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col rb-fade-in rb-print-modal-dialog"
      >
        {/* Top Modal Action Bar (hidden when printing) */}
        <div className="px-6 py-4 bg-[#F1F4F8] border-b border-[#E2E6EE] flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-[#0D6E66] shrink-0" />
            <div className="min-w-0">
              <h2
                id="exec-brief-title"
                className="font-display text-base font-semibold text-[#111318] truncate"
              >
                Executive Audit Brief
              </h2>
              <p className="text-xs text-[#475569] truncate">
                Ready to share with leadership, finance, or attach to supplier negotiations
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyBrief()}
              className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#15803D]" />
                  Copied Brief
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Text Summary
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="rb-btn-ink inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Executive Audit Brief"
              className="p-1.5 text-[#475569] hover:text-[#111318] rounded-lg hover:bg-[#E2E6EE]/60 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Canvas */}
        <div className="p-6 sm:p-8 overflow-y-auto space-y-6 bg-white">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-[#E2E6EE]">
            <div>
              <div className="text-xs font-mono font-semibold text-[#0D6E66]">
                RATEBOOK PROCUREMENT AUDIT REPORT
              </div>
              <h3 className="font-display text-2xl font-bold tracking-tight text-[#111318] mt-1">
                {supplierName}
              </h3>
              <p className="text-xs font-mono text-[#475569] mt-1">
                {oldFileName} → {newFileName}
              </p>
            </div>
            <div className="text-xs font-mono text-[#475569] sm:text-right shrink-0">
              <div>Audit Date: {new Date().toISOString().slice(0, 10)}</div>
              <div className="mt-0.5">
                Currency: {reportData.currency}
                {diff.summary.fxNormalizedToCurrency
                  ? ` (FX → ${diff.summary.fxNormalizedToCurrency})`
                  : ''}
              </div>
            </div>
          </div>

          {/* 4-Column Executive KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E6EE] border border-[#E2E6EE] rounded-lg overflow-hidden">
            <div className="bg-[#F8F9FB] p-3.5">
              <div className="text-[11px] font-medium text-[#475569]">SKUs Audited</div>
              <div className="font-mono tabular-nums text-xl font-bold text-[#111318] mt-0.5">
                {diff.summary.totalCompared}
              </div>
              <div className="text-[11px] text-[#475569]">{diff.summary.matchedCount} matched</div>
            </div>
            <div className="bg-[#F8F9FB] p-3.5">
              <div className="text-[11px] font-medium text-[#475569]">Hikes &amp; Shrinkflation</div>
              <div className="font-mono tabular-nums text-xl font-bold text-[#BE123C] mt-0.5">
                {diff.summary.hikeCount + diff.summary.shrinkflationCount}
              </div>
              <div className="text-[11px] text-[#475569]">
                {diff.summary.shrinkflationCount} pack shrink · {reportData.anomalies.length} typo alerts
              </div>
            </div>
            <div className="bg-[#F8F9FB] p-3.5">
              <div className="text-[11px] font-medium text-[#475569]">Avg Unit Cost Shift</div>
              <div
                className={`font-mono tabular-nums text-xl font-bold mt-0.5 ${
                  diff.summary.avgUnitChangePct > 0 ? 'text-[#BE123C]' : 'text-[#15803D]'
                }`}
              >
                {diff.summary.avgUnitChangePct >= 0 ? '+' : ''}
                {diff.summary.avgUnitChangePct.toFixed(1)}%
              </div>
              <div className="text-[11px] text-[#475569]">Excl. extreme anomalies</div>
            </div>
            <div className="bg-[#F8F9FB] p-3.5">
              <div className="text-[11px] font-medium text-[#475569]">Drops &amp; Catalog Churn</div>
              <div className="font-mono tabular-nums text-xl font-bold text-[#15803D] mt-0.5">
                {diff.summary.dropCount} {diff.summary.dropCount === 1 ? 'drop' : 'drops'}
              </div>
              <div className="text-[11px] text-[#475569]">
                +{diff.summary.addedCount} added · −{diff.summary.removedCount} removed
              </div>
            </div>
          </div>

          {/* Detailed Variance Ledger */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-sm font-semibold text-[#111318]">
                Flagged Price Increases &amp; Pack Shrinkflation ({reportData.hikesAndShrink.length})
              </h4>
              <span className="text-xs text-[#475569]">Sorted by highest unit-cost impact</span>
            </div>

            {reportData.hikesAndShrink.length === 0 ? (
              <div className="p-4 rounded-lg border border-[#E2E6EE] text-xs text-[#15803D] bg-[#F0FDF4]">
                No unit-cost increases or pack shrinkflation detected in this catalog comparison.
              </div>
            ) : (
              <div className="border border-[#E2E6EE] rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F8F9FB] border-b border-[#E2E6EE] text-[#475569] font-semibold">
                      <th className="py-2.5 px-3">SKU</th>
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-3 text-right">Pack Size</th>
                      <th className="py-2.5 px-3 text-right">Old Unit</th>
                      <th className="py-2.5 px-3 text-right">New Unit</th>
                      <th className="py-2.5 px-3 text-right">Unit Δ</th>
                      <th className="py-2.5 px-3">Classification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F4F8]">
                    {reportData.hikesAndShrink.slice(0, 30).map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 px-3 font-mono font-medium text-[#111318] whitespace-nowrap">
                          {row.sku}
                        </td>
                        <td className="py-2.5 px-3 text-[#111318] max-w-[240px] truncate">
                          {row.name}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-[#475569] whitespace-nowrap">
                          {row.packChanged
                            ? `${row.oldItem?.packQty ?? 1} → ${row.newItem?.packQty ?? 1}`
                            : `${row.newItem?.packQty ?? 1}`}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-[#475569] whitespace-nowrap">
                          {row.oldItem
                            ? formatCurrencyValue(row.oldItem.unitCost, reportData.currency)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right font-medium text-[#111318] whitespace-nowrap">
                          {row.newItem
                            ? formatCurrencyValue(row.newItem.unitCost, reportData.currency)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-[#BE123C] whitespace-nowrap">
                          {row.unitCostDeltaPct !== null
                            ? `+${row.unitCostDeltaPct.toFixed(1)}%`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-medium">
                          {row.extremeAnomaly ? (
                            <span className="text-[#BE123C]">Extreme Typo Alert</span>
                          ) : row.status === 'shrinkflation' ? (
                            <span className="text-[#B45309]">Pack Shrinkflation</span>
                          ) : (
                            <span className="text-[#BE123C]">Unit Hike</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Executive Recommendation & Document Footer */}
          <div className="pt-4 border-t border-[#E2E6EE] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#475569]">
            <div>
              <strong className="text-[#111318]">Recommended Next Step:</strong>{' '}
              {reportData.hikesAndShrink.length > 0
                ? `Hold automatic approval on ${reportData.hikesAndShrink.length} flagged SKU(s) and issue a supplier rate-rollback or credit memo notice before the next PO cycle.`
                : 'Catalog pricing aligns cleanly with prior contract rates—safe to release scheduled POs.'}
            </div>
            <div className="font-mono text-[11px] text-[#64748B] shrink-0">
              Verified via RateBook Cost Audit
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
