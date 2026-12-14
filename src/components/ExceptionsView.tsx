import { Check, X } from 'lucide-react';
import { formatCurrencyValue } from '../lib/diffEngine';
import type { DiffException } from '../lib/types';
import { SketchAnomalyIcon, SketchLinkTagIcon } from './SketchIcons';

interface ExceptionsViewProps {
  exceptions: DiffException[];
  onConfirmFuzzyMatch: (oldRowId: string, newRowId: string) => void;
  onDismissFuzzyMatch: (oldRowId: string, newRowId: string) => void;
}

export function ExceptionsView({
  exceptions,
  onConfirmFuzzyMatch,
  onDismissFuzzyMatch,
}: ExceptionsViewProps) {
  if (exceptions.length === 0) {
    return (
      <div className="py-12 px-6 text-center">
        <p className="text-sm font-medium text-[#111318]">Zero unresolved exceptions</p>
        <p className="text-xs text-[#475569] mt-1">
          No duplicate SKUs, currency conflicts, unaligned columns, unreadable prices, or unmatched
          renamed SKU candidates remain.
        </p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-[#E2E6EE]">
      {exceptions.map((ex) => {
        const isFuzzy = ex.type === 'fuzzy_candidate' && ex.oldItem && ex.newItem;
        const typeLabel =
          ex.type === 'fuzzy_candidate'
            ? 'Possible Renamed SKU'
            : ex.type === 'duplicate_sku'
              ? 'Duplicate SKU'
              : ex.type === 'currency_mismatch'
                ? 'Currency Mismatch'
                : ex.type === 'unaligned_columns'
                  ? 'Column Alignment Shift'
                  : 'Unparseable Price';

        return (
          <div
            key={ex.id}
            className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F8F9FB] transition-colors"
          >
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium">
                {isFuzzy ? (
                  <SketchLinkTagIcon className="w-4 h-4 text-[#B45309] shrink-0" />
                ) : (
                  <SketchAnomalyIcon className="w-4 h-4 text-[#B45309] shrink-0" />
                )}
                <span className="text-[#B45309]">{typeLabel}</span>
                <span aria-hidden="true" className="text-[#CBD2DE]">
                  ·
                </span>
                <span className="text-[#475569]">
                  {ex.side === 'both'
                    ? 'Cross-file check'
                    : ex.side === 'old'
                      ? 'Baseline file'
                      : 'Updated file'}
                </span>
              </div>

              <div className="text-sm font-medium text-[#111318]">{ex.title}</div>
              <p className="text-xs text-[#475569] leading-relaxed">{ex.detail}</p>

              {isFuzzy && ex.oldItem && ex.newItem && (
                <div className="pt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-[#475569]">
                  <span>
                    Old: {ex.oldItem.rawSku || '—'} ·{' '}
                    {formatCurrencyValue(ex.oldItem.unitCost, ex.oldItem.currency)}/unit (pack{' '}
                    {ex.oldItem.packQty})
                  </span>
                  <span aria-hidden="true" className="text-[#475569]">
                    →
                  </span>
                  <span>
                    New: {ex.newItem.rawSku || '—'} ·{' '}
                    {formatCurrencyValue(ex.newItem.unitCost, ex.newItem.currency)}/unit (pack{' '}
                    {ex.newItem.packQty})
                  </span>
                </div>
              )}
            </div>

            {isFuzzy && ex.oldItem && ex.newItem && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onConfirmFuzzyMatch(ex.oldItem!.rowId, ex.newItem!.rowId)}
                  className="rb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Confirm Match
                </button>
                <button
                  type="button"
                  onClick={() => onDismissFuzzyMatch(ex.oldItem!.rowId, ex.newItem!.rowId)}
                  className="rb-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Dismiss
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
