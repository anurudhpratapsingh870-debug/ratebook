import { useEffect, useMemo, useState } from 'react';
import {
  AlignJustify,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Loader2,
  Mail,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { formatCurrencyValue } from '../lib/diffEngine';
import type { DiffResult, DiffRow, FilterTab, SortDir, SortKey } from '../lib/types';
import { ExceptionsView } from './ExceptionsView';

interface DiffWorkspaceProps {
  diff: DiffResult;
  activeTab: FilterTab;
  selectedRowId: string | null;
  onChangeTab: (tab: FilterTab) => void;
  onSelectRow: (row: DiffRow) => void;
  onOpenMappingDrawer: () => void;
  onDownloadCsv: (mode: 'full' | 'hikes_only', selectedIds?: string[]) => void;
  onOpenPushbackEmail: (selectedIds?: string[]) => void;
  onConfirmFuzzyMatch: (oldRowId: string, newRowId: string) => void;
  onDismissFuzzyMatch: (oldRowId: string, newRowId: string) => void;
  onOpenSaveSnapshot: () => void;
  onOpenAuditBrief?: () => void;
  onCopySku?: (sku: string) => void;
  activeVendorName?: string | null;
  onHandoffToInvoices?: () => void;
  onHandoffToMargins?: () => void;
  onHandoffToRfq?: () => void;
  onVisibleRowIdsChange?: (ids: string[]) => void;
  googleWorkspaceConnected?: boolean;
  onExportGoogleSheet?: () => Promise<{ spreadsheetUrl: string; rowCount?: number } | null>;
}

export function DiffWorkspace({
  diff,
  activeTab,
  selectedRowId,
  onChangeTab,
  onSelectRow,
  onOpenMappingDrawer,
  onDownloadCsv,
  onOpenPushbackEmail,
  onConfirmFuzzyMatch,
  onDismissFuzzyMatch,
  onOpenSaveSnapshot,
  onOpenAuditBrief,
  onCopySku,
  activeVendorName,
  onHandoffToInvoices,
  onHandoffToMargins,
  onHandoffToRfq,
  onVisibleRowIdsChange,
  googleWorkspaceConnected = false,
  onExportGoogleSheet,
}: DiffWorkspaceProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [minThresholdPct, setMinThresholdPct] = useState<number>(0);
  const [sortKey, setSortKey] = useState<SortKey>('unit_delta_pct');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [copiedSkuId, setCopiedSkuId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);
  const [sheetConfirmOpen, setSheetConfirmOpen] = useState(false);
  const [sheetExporting, setSheetExporting] = useState(false);
  const [sheetExportError, setSheetExportError] = useState<string | null>(null);
  const [exportedSheetUrl, setExportedSheetUrl] = useState<string | null>(null);

  const PAGE_SIZE = 100;

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'sku' || key === 'name' ? 'asc' : 'desc');
    }
  };

  const tabs: Array<{ id: FilterTab; label: string; count: number }> = [
    {
      id: 'all_changes',
      label: 'All Changes',
      count: diff.rows.filter((r) => r.status !== 'unchanged').length,
    },
    {
      id: 'hikes',
      label: 'Hikes & Shrink',
      count: diff.summary.hikeCount + diff.summary.shrinkflationCount,
    },
    {
      id: 'drops',
      label: 'Drops',
      count: diff.summary.dropCount,
    },
    {
      id: 'pack_changes',
      label: 'Pack',
      count: diff.rows.filter((r) => r.packChanged).length,
    },
    {
      id: 'added_removed',
      label: 'Added / Removed',
      count: diff.summary.addedCount + diff.summary.removedCount,
    },
    {
      id: 'exceptions',
      label: 'Exceptions',
      count: diff.exceptions.length,
    },
    {
      id: 'all',
      label: 'All SKUs',
      count: diff.rows.length,
    },
  ];

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const matched = diff.rows.filter((row) => {
      if (activeTab === 'all_changes' && row.status === 'unchanged') return false;
      if (activeTab === 'hikes' && row.status !== 'hike' && row.status !== 'shrinkflation')
        return false;
      if (activeTab === 'drops' && row.status !== 'drop') return false;
      if (activeTab === 'pack_changes' && !row.packChanged) return false;
      if (activeTab === 'added_removed' && row.status !== 'added' && row.status !== 'removed')
        return false;

      if (minThresholdPct > 0 && row.unitCostDeltaPct !== null) {
        if (Math.abs(row.unitCostDeltaPct) < minThresholdPct) return false;
      }

      if (q) {
        const hay = `${row.sku} ${row.oldSku ?? ''} ${row.newSku ?? ''} ${row.name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...matched].sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      if (sortKey === 'sku') return a.sku.localeCompare(b.sku) * mul;
      if (sortKey === 'name') return a.name.localeCompare(b.name) * mul;
      if (sortKey === 'new_unit_cost') {
        const va = a.newItem?.unitCost ?? a.oldItem?.unitCost ?? -1;
        const vb = b.newItem?.unitCost ?? b.oldItem?.unitCost ?? -1;
        return (va - vb) * mul;
      }
      if (sortKey === 'price_delta_pct') {
        const va = a.priceDeltaPct ?? (sortDir === 'desc' ? -99999 : 99999);
        const vb = b.priceDeltaPct ?? (sortDir === 'desc' ? -99999 : 99999);
        return (va - vb) * mul;
      }
      const va = a.unitCostDeltaPct ?? (sortDir === 'desc' ? -99999 : 99999);
      const vb = b.unitCostDeltaPct ?? (sortDir === 'desc' ? -99999 : 99999);
      return (va - vb) * mul;
    });

    return sorted;
  }, [diff.rows, activeTab, searchQuery, minThresholdPct, sortKey, sortDir]);

  // Clear selections when catalog changes
  useEffect(() => {
    setCheckedIds({});
    setFocusedIndex(-1);
    setCurrentPage(1);
    setShowAllRows(false);
  }, [diff]);

  useEffect(() => {
    setCurrentPage(1);
    setFocusedIndex(-1);
  }, [activeTab, searchQuery, minThresholdPct]);

  useEffect(() => {
    onVisibleRowIdsChange?.(filteredRows.map((r) => r.id));
  }, [filteredRows, onVisibleRowIdsChange]);

  const shouldPaginate = !showAllRows && filteredRows.length > 150;
  const totalPages = shouldPaginate ? Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE)) : 1;
  const safePage = Math.min(currentPage, totalPages);
  const displayedRows = useMemo(() => {
    if (!shouldPaginate) return filteredRows;
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, shouldPaginate, safePage]);

  const selectedBulkIds = useMemo(
    () => filteredRows.filter((r) => checkedIds[r.id]).map((r) => r.id),
    [filteredRows, checkedIds]
  );

  const allVisibleChecked =
    displayedRows.length > 0 && displayedRows.every((r) => Boolean(checkedIds[r.id]));

  const toggleAllVisible = () => {
    if (allVisibleChecked) {
      setCheckedIds({});
    } else {
      const next: Record<string, boolean> = { ...checkedIds };
      for (const r of displayedRows) next[r.id] = true;
      setCheckedIds(next);
    }
  };

  const toggleRowCheck = (rowId: string) => {
    setCheckedIds((prev) => {
      const next = { ...prev };
      if (next[rowId]) delete next[rowId];
      else next[rowId] = true;
      return next;
    });
  };

  // Power-user keyboard navigation: j / k to move focus, Enter to open inspector, Esc to clear bulk selection
  useEffect(() => {
    if (activeTab === 'exceptions' || displayedRows.length === 0) return;

    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextEntry =
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          (target.tagName === 'INPUT' &&
            !['checkbox', 'radio', 'button', 'range'].includes(
              (target as HTMLInputElement).type
            )));
      if (isTextEntry) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || selectedRowId !== null) return;

      if (e.key === 'j') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.min(displayedRows.length - 1, prev + 1));
      } else if (e.key === 'k') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.max(0, prev <= 0 ? 0 : prev - 1));
      } else if (e.key === 'Enter' && focusedIndex >= 0 && focusedIndex < displayedRows.length) {
        e.preventDefault();
        onSelectRow(displayedRows[focusedIndex]);
      } else if (e.key === 'Escape' && selectedBulkIds.length > 0) {
        setCheckedIds({});
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeTab, displayedRows, focusedIndex, onSelectRow, selectedRowId, selectedBulkIds.length]);

  const handleCopySku = async (row: DiffRow) => {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(row.sku);
      setCopiedSkuId(row.id);
      onCopySku?.(row.sku);
      window.setTimeout(() => {
        setCopiedSkuId((cur) => (cur === row.id ? null : cur));
      }, 1500);
    } catch {
      // Ignore clipboard failures under restricted iframe permissions
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3 h-3 text-[#94A3B8]" />;
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-[#111318]" />
    ) : (
      <ArrowUp className="w-3 h-3 text-[#111318]" />
    );
  };

  const renderDeltaCell = (row: DiffRow) => {
    const pct = row.unitCostDeltaPct;

    switch (row.status) {
      case 'shrinkflation':
        return (
          <span className="font-mono tabular-nums text-xs font-semibold text-[#BE123C]">
            ▲ +{pct?.toFixed(1)}% Shrinkflation
          </span>
        );
      case 'hike':
        return (
          <span className="font-mono tabular-nums text-xs font-semibold text-[#BE123C]">
            ▲ +{pct?.toFixed(1)}% {row.extremeAnomaly ? 'Anomaly' : 'Hike'}
          </span>
        );
      case 'drop':
        return (
          <span className="font-mono tabular-nums text-xs font-semibold text-[#15803D]">
            ▼ {pct?.toFixed(1)}% Drop
          </span>
        );
      case 'pack_only':
        return (
          <span className="font-mono tabular-nums text-xs font-medium text-[#B45309]">
            Pack Changed
          </span>
        );
      case 'added':
        return <span className="text-xs font-medium text-[#15803D]">+ Added SKU</span>;
      case 'removed':
        return <span className="text-xs font-medium text-[#475569]">− Discontinued</span>;
      default:
        return <span className="text-xs text-[#64748B]">Unchanged</span>;
    }
  };

  const cellPad = density === 'compact' ? 'py-2' : 'py-3';

  return (
    <section className="rb-surface rounded-xl overflow-hidden relative">
      {/* Row 1: Primary Actions, Downstream Handoffs & Exports */}
      <div className="px-4 sm:px-5 py-2.5 border-b border-[#E2E6EE] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenMappingDrawer}
            className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#475569]" />
            Adjust Columns
          </button>

          <button
            type="button"
            onClick={() => onOpenPushbackEmail()}
            className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5 text-[#475569]" />
            Supplier Pushback Email
          </button>

          <button
            type="button"
            onClick={onOpenSaveSnapshot}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111318] bg-[#F1F4F8] hover:bg-[#E2E6EE] border border-[#CBD2DE] rounded-lg transition-colors whitespace-nowrap cursor-pointer active:scale-[0.985]"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#475569]" />
            {activeVendorName ? `Save to ${activeVendorName}` : 'Save to Vendor'}
          </button>

          {(onHandoffToInvoices || onHandoffToMargins || onHandoffToRfq) && (
            <div className="hidden xl:inline-flex items-center gap-2.5 pl-2.5 ml-1 border-l border-[#E2E6EE] text-xs">
              <span className="text-[#64748B]">Send to:</span>
              {onHandoffToInvoices && (
                <button
                  type="button"
                  onClick={onHandoffToInvoices}
                  className="font-medium text-[#111318] hover:text-[#0D6E66] whitespace-nowrap cursor-pointer"
                >
                  Audit Invoice
                </button>
              )}
              {onHandoffToMargins && (
                <button
                  type="button"
                  onClick={onHandoffToMargins}
                  className="font-medium text-[#111318] hover:text-[#0D6E66] whitespace-nowrap cursor-pointer"
                >
                  Check Margins
                </button>
              )}
              {onHandoffToRfq && (
                <button
                  type="button"
                  onClick={onHandoffToRfq}
                  className="font-medium text-[#111318] hover:text-[#0D6E66] whitespace-nowrap cursor-pointer"
                >
                  RFQ Benchmark
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}
            title="Toggle table row density"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#475569] bg-[#F8F9FB] hover:text-[#111318] border border-[#E2E6EE] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <AlignJustify className="w-3.5 h-3.5" />
            {density === 'compact' ? 'Compact' : 'Comfortable'}
          </button>

          {onOpenAuditBrief && (
            <button
              type="button"
              onClick={onOpenAuditBrief}
              className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#0D6E66]" />
              Audit Brief
            </button>
          )}

          {onExportGoogleSheet && (
            <button
              type="button"
              onClick={() => {
                setSheetExportError(null);
                setExportedSheetUrl(null);
                setSheetConfirmOpen(true);
              }}
              className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#0D6E66]" />
              Google Sheets
            </button>
          )}

          <button
            type="button"
            onClick={() => onDownloadCsv('hikes_only')}
            className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#475569]" />
            Hikes CSV
          </button>

          <button
            type="button"
            onClick={() => onDownloadCsv('full')}
            className="rb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Full CSV
          </button>
        </div>
      </div>

      {/* Row 2: Segmented Filter Tabs + Search + Threshold */}
      <div className="px-4 sm:px-5 py-2.5 border-b border-[#E2E6EE] bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Diff categories"
          className="flex items-center gap-0.5 p-1 bg-[#F1F4F8] rounded-lg overflow-x-auto max-w-full lg:shrink-0"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onChangeTab(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-[#111318] shadow-xs ring-1 ring-[#E2E6EE]'
                    : 'text-[#475569] hover:text-[#111318]'
                }`}
              >
                {tab.label}{' '}
                <span className="font-mono tabular-nums text-[#64748B] ml-0.5">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 shrink-0">
          {(onHandoffToInvoices || onHandoffToMargins || onHandoffToRfq) && (
            <div className="flex xl:hidden flex-wrap items-center gap-2 text-xs text-[#475569]">
              <span className="text-[#64748B]">Next:</span>
              {onHandoffToInvoices && (
                <button
                  type="button"
                  onClick={onHandoffToInvoices}
                  className="inline-flex items-center gap-1 font-medium text-[#111318] hover:text-[#0D6E66] whitespace-nowrap cursor-pointer"
                >
                  Audit Invoice <ArrowRight className="w-3 h-3" />
                </button>
              )}
              {onHandoffToMargins && (
                <button
                  type="button"
                  onClick={onHandoffToMargins}
                  className="inline-flex items-center gap-1 font-medium text-[#111318] hover:text-[#0D6E66] whitespace-nowrap cursor-pointer"
                >
                  Check Margins <ArrowRight className="w-3 h-3" />
                </button>
              )}
              {onHandoffToRfq && (
                <button
                  type="button"
                  onClick={onHandoffToRfq}
                  className="inline-flex items-center gap-1 font-medium text-[#111318] hover:text-[#0D6E66] whitespace-nowrap cursor-pointer"
                >
                  RFQ Benchmark <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {activeTab !== 'exceptions' && (
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
              <div className="relative flex-1 sm:w-48">
                <Search className="w-3.5 h-3.5 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search SKU or product..."
                  aria-label="Search SKU or product"
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F8F9FB] border border-[#E2E6EE] rounded-lg text-[#111318] placeholder:text-[#64748B] focus:bg-white focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                />
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <label htmlFor="min-pct-filter" className="text-xs text-[#475569] whitespace-nowrap">
                  Min Δ:
                </label>
                <select
                  id="min-pct-filter"
                  value={minThresholdPct}
                  onChange={(e) => setMinThresholdPct(Number(e.target.value))}
                  className="px-2.5 py-1.5 text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg text-[#111318]"
                >
                  <option value={0}>Any %</option>
                  <option value={3}>≥ 3%</option>
                  <option value={5}>≥ 5%</option>
                  <option value={10}>≥ 10%</option>
                  <option value={20}>≥ 20%</option>
                </select>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Content: Exceptions View or Financial Ledger Grid */}
      {activeTab === 'exceptions' ? (
        <div key="exceptions" className="rb-table-enter">
          <ExceptionsView
            exceptions={diff.exceptions}
            onConfirmFuzzyMatch={onConfirmFuzzyMatch}
            onDismissFuzzyMatch={onDismissFuzzyMatch}
          />
        </div>
      ) : filteredRows.length === 0 ? (
        <div key={`empty-${activeTab}`} className="py-12 px-6 text-center rb-table-enter">
          <p className="text-sm font-medium text-[#111318]">No SKUs match the current filter</p>
          <p className="text-xs text-[#475569] mt-1">
            Try clearing your search query or switching to the All SKUs tab.
          </p>
          {(searchQuery || minThresholdPct > 0) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setMinThresholdPct(0);
              }}
              className="rb-btn-secondary mt-3 px-4 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div key={`rows-${activeTab}`} className="rb-table-enter">
          <div className="sm:hidden px-4 py-1.5 text-[11px] text-[#475569] bg-[#F8F9FB] border-b border-[#E2E6EE] flex items-center justify-between">
            <span>Tap any row for unit-cost math</span>
            <span>Scroll table →</span>
          </div>
          <div className="overflow-x-auto max-h-[640px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[#F8F9FB] border-b border-[#E2E6EE]">
                <tr className="text-xs font-medium text-[#475569]">
                  <th className="py-2.5 pl-4 pr-1 w-9">
                    <input
                      type="checkbox"
                      checked={allVisibleChecked}
                      onChange={toggleAllVisible}
                      aria-label="Select all visible SKUs"
                      className="w-3.5 h-3.5 rounded border-[#CBD2DE] accent-[#0D6E66] cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 pl-2 pr-2.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('sku')}
                      className="inline-flex items-center gap-1 hover:text-[#111318] cursor-pointer"
                    >
                      SKU {renderSortIcon('sku')}
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5 min-w-[160px] xl:min-w-[200px]">
                    <button
                      type="button"
                      onClick={() => handleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-[#111318] cursor-pointer"
                    >
                      Product {renderSortIcon('name')}
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Old → New Price</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Pack Size</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('new_unit_cost')}
                      className="inline-flex items-center gap-1 hover:text-[#111318] cursor-pointer ml-auto"
                    >
                      Unit Cost {diff.summary.fxNormalizedToCurrency ? `(${diff.summary.fxNormalizedToCurrency})` : ''} {renderSortIcon('new_unit_cost')}
                    </button>
                  </th>
                  <th className="py-2.5 pl-2.5 pr-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('unit_delta_pct')}
                      className="inline-flex items-center gap-1 hover:text-[#111318] cursor-pointer ml-auto"
                    >
                      Unit Delta {renderSortIcon('unit_delta_pct')}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EE] text-sm">
                {displayedRows.map((row, idx) => {
                  const isSelected = row.id === selectedRowId;
                  const isChecked = Boolean(checkedIds[row.id]);
                  const isKeyFocused = idx === focusedIndex;
                  const rowBg = isSelected
                    ? 'bg-[#F0FAF8]'
                    : isChecked
                      ? 'bg-[#F0FAF8]/70'
                      : isKeyFocused
                        ? 'bg-[#F1F4F8] ring-1 ring-inset ring-[#0D6E66]/40'
                        : row.status === 'shrinkflation' || row.extremeAnomaly
                          ? 'bg-[#FFF1F2]/50 hover:bg-[#FFF1F2]'
                          : row.status === 'drop'
                            ? 'hover:bg-[#F0FDF4]'
                            : 'hover:bg-[#F8F9FB]';

                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setFocusedIndex(idx);
                        onSelectRow(row);
                      }}
                      className={`${rowBg} transition-colors cursor-pointer group`}
                    >
                      <td
                        className={`${cellPad} pl-4 pr-1 align-middle`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleRowCheck(row.id)}
                          aria-label={`Select ${row.sku}`}
                          className="w-3.5 h-3.5 rounded border-[#CBD2DE] accent-[#0D6E66] cursor-pointer"
                        />
                      </td>

                      <td className={`${cellPad} pl-2 pr-2.5 align-middle whitespace-nowrap`}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFocusedIndex(idx);
                              onSelectRow(row);
                            }}
                            className="text-left rounded cursor-pointer"
                          >
                            <div className="font-mono tabular-nums text-xs font-medium text-[#111318] group-hover:text-[#0D6E66] transition-colors flex items-center gap-1.5">
                              <span>{row.sku}</span>
                              {row.duplicateInSource && (
                                <span className="font-sans text-[11px] font-medium text-[#B45309]">
                                  · Duplicate in file
                                </span>
                              )}
                            </div>
                            {row.matchMethod === 'normalized_sku' && row.oldSku && (
                              <div className="text-[11px] text-[#475569]">
                                matched {row.oldSku}
                              </div>
                            )}
                            {row.matchMethod === 'fuzzy_confirmed' && row.oldSku && (
                              <div className="text-[11px] text-[#15803D]">
                                linked from {row.oldSku}
                              </div>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopySku(row);
                            }}
                            aria-label={`Copy SKU ${row.sku}`}
                            title={`Copy ${row.sku}`}
                            className={`p-1 rounded text-[#475569] hover:text-[#111318] hover:bg-[#E2E6EE]/70 transition-opacity cursor-pointer ${
                              copiedSkuId === row.id
                                ? 'opacity-100 text-[#15803D]'
                                : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                            }`}
                          >
                            {copiedSkuId === row.id ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className={`${cellPad} px-2.5 align-middle`}>
                        <div
                          className="text-sm text-[#111318] font-medium leading-snug max-w-[190px] xl:max-w-[240px] truncate"
                          title={row.name}
                        >
                          {row.name}
                        </div>
                        {row.extremeAnomaly && (
                          <div className="text-[11px] font-medium text-[#BE123C] mt-0.5">
                            Extreme jump (≥50%) — verify possible vendor typo
                          </div>
                        )}
                      </td>

                      <td
                        className={`${cellPad} px-2.5 align-middle text-right font-mono tabular-nums text-xs whitespace-nowrap`}
                      >
                        {row.oldItem && row.newItem ? (
                          <span className="text-[#475569]">
                            <span>{formatCurrencyValue(row.oldItem.price, row.oldItem.currency)}</span>{' '}
                            →{' '}
                            <span className="font-medium text-[#111318]">
                              {formatCurrencyValue(row.newItem.price, row.newItem.currency)}
                            </span>
                          </span>
                        ) : row.newItem ? (
                          <span className="text-[#15803D] font-medium">
                            {formatCurrencyValue(row.newItem.price, row.newItem.currency)}
                          </span>
                        ) : row.oldItem ? (
                          <span className="text-[#475569] line-through">
                            {formatCurrencyValue(row.oldItem.price, row.oldItem.currency)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>

                      <td
                        className={`${cellPad} px-2.5 align-middle text-right font-mono tabular-nums text-xs`}
                      >
                        <div className="whitespace-nowrap">
                          {row.oldItem && row.newItem ? (
                            row.packChanged ? (
                              <span className="font-semibold text-[#B45309]">
                                {row.oldItem.packQty} → {row.newItem.packQty}
                              </span>
                            ) : (
                              <span className="text-[#475569]">{row.newItem.packQty}</span>
                            )
                          ) : (
                            <span className="text-[#475569]">
                              {row.newItem?.packQty ?? row.oldItem?.packQty ?? '—'}
                            </span>
                          )}
                        </div>
                        {row.netContentShrinkNote && (
                          <div className="text-[10px] leading-tight font-medium text-[#BE123C] mt-0.5 max-w-[128px] ml-auto">
                            {row.netContentShrinkNote}
                          </div>
                        )}
                      </td>

                      <td
                        className={`${cellPad} px-2.5 align-middle text-right font-mono tabular-nums text-xs whitespace-nowrap`}
                      >
                        {row.oldItem && row.newItem ? (
                          <div>
                            <span>
                              <span className="text-[#475569]">
                                {formatCurrencyValue(row.oldItem.unitCost, row.oldItem.currency)}
                              </span>{' '}
                              →{' '}
                              <span className="font-semibold text-[#111318]">
                                {formatCurrencyValue(row.newItem.unitCost, row.newItem.currency)}
                              </span>
                            </span>
                            {row.oldNormalizedRateLabel && row.newNormalizedRateLabel && (
                              <div className="text-[10px] leading-tight font-medium text-[#BE123C] mt-0.5">
                                {row.oldNormalizedRateLabel} → {row.newNormalizedRateLabel}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[#475569]">
                            {formatCurrencyValue(
                              row.newItem?.unitCost ?? row.oldItem?.unitCost ?? null,
                              row.currency
                            )}
                          </span>
                        )}
                      </td>

                      <td
                        className={`${cellPad} pl-2.5 pr-4 align-middle text-right whitespace-nowrap`}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {renderDeltaCell(row)}
                          <ChevronRight className="w-3.5 h-3.5 text-[#CBD2DE] group-hover:text-[#111318] transition-colors shrink-0" />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Contextual Floating Bulk Action Bar */}
      {selectedBulkIds.length > 0 && activeTab !== 'exceptions' && (
        <div
          role="region"
          aria-label="Bulk SKU actions"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 lg:left-[272px] lg:translate-x-0 z-40 w-fit max-w-[92vw] px-4 sm:px-5 py-2.5 bg-[#111318] text-white border border-white/[0.14] rounded-xl shadow-[0_20px_48px_-12px_rgba(17,19,24,0.55)] flex flex-wrap items-center gap-4 rb-toast-in"
        >
          <div className="flex items-center gap-2.5 text-xs">
            <span className="font-mono tabular-nums font-semibold text-[#2DD4BF]">
              {selectedBulkIds.length} {selectedBulkIds.length === 1 ? 'SKU' : 'SKUs'} selected
            </span>
            <span className="text-[#94A3B8]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#CBD2DE] hidden sm:inline">
              Batch export or draft supplier rollback
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenPushbackEmail(selectedBulkIds)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/[0.1] hover:bg-white/[0.18] text-white border border-white/[0.14] rounded-lg transition-colors cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              Draft Pushback Email
            </button>
            <button
              type="button"
              onClick={() => onDownloadCsv('full', selectedBulkIds)}
              className="rb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Selected CSV
            </button>
            <button
              type="button"
              onClick={() => setCheckedIds({})}
              aria-label="Clear SKU selection"
              className="p-1.5 text-[#94A3B8] hover:text-white rounded-md hover:bg-white/[0.08] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="px-5 py-2.5 border-t border-[#E2E6EE] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
        <span>
          Click any SKU row to inspect math · Press{' '}
          <kbd className="font-mono text-[10px] px-1 py-0.5 bg-white border border-[#CBD2DE] rounded text-[#111318]">
            J
          </kbd>
          /
          <kbd className="font-mono text-[10px] px-1 py-0.5 bg-white border border-[#CBD2DE] rounded text-[#111318]">
            K
          </kbd>{' '}
          +{' '}
          <kbd className="font-mono text-[10px] px-1 py-0.5 bg-white border border-[#CBD2DE] rounded text-[#111318]">
            Enter
          </kbd>{' '}
          to step through rows.
        </span>

        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
          {activeTab !== 'exceptions' && filteredRows.length > 150 && (
            <div className="inline-flex items-center gap-1.5 mr-2">
              {shouldPaginate ? (
                <>
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="px-2 py-1 text-[11px] font-sans font-medium bg-white border border-[#CBD2DE] rounded hover:border-[#111318] disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="text-[11px]">
                    Page {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="px-2 py-1 text-[11px] font-sans font-medium bg-white border border-[#CBD2DE] rounded hover:border-[#111318] disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllRows(true)}
                    className="px-2 py-1 text-[11px] font-sans font-medium text-[#0D6E66] hover:underline cursor-pointer"
                  >
                    Show all
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAllRows(false)}
                  className="px-2 py-1 text-[11px] font-sans font-medium text-[#0D6E66] hover:underline cursor-pointer"
                >
                  Paginate ({PAGE_SIZE}/pg)
                </button>
              )}
            </div>
          )}
          <span>
            Showing{' '}
            {activeTab === 'exceptions'
              ? diff.exceptions.length
              : shouldPaginate
                ? `${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(safePage * PAGE_SIZE, filteredRows.length)} of ${filteredRows.length}`
                : filteredRows.length}{' '}
            items
          </span>
        </div>
      </div>

      {/* Explicit Confirmation Dialog before creating a Google Sheet */}
      {sheetConfirmOpen && onExportGoogleSheet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111318]/45 backdrop-blur-[2px]"
          onClick={() => !sheetExporting && setSheetConfirmOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-sheets-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-xl border border-[#E2E6EE] shadow-2xl overflow-hidden rb-fade-in"
          >
            <div className="px-5 py-4 border-b border-[#E2E6EE] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#0D6E66]" />
                <h3
                  id="export-sheets-title"
                  className="font-display text-sm font-bold text-[#111318]"
                >
                  Export Diff to Google Sheets
                </h3>
              </div>
              <button
                type="button"
                disabled={sheetExporting}
                onClick={() => setSheetConfirmOpen(false)}
                aria-label="Close export modal"
                className="p-1 text-[#475569] hover:text-[#111318] rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-3 text-xs text-[#475569]">
              {exportedSheetUrl ? (
                <div className="p-3.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] space-y-2">
                  <div className="font-semibold text-[#15803D]">
                    Spreadsheet created in your Google Drive
                  </div>
                  <p className="text-[#111318]">
                    Exported {diff.rows.length} audited SKUs with pack sizes, unit-cost deltas, and
                    shrinkflation flags.
                  </p>
                  <a
                    href={exportedSheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-medium text-[#0D6E66] hover:underline"
                  >
                    Open Google Sheet
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              ) : (
                <>
                  <p className="text-[#111318] leading-relaxed">
                    Create a new spreadsheet in your Google Drive containing all{' '}
                    <span className="font-mono font-semibold">{diff.rows.length}</span> audited SKUs
                    {activeVendorName ? ` for ${activeVendorName}` : ''}?
                  </p>
                  <div className="p-3 rounded-lg bg-[#F8F9FB] border border-[#E2E6EE] space-y-1 font-mono text-[11px] text-[#111318]">
                    <div>Hikes &amp; shrinkflation: {diff.summary.hikeCount + diff.summary.shrinkflationCount}</div>
                    <div>Price drops: {diff.summary.dropCount}</div>
                    <div>Columns: SKU, Product, Old/New Price, Pack, Unit Cost, Unit Delta %</div>
                  </div>
                  {!googleWorkspaceConnected && (
                    <p className="text-[11px] text-[#475569]">
                      Google Workspace isn&apos;t connected yet — confirming will prompt Google sign-in
                      to grant Sheets creation access.
                    </p>
                  )}
                </>
              )}

              {sheetExportError && (
                <div
                  role="alert"
                  className="px-3 py-2 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-[#BE123C]"
                >
                  {sheetExportError}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#E2E6EE] bg-[#F8F9FB] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={sheetExporting}
                onClick={() => setSheetConfirmOpen(false)}
                className="rb-btn-secondary px-3.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
              >
                {exportedSheetUrl ? 'Done' : 'Cancel'}
              </button>
              {!exportedSheetUrl && (
                <button
                  type="button"
                  disabled={sheetExporting}
                  onClick={async () => {
                    setSheetExporting(true);
                    setSheetExportError(null);
                    try {
                      const res = await onExportGoogleSheet();
                      if (res?.spreadsheetUrl) {
                        setExportedSheetUrl(res.spreadsheetUrl);
                      }
                    } catch (err: unknown) {
                      setSheetExportError(
                        err instanceof Error ? err.message : 'Google Sheets export failed.'
                      );
                    } finally {
                      setSheetExporting(false);
                    }
                  }}
                  className="rb-btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {sheetExporting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                  )}
                  {sheetExporting ? 'Creating Sheet...' : 'Confirm & Create Sheet'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
