import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react';
import { escapeCsvCell, formatCurrencyValue, normalizeSku, parseLocalizedPrice } from '../lib/diffEngine';
import {
  evaluateStoreMargins,
  generateErpExportCsv,
  type ErpExportFormat,
  type SkuCrosswalkEntry,
  type StoreProductRecord,
  type SupplierUnitCostLookup,
} from '../lib/marginAndErp';
import { DOWNLOADABLE_SAMPLE_FILES } from '../lib/sampleData';
import type { WorkspaceSettingsRecord } from '../lib/sampleSuiteData';

interface MarginErpWorkspaceProps {
  vendorName: string;
  currency: string;
  sourceType: 'live_diff' | 'vendor_history';
  autoProjected: boolean;
  hasLiveDiff: boolean;
  products: StoreProductRecord[];
  costByNormalizedSku: Record<string, SupplierUnitCostLookup>;
  availableSupplierSkus: { sku: string; name: string; newUnitCost: number }[];
  settings: WorkspaceSettingsRecord;
  onChangeProducts: (next: StoreProductRecord[]) => void;
  onSwitchSource: (next: 'live_diff' | 'vendor_history') => void;
  onSaveSettings: (next: WorkspaceSettingsRecord) => Promise<void>;
  skuCrosswalk?: SkuCrosswalkEntry[];
  onSaveSkuCrosswalk?: (next: SkuCrosswalkEntry[]) => void;
  onOpenSettings?: () => void;
  onPushCostsToShopify?: (
    items: { sku: string; newUnitCost: number }[]
  ) => Promise<{ ok: boolean; updatedCount?: number; message: string }>;
}

const ERP_EXPORTS: { format: ErpExportFormat; label: string; subtitle: string }[] = [
  { format: 'shopify_cogs', label: 'Shopify COGS CSV', subtitle: 'Variant Cost & Suggested Price' },
  { format: 'quickbooks_bills', label: 'QuickBooks Bills', subtitle: 'QBO Supplier Bill Import' },
  { format: 'xero_bills', label: 'Xero Bills CSV', subtitle: 'Account 310 Inventory' },
  { format: 'cin7_costs', label: 'Cin7 Cost Update', subtitle: 'Purchase & Retail Sync' },
  { format: 'netsuite_items', label: 'NetSuite Items', subtitle: 'Preferred Vendor Costs' },
];

function triggerDownload(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function MarginErpWorkspace({
  vendorName,
  currency,
  sourceType,
  autoProjected,
  hasLiveDiff,
  products,
  costByNormalizedSku,
  availableSupplierSkus,
  settings,
  onChangeProducts,
  onSwitchSource,
  onSaveSettings,
  skuCrosswalk = [],
  onSaveSkuCrosswalk,
  onOpenSettings,
  onPushCostsToShopify,
}: MarginErpWorkspaceProps) {
  const shopifyFileRef = useRef<HTMLInputElement | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'table' | 'crosswalk' | 'erp'>('table');
  const [crosswalkStoreInput, setCrosswalkStoreInput] = useState('');
  const [crosswalkSupplierInput, setCrosswalkSupplierInput] = useState('');
  const [pushingShopify, setPushingShopify] = useState(false);
  const [shopifyPushFeedback, setShopifyPushFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const [targetFloorPct, setTargetFloorPct] = useState<number>(
    settings.targetMarginFloorPct || 48
  );
  useEffect(() => {
    setTargetFloorPct(settings.targetMarginFloorPct || 48);
  }, [settings.targetMarginFloorPct]);

  const [showAddForm, setShowAddForm] = useState(false);

  const [newSku, setNewSku] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newChannel, setNewChannel] = useState<StoreProductRecord['channel']>('Shopify');
  const [newRetailPrice, setNewRetailPrice] = useState('18.99');
  const [newMonthlyQty, setNewMonthlyQty] = useState('100');
  const [multiIngredients, setMultiIngredients] = useState<
    { supplierSku: string; unitsPerRetailItem: string }[]
  >([
    {
      supplierSku: availableSupplierSkus[0]?.sku ?? '',
      unitsPerRetailItem: '1',
    },
  ]);
  const [expandedProductIds, setExpandedProductIds] = useState<Record<string, boolean>>({});
  const [pendingStoreCsvMapping, setPendingStoreCsvMapping] = useState<{
    fileName: string;
    headers: string[];
    rows: string[][];
    skuCol: number;
    titleCol: number;
    priceCol: number;
    qtyCol: number;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unmatchedSkus, setUnmatchedSkus] = useState<string[]>([]);

  useEffect(() => {
    if (
      availableSupplierSkus.length > 0 &&
      multiIngredients.length === 1 &&
      !multiIngredients[0].supplierSku
    ) {
      setMultiIngredients([
        {
          supplierSku: availableSupplierSkus[0].sku,
          unitsPerRetailItem: '1',
        },
      ]);
    }
  }, [availableSupplierSkus, multiIngredients]);

  const summary = useMemo(
    () => evaluateStoreMargins(products, costByNormalizedSku, targetFloorPct),
    [products, costByNormalizedSku, targetFloorPct]
  );

  const primaryCurrency = currency || summary.products[0]?.currency || 'USD';

  const handleFloorChange = (val: number) => {
    const clamped = Math.max(5, Math.min(85, Math.round(val) || 48));
    setTargetFloorPct(clamped);
    void onSaveSettings({ ...settings, targetMarginFloorPct: clamped }).catch(() => {
      // Non-blocking save
    });
  };

  const handleUpdateProductField = (
    productId: string,
    patch: Partial<Pick<StoreProductRecord, 'retailPrice' | 'monthlyUnitsSold'>>
  ) => {
    onChangeProducts(products.map((p) => (p.id === productId ? { ...p, ...patch } : p)));
  };

  const handleRestoreAllBreached = () => {
    const suggestedById = new Map(
      summary.products.filter((p) => p.breachesFloor).map((p) => [p.id, p.suggestedRetailPrice])
    );
    if (suggestedById.size === 0) return;
    onChangeProducts(
      products.map((p) =>
        suggestedById.has(p.id) ? { ...p, retailPrice: suggestedById.get(p.id)! } : p
      )
    );
    setNotice(
      `Restored retail prices on ${suggestedById.size} breached ${suggestedById.size === 1 ? 'SKU' : 'SKUs'} to meet your ${targetFloorPct}% margin floor.`
    );
  };

  const handleMapStoreSkuToSupplier = (storeSku: string, supplierSku: string) => {
    const entry: SkuCrosswalkEntry = {
      storeSku: storeSku.trim().toUpperCase(),
      supplierSku: supplierSku.trim(),
      updatedAtIso: new Date().toISOString(),
    };
    const nextCrosswalk = [
      ...skuCrosswalk.filter((c) => c.storeSku.toUpperCase() !== entry.storeSku),
      entry,
    ];
    onSaveSkuCrosswalk?.(nextCrosswalk);

    onChangeProducts(
      products.map((p) => {
        if (p.storeSku.toUpperCase() === entry.storeSku) {
          return {
            ...p,
            components: [
              {
                supplierSku: entry.supplierSku,
                unitsPerRetailItem: p.components[0]?.unitsPerRetailItem || 1,
              },
            ],
          };
        }
        return p;
      })
    );
    setNotice(`Mapped store SKU "${entry.storeSku}" to supplier SKU "${entry.supplierSku}".`);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleAddProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const retail = parseFloat(newRetailPrice);
    const qty = parseInt(newMonthlyQty, 10);
    if (!newSku.trim() || !newTitle.trim() || !Number.isFinite(retail) || retail <= 0) return;

    const components = multiIngredients
      .filter((m) => m.supplierSku.trim())
      .map((m) => ({
        supplierSku: m.supplierSku.trim(),
        unitsPerRetailItem: Math.max(0.01, parseFloat(m.unitsPerRetailItem) || 1),
      }));

    if (components.length === 0 && availableSupplierSkus.length > 0) {
      components.push({ supplierSku: availableSupplierSkus[0].sku, unitsPerRetailItem: 1 });
    }

    const record: StoreProductRecord = {
      id: `store_custom_${Date.now()}`,
      storeSku: newSku.trim().toUpperCase(),
      title: newTitle.trim(),
      channel: newChannel,
      retailPrice: retail,
      monthlyUnitsSold: Number.isFinite(qty) && qty > 0 ? qty : 50,
      currency: primaryCurrency,
      components,
    };

    onChangeProducts([record, ...products]);
    setNewSku('');
    setNewTitle('');
    setMultiIngredients([
      { supplierSku: availableSupplierSkus[0]?.sku ?? '', unitsPerRetailItem: '1' },
    ]);
    setShowAddForm(false);
    setNotice(
      `Added "${record.storeSku}" with ${components.length} BOM component${components.length === 1 ? '' : 's'}.`
    );
  };

  const handleImportShopifyCsv = async (file: File) => {
    setNotice(null);
    setUnmatchedSkus([]);
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false });
      if (rows.length < 2) {
        setNotice('Uploaded spreadsheet has no data rows to import.');
        return;
      }

      const rawHeaders = rows[0].map((c, idx) => String(c ?? '').trim() || `Col ${idx + 1}`);
      const header = rawHeaders.map((c) => c.toLowerCase());
      const skuCol = header.findIndex((h) => /variant sku|sku|code|barcode/.test(h));
      const titleCol = header.findIndex((h) => /title|name|product|item/.test(h));
      const priceCol = header.findIndex((h) => /variant price|retail|price|msrp/.test(h));
      const supCol = header.findIndex((h) => /supplier sku|vendor sku|cost sku/.test(h));
      const qtyCol = header.findIndex((h) => /sales|volume|monthly|units/.test(h));

      if (skuCol === -1 || priceCol === -1) {
        setPendingStoreCsvMapping({
          fileName: file.name,
          headers: rawHeaders,
          rows,
          skuCol: skuCol >= 0 ? skuCol : 0,
          titleCol: titleCol >= 0 ? titleCol : 1,
          priceCol: priceCol >= 0 ? priceCol : 2,
          qtyCol: qtyCol >= 0 ? qtyCol : -1,
        });
        return;
      }

      commitImportedStoreCsvRows(rows, skuCol, titleCol, priceCol, supCol, qtyCol);
    } catch {
      setNotice('Could not parse that store catalog file.');
    }
  };

  const commitImportedStoreCsvRows = (
    rows: string[][],
    skuCol: number,
    titleCol: number,
    priceCol: number,
    supCol: number,
    qtyCol: number
  ) => {
    const imported: StoreProductRecord[] = [];
    const unmatched: string[] = [];
    const hasSupplierCosts = Object.keys(costByNormalizedSku).length > 0;
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      const sku = String(r[skuCol] ?? '').trim();
      const priceInfo = parseLocalizedPrice(String(r[priceCol] ?? ''));
      if (!sku || priceInfo.value === null || priceInfo.value <= 0) continue;

      const title = titleCol >= 0 && r[titleCol] ? String(r[titleCol]).trim() : sku;
      let linkedSku = supCol >= 0 && r[supCol] ? String(r[supCol]).trim() : sku;

      // Check crosswalk first
      const crosswalkMatch = skuCrosswalk.find(
        (c) => c.storeSku.toUpperCase() === sku.toUpperCase()
      );
      if (crosswalkMatch) {
        linkedSku = crosswalkMatch.supplierSku;
      }

      if (hasSupplierCosts && !costByNormalizedSku[normalizeSku(linkedSku)]) {
        unmatched.push(sku);
      }

      const monthlySales =
        qtyCol >= 0 && r[qtyCol] ? Math.max(1, parseInt(String(r[qtyCol]), 10) || 50) : 60;

      imported.push({
        id: `shp_imp_${Date.now()}_${i}`,
        storeSku: sku,
        title,
        channel: 'Shopify',
        retailPrice: priceInfo.value,
        monthlyUnitsSold: monthlySales,
        currency: priceInfo.currency || primaryCurrency,
        components: [{ supplierSku: linkedSku, unitsPerRetailItem: 1 }],
      });
    }

    if (imported.length > 0) {
      onChangeProducts(imported);
      setUnmatchedSkus(unmatched);
      setNotice(`Imported ${imported.length} retail store SKUs into Margin Guard.`);
    } else {
      setNotice('No valid store SKUs with positive retail prices were found in that file.');
    }
  };

  const handleApplyPendingStoreCsvMapping = () => {
    if (!pendingStoreCsvMapping) return;
    commitImportedStoreCsvRows(
      pendingStoreCsvMapping.rows,
      pendingStoreCsvMapping.skuCol,
      pendingStoreCsvMapping.titleCol,
      pendingStoreCsvMapping.priceCol,
      -1,
      pendingStoreCsvMapping.qtyCol
    );
    setPendingStoreCsvMapping(null);
  };


  return (
    <section className="py-7 space-y-6 rb-fade-in">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E2E6EE]">
        <div>
          <div className="text-xs font-semibold text-[#0D6E66]">
            Retail Margin Guard &amp; ERP Export Studio
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] mt-1">
            Protect Retail Margins
          </h1>
          <p className="text-sm text-[#475569] mt-1.5 max-w-2xl">
            Roll up supplier cost hikes from <strong>{vendorName}</strong> directly into your
            Shopify SKUs and multi-ingredient bundles, flag gross margin breaches, and export
            accounting-ready CSV updates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasLiveDiff && (
            <div
              role="group"
              aria-label="Margin cost source"
              className="inline-flex items-center p-1 bg-[#E2E6EE]/70 rounded-lg text-xs"
            >
              <button
                type="button"
                onClick={() => onSwitchSource('live_diff')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                  sourceType === 'live_diff'
                    ? 'bg-white text-[#111318] shadow-xs'
                    : 'text-[#475569] hover:text-[#111318]'
                }`}
              >
                Live Diff
              </button>
              <button
                type="button"
                onClick={() => onSwitchSource('vendor_history')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                  sourceType === 'vendor_history'
                    ? 'bg-white text-[#111318] shadow-xs'
                    : 'text-[#475569] hover:text-[#111318]'
                }`}
              >
                Saved Vendor
              </button>
            </div>
          )}

          <input
            ref={shopifyFileRef}
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportShopifyCsv(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => shopifyFileRef.current?.click()}
            className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-[#475569]" />
            Import Store CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveSubTab('table');
              setShowAddForm((v) => !v);
            }}
            className="rb-btn-ink inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showAddForm ? 'Close Form' : 'Link Store SKU'}
          </button>
        </div>
      </div>

      {/* Clean 3-Tab Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Margin Guard sections"
          className="flex flex-wrap sm:inline-flex max-w-full items-center gap-1 p-1 bg-[#E2E6EE]/70 rounded-lg text-xs"
        >
          {[
            { id: 'table' as const, label: `Margin Table (${summary.totalProducts})` },
            { id: 'crosswalk' as const, label: `SKU Crosswalk (${skuCrosswalk.length})` },
            { id: 'erp' as const, label: 'ERP & Accounting Sync' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeSubTab === tab.id}
              onClick={() => setActiveSubTab(tab.id)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeSubTab === tab.id
                  ? 'bg-white text-[#111318] shadow-xs'
                  : 'text-[#475569] hover:text-[#111318]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <a
          href={DOWNLOADABLE_SAMPLE_FILES.shopifyProductsCsv}
          download="Shopify_Products_Export_Sample.csv"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0D6E66]"
        >
          <Download className="w-3.5 h-3.5" />
          Sample Shopify CSV
        </a>
      </div>

      {autoProjected && (
        <div className="rb-surface px-4 py-2.5 rounded-xl text-xs text-[#111318]">
          <strong className="font-semibold text-[#0D6E66] mr-1.5">
            Projected from {vendorName} ({primaryCurrency}):
          </strong>
          Edit any retail price inline, click <strong>Apply</strong> on breached SKUs, or import your own store catalog CSV.
        </div>
      )}

      {notice && (
        <div className="px-4 py-2.5 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg text-xs text-[#15803D] font-medium">
          ✓ {notice}
        </div>
      )}

      {unmatchedSkus.length > 0 && (
        <div className="px-4 py-2.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs text-[#92400E] flex items-center justify-between gap-3">
          <div>
            <strong className="font-semibold">
              {unmatchedSkus.length} unmatched Shopify SKU{unmatchedSkus.length === 1 ? '' : 's'}:
            </strong>{' '}
            <span className="font-mono">
              {unmatchedSkus.slice(0, 8).join(', ')}
              {unmatchedSkus.length > 8 ? ` (+${unmatchedSkus.length - 8} more)` : ''}
            </span>{' '}
            — add a <span className="font-mono">Supplier SKU</span> column or use Link Store SKU.
          </div>
          <button
            type="button"
            onClick={() => setUnmatchedSkus([])}
            className="text-xs font-medium text-[#92400E] underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAddProduct}
          className="rb-surface rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <div>
            <label htmlFor="add-store-sku" className="block text-xs font-medium text-[#475569] mb-1">
              Store SKU
            </label>
            <input
              id="add-store-sku"
              type="text"
              required
              value={newSku}
              onChange={(e) => setNewSku(e.target.value)}
              placeholder="SHP-MATCHA-200"
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
            />
          </div>
          <div className="lg:col-span-2">
            <label
              htmlFor="add-store-title"
              className="block text-xs font-medium text-[#475569] mb-1"
            >
              Retail Product / Bundle Name
            </label>
            <input
              id="add-store-title"
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Ceremonial Matcha Gift Pack"
              className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
            />
          </div>
          <div>
            <label
              htmlFor="add-retail-price"
              className="block text-xs font-medium text-[#475569] mb-1"
            >
              Retail Price ({primaryCurrency})
            </label>
            <input
              id="add-retail-price"
              type="number"
              step="0.01"
              min="0.1"
              required
              value={newRetailPrice}
              onChange={(e) => setNewRetailPrice(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-2 flex items-center gap-4 text-xs text-[#475569]">
            <span>Channel:</span>
            {(['Shopify', 'WooCommerce', 'Menu / Bundle'] as const).map((ch) => (
              <label key={ch} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="add-channel"
                  checked={newChannel === ch}
                  onChange={() => setNewChannel(ch)}
                  className="accent-[#0D6E66]"
                />
                {ch}
              </label>
            ))}
          </div>

          <div className="lg:col-span-6 space-y-2 pt-2 border-t border-[#E2E6EE]">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#111318]">
                BOM Recipe Ingredients ({multiIngredients.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setMultiIngredients((prev) => [
                    ...prev,
                    { supplierSku: availableSupplierSkus[0]?.sku ?? '', unitsPerRetailItem: '1' },
                  ])
                }
                className="inline-flex items-center gap-1 text-[#0D6E66] font-medium hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Ingredient Line
              </button>
            </div>

            {multiIngredients.map((item, idx) => (
              <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <div className="flex-1 min-w-[200px]">
                  <select
                    value={item.supplierSku}
                    onChange={(e) =>
                      setMultiIngredients((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, supplierSku: e.target.value } : it))
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
                  >
                    {availableSupplierSkus.map((s) => (
                      <option key={s.sku} value={s.sku}>
                        {s.sku} — {s.name} ({formatCurrencyValue(s.newUnitCost, primaryCurrency)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="w-28 flex items-center gap-1">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={item.unitsPerRetailItem}
                    onChange={(e) =>
                      setMultiIngredients((prev) =>
                        prev.map((it, i) =>
                          i === idx ? { ...it, unitsPerRetailItem: e.target.value } : it
                        )
                      )
                    }
                    placeholder="Units/item"
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
                  />
                  <span className="text-[11px] text-[#475569]">units</span>
                </div>
                {multiIngredients.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setMultiIngredients((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 text-[#475569] hover:text-[#BE123C] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="lg:col-span-6 flex items-center justify-between pt-2 border-t border-[#E2E6EE]">
            <label className="inline-flex items-center gap-2 text-xs text-[#475569]">
              Est. Monthly Sales:
              <input
                type="number"
                min="1"
                value={newMonthlyQty}
                onChange={(e) => setNewMonthlyQty(e.target.value)}
                className="w-20 px-2 py-1 font-mono text-xs border border-[#E2E6EE] rounded bg-white text-[#111318]"
              />
              <span>units</span>
            </label>

            <button
              type="submit"
              className="rb-btn-primary px-5 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              Add Product with BOM Recipe
            </button>
          </div>
        </form>
      )}

      {pendingStoreCsvMapping && (
        <div className="rb-surface rounded-xl p-5 border border-[#0D6E66]/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111318]">
                Map Custom Store Catalog Columns — {pendingStoreCsvMapping.fileName}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Assign your spreadsheet columns so RateBook can project retail margins against supplier costs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingStoreCsvMapping(null)}
              className="text-xs text-[#475569] hover:text-[#111318] cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Store SKU *', key: 'skuCol' as const },
              { label: 'Product Title', key: 'titleCol' as const },
              { label: 'Retail Price *', key: 'priceCol' as const },
              { label: 'Monthly Sales Qty', key: 'qtyCol' as const, optional: true },
            ].map((col) => (
              <div key={col.key}>
                <label className="block text-xs font-medium text-[#111318] mb-1">
                  {col.label}
                </label>
                <select
                  value={pendingStoreCsvMapping[col.key]}
                  onChange={(e) =>
                    setPendingStoreCsvMapping((prev) =>
                      prev ? { ...prev, [col.key]: Number(e.target.value) } : null
                    )
                  }
                  className="w-full px-2.5 py-2 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                >
                  {col.optional && <option value={-1}>Default 60/mo</option>}
                  {pendingStoreCsvMapping.headers.map((h, idx) => (
                    <option key={idx} value={idx}>
                      Col {idx + 1}: {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleApplyPendingStoreCsvMapping}
              className="rb-btn-primary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              Apply Column Mapping &amp; Calculate Margins
            </button>
          </div>
        </div>
      )}


      {activeSubTab === 'table' && (
        <>
      {/* 4-KPI Summary Strip */}
      <div className="rb-surface grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E6EE] rounded-xl overflow-hidden">
        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Store SKUs &amp; Bundles</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
            {summary.totalProducts}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            {summary.products.filter((p) => p.isBundle).length} multi-component BOM
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Margin Floor Breaches</div>
          <div
            data-testid="margin-breached-count"
            className={`mt-1 font-mono tabular-nums text-2xl font-semibold ${
              summary.breachedCount > 0 ? 'text-[#BE123C]' : 'text-[#15803D]'
            }`}
          >
            {summary.breachedCount}
            <span className="text-sm font-normal text-[#475569] ml-1">
              / {summary.totalProducts}
            </span>
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            Below {summary.targetMarginFloorPct}% gross margin
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Avg Gross Margin</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
            {summary.avgMarginAfterPct.toFixed(1)}%
          </div>
          <div className="text-xs font-mono text-[#475569] mt-0.5">
            Was {summary.avgMarginBeforePct.toFixed(1)}% (
            {(summary.avgMarginAfterPct - summary.avgMarginBeforePct).toFixed(1)} pts)
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Annualized Profit Impact</div>
          <div
            data-testid="margin-annual-impact"
            className={`mt-1 font-mono tabular-nums text-2xl font-semibold ${
              summary.annualProfitErosion < 0 ? 'text-[#BE123C]' : 'text-[#15803D]'
            }`}
          >
            {summary.annualProfitErosion < 0 ? '-' : '+'}
            {formatCurrencyValue(Math.abs(summary.annualProfitErosion), primaryCurrency)}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            {formatCurrencyValue(Math.abs(summary.monthlyProfitErosion), primaryCurrency)} / mo
          </div>
        </div>
      </div>

      {/* Store Margin Ledger */}
      <div className="rb-surface rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E6EE] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0D6E66]" />
            <h2 className="font-display text-sm font-semibold text-[#111318]">
              Retail Margin Impact &amp; Bundle BOM Rollup
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-[#475569]">
              <span className="font-medium">Margin Floor:</span>
              <input
                id="margin-floor-number"
                aria-label="Target Gross Margin Floor Percentage"
                type="number"
                min={5}
                max={85}
                value={targetFloorPct}
                onChange={(e) => handleFloorChange(parseInt(e.target.value, 10))}
                className="w-14 px-2 py-1 text-right font-mono tabular-nums text-xs font-semibold bg-white border border-[#CBD2DE] rounded-md text-[#111318]"
              />
              <span className="font-mono font-semibold text-[#111318]">%</span>
            </label>
            {summary.breachedCount > 0 ? (
              <button
                type="button"
                onClick={handleRestoreAllBreached}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap cursor-pointer active:scale-[0.98]"
              >
                <Check className="w-3.5 h-3.5" />
                Restore All Breached ({summary.breachedCount})
              </button>
            ) : (
              <span className="text-xs font-medium text-[#15803D]">
                {summary.totalProducts > 0 ? `All SKUs ≥ ${targetFloorPct}%` : 'Ready'}
              </span>
            )}
          </div>
        </div>

        {summary.products.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="font-display text-sm font-semibold text-[#111318]">
              No store SKUs linked yet
            </p>
            <p className="text-xs text-[#475569] max-w-md mx-auto">
              Import a Shopify or WooCommerce product CSV, or link your first retail SKU to monitor gross margin erosion automatically.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => shopifyFileRef.current?.click()}
                className="rb-btn-ink inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Store CSV
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Link Store SKU
              </button>
            </div>
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EE] bg-[#F8F9FB] text-xs font-medium text-[#475569]">
                <th className="py-2.5 pl-5 pr-3">Store SKU &amp; Product</th>
                <th className="py-2.5 px-3 text-right">Retail Price</th>
                <th className="py-2.5 px-3 text-right">Old → New COGS</th>
                <th className="py-2.5 px-3 text-right">Margin vs {targetFloorPct}% Floor</th>
                <th className="py-2.5 px-3 text-right">Suggested Retail</th>
                <th className="py-2.5 pl-3 pr-5 text-right">Monthly Profit Δ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F4F8] text-sm">
              {summary.products.map((prod) => {
                const gaugePct = Math.max(0, Math.min(100, prod.newMarginPct));
                const floorMarkerPct = Math.max(5, Math.min(95, targetFloorPct));
                return (
                  <Fragment key={prod.id}>
                  <tr
                    className={prod.breachesFloor ? 'bg-[#FFF1F2]/45' : 'hover:bg-[#F8F9FB]'}
                  >
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex items-center gap-2 text-xs flex-wrap">
                        <span className="font-mono font-semibold text-[#111318]">
                          {prod.storeSku}
                        </span>
                        <span className="text-[#CBD2DE]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[#475569]">{prod.channel}</span>
                        {prod.components.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedProductIds((prev) => ({
                                ...prev,
                                [prod.id]: !prev[prod.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-[#0D6E66] bg-[#F0FDFA] border border-[#99F6E4] px-1.5 py-0.5 rounded cursor-pointer"
                          >
                            {prod.components.length} Ingredients
                            {expandedProductIds[prod.id] ? (
                              <ChevronDown className="w-3 h-3" />
                            ) : (
                              <ChevronRight className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                      <div className="text-xs font-medium text-[#111318] mt-0.5">{prod.title}</div>
                      {prod.newCogs === 0 && (
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] px-1.5 py-0.5 rounded">
                            Unmapped SKU
                          </span>
                          <select
                            onChange={(e) => {
                              if (e.target.value) handleMapStoreSkuToSupplier(prod.storeSku, e.target.value);
                            }}
                            className="text-[11px] px-1.5 py-0.5 bg-white border border-[#CBD2DE] rounded text-[#111318] cursor-pointer"
                            defaultValue=""
                          >
                            <option value="" disabled>Map to Supplier SKU...</option>
                            {availableSupplierSkus.map((s) => (
                              <option key={s.sku} value={s.sku}>
                                {s.sku} ({s.name})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#475569] font-mono tabular-nums">
                        <input
                          type="number"
                          aria-label={`Monthly units sold for ${prod.storeSku}`}
                          min={1}
                          step={1}
                          value={prod.monthlyUnitsSold}
                          onChange={(e) =>
                            handleUpdateProductField(prod.id, {
                              monthlyUnitsSold: Math.max(
                                1,
                                Number.parseInt(e.target.value, 10) || 1
                              ),
                            })
                          }
                          className="w-16 px-1.5 py-0.5 text-right font-mono text-[11px] bg-white border border-[#CBD2DE] rounded text-[#111318]"
                        />
                        <span>units/mo</span>
                      </div>
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#111318] whitespace-nowrap">
                      <input
                        type="number"
                        aria-label={`Retail price for ${prod.storeSku}`}
                        min={0.1}
                        step="0.05"
                        value={prod.retailPrice}
                        onChange={(e) =>
                          handleUpdateProductField(prod.id, {
                            retailPrice: Math.max(0.1, parseFloat(e.target.value) || 0.1),
                          })
                        }
                        className="w-20 px-2 py-1 text-right font-mono tabular-nums text-xs bg-white border border-[#CBD2DE] rounded-md text-[#111318]"
                      />
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      <span className="text-[#475569]">
                        {formatCurrencyValue(prod.oldCogs, prod.currency)}
                      </span>{' '}
                      →{' '}
                      <span className="font-semibold text-[#111318]">
                        {formatCurrencyValue(prod.newCogs, prod.currency)}
                      </span>
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      <div className="inline-flex flex-col items-end gap-1.5">
                        <div>
                          <span className="text-[#475569]">{prod.oldMarginPct.toFixed(1)}%</span> →{' '}
                          <span
                            className={`font-semibold ${
                              prod.breachesFloor ? 'text-[#BE123C]' : 'text-[#15803D]'
                            }`}
                          >
                            {prod.newMarginPct.toFixed(1)}%
                          </span>
                          {prod.breachesFloor && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-sans font-semibold text-[#BE123C] ml-1.5">
                              <AlertTriangle className="w-3 h-3" />
                              Breach
                            </span>
                          )}
                        </div>
                        {/* Visual Margin Health Bar with Target Floor Marker */}
                        <div
                          className="relative w-28 h-1.5 bg-[#E2E6EE] rounded-full overflow-visible"
                          title={`Gross margin ${prod.newMarginPct.toFixed(1)}% vs ${targetFloorPct}% floor`}
                        >
                          <div
                            className={`h-full rounded-full rb-bar-grow ${
                              prod.breachesFloor ? 'bg-[#BE123C]' : 'bg-[#15803D]'
                            }`}
                            style={{ width: `${gaugePct}%` }}
                          />
                          <div
                            className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-[#111318]"
                            style={{ left: `${floorMarkerPct}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {prod.breachesFloor ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <span className="font-semibold text-[#BE123C]">
                            {formatCurrencyValue(prod.suggestedRetailPrice, prod.currency)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              handleUpdateProductField(prod.id, {
                                retailPrice: prod.suggestedRetailPrice,
                              });
                              setNotice(
                                `Updated ${prod.storeSku} retail price to ${formatCurrencyValue(prod.suggestedRetailPrice, prod.currency)} to restore ${targetFloorPct}% floor.`
                              );
                            }}
                            className="inline-flex items-center gap-0.5 px-2.5 py-1 text-[11px] font-sans font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-md cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Apply
                          </button>
                        </div>
                      ) : (
                        <span className="text-[#15803D]">Hold</span>
                      )}
                    </td>

                    <td className="py-3 pl-3 pr-5 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          prod.monthlyProfitImpact < 0
                            ? 'text-[#BE123C]'
                            : prod.monthlyProfitImpact > 0
                              ? 'text-[#15803D]'
                              : 'text-[#475569]'
                        }
                      >
                        {prod.monthlyProfitImpact > 0 ? '+' : ''}
                        {formatCurrencyValue(prod.monthlyProfitImpact, prod.currency)}
                      </span>
                    </td>
                  </tr>
                  {expandedProductIds[prod.id] && (
                    <tr key={`${prod.id}_expanded`} className="bg-[#F8FAFC]">
                      <td colSpan={6} className="py-2.5 px-6">
                        <div className="text-[11px] font-semibold text-[#475569] mb-1.5 flex items-center gap-1.5">
                          <Link2 className="w-3.5 h-3.5 text-[#0D6E66]" />
                          BOM Recipe Components ({prod.components.length}):
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                          {prod.components.map((c, idx) => {
                            const costInfo = costByNormalizedSku[normalizeSku(c.supplierSku)];
                            return (
                              <div
                                key={idx}
                                className="p-2 bg-white rounded-lg border border-[#E2E8F0] text-xs flex items-center justify-between"
                              >
                                <div>
                                  <span className="font-mono font-semibold text-[#111318]">
                                    {c.supplierSku}
                                  </span>
                                  <span className="text-[#64748B] ml-1.5">
                                    × {c.unitsPerRetailItem} units
                                  </span>
                                </div>
                                <span className="font-mono text-[#0D6E66] font-medium">
                                  {costInfo?.newUnitCost !== undefined
                                    ? formatCurrencyValue(
                                        costInfo.newUnitCost * c.unitsPerRetailItem,
                                        primaryCurrency
                                      )
                                    : 'Missing cost'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        )}
      </div>
        </>
      )}

      {activeSubTab === 'crosswalk' && (
        <div className="rb-surface rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EE] bg-[#F8F9FB]">
            <h2 className="font-display text-sm font-semibold text-[#111318]">
              Store SKU → Supplier SKU Crosswalk
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Save permanent mappings so future Shopify or WooCommerce imports automatically resolve to the right wholesale cost.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!crosswalkStoreInput.trim() || !crosswalkSupplierInput.trim()) return;
              handleMapStoreSkuToSupplier(crosswalkStoreInput, crosswalkSupplierInput);
              setCrosswalkStoreInput('');
              setCrosswalkSupplierInput('');
            }}
            className="p-5 border-b border-[#E2E6EE] grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Store SKU</label>
              <input
                type="text"
                value={crosswalkStoreInput}
                onChange={(e) => setCrosswalkStoreInput(e.target.value)}
                placeholder="e.g. SHP-COLDBREW-32"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Supplier SKU</label>
              <input
                type="text"
                list="available-supplier-skus"
                value={crosswalkSupplierInput}
                onChange={(e) => setCrosswalkSupplierInput(e.target.value)}
                placeholder="e.g. NSF-0014"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
              />
              <datalist id="available-supplier-skus">
                {availableSupplierSkus.map((s) => (
                  <option key={s.sku} value={s.sku}>
                    {s.name}
                  </option>
                ))}
              </datalist>
            </div>
            <button
              type="submit"
              className="rb-btn-primary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              Save Mapping
            </button>
          </form>

          {skuCrosswalk.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#475569]">
              No custom SKU mappings saved yet. Add a mapping above or map any unmapped row in the Margin Table.
            </div>
          ) : (
            <div className="divide-y divide-[#F1F4F8]">
              {skuCrosswalk.map((entry) => (
                <div
                  key={entry.storeSku}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs hover:bg-[#F8F9FB]"
                >
                  <div className="font-mono flex items-center gap-2">
                    <span className="font-semibold text-[#111318]">{entry.storeSku}</span>
                    <span className="text-[#94A3B8]">→</span>
                    <span className="text-[#0D6E66] font-semibold">{entry.supplierSku}</span>
                  </div>
                  {onSaveSkuCrosswalk && (
                    <button
                      type="button"
                      onClick={() =>
                        onSaveSkuCrosswalk(
                          skuCrosswalk.filter((c) => c.storeSku !== entry.storeSku)
                        )
                      }
                      aria-label={`Remove mapping ${entry.storeSku}`}
                      className="p-1 text-[#475569] hover:text-[#BE123C] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'erp' && (
        <div className="space-y-4">
          <div className="rb-surface rounded-xl p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-[11px] font-semibold text-[#0D6E66]">
                  Labs · Shopify Cost Bridge
                </div>
                <h2 className="font-display text-sm font-semibold text-[#111318] mt-0.5">
                  Push Verified Unit Costs to Shopify Live
                </h2>
                <p className="text-xs text-[#475569] mt-0.5 max-w-2xl">
                  Sync approved wholesale unit costs directly to Shopify Admin variant inventory
                  items (zero CSV re-upload), or manage QuickBooks, Xero, and Shopify OAuth in
                  Integrations.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onPushCostsToShopify && (
                  <button
                    type="button"
                    data-testid="shopify-push-costs-btn"
                    disabled={pushingShopify || summary.products.length === 0}
                    onClick={async () => {
                      setPushingShopify(true);
                      setShopifyPushFeedback(null);
                      try {
                        const payload = summary.products
                          .filter((p) => p.newCogs > 0)
                          .map((p) => ({ sku: p.storeSku, newUnitCost: p.newCogs }));
                        const res = await onPushCostsToShopify(payload);
                        setShopifyPushFeedback({
                          tone: res.ok ? 'success' : 'info',
                          message: res.message,
                        });
                      } finally {
                        setPushingShopify(false);
                      }
                    }}
                    className="rb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${pushingShopify ? 'animate-spin' : ''}`}
                    />
                    {pushingShopify
                      ? 'Pushing to Shopify...'
                      : `Push ${summary.products.length} Unit Costs to Shopify`}
                  </button>
                )}
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Manage Connectors
                  </button>
                )}
              </div>
            </div>

            {shopifyPushFeedback && (
              <div
                className={`px-3.5 py-2.5 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 ${
                  shopifyPushFeedback.tone === 'success'
                    ? 'bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D]'
                    : 'bg-[#F0FDFA] border border-[#99F6E4] text-[#0D6E66]'
                }`}
              >
                <span>{shopifyPushFeedback.message}</span>
                {shopifyPushFeedback.tone !== 'success' && onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="font-semibold underline underline-offset-2 whitespace-nowrap cursor-pointer"
                  >
                    Connect Shopify in Integrations →
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Accounting & ERP CSV Import Templates */}
          <div className="rb-surface rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111318]">
                Accounting &amp; ERP CSV Export Templates
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Download ready-to-import CSV templates for Shopify, QBO, Xero, Cin7, and NetSuite.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {ERP_EXPORTS.map((exp) => (
                <button
                  key={exp.format}
                  type="button"
                  onClick={() => {
                    const { filename, csv } = generateErpExportCsv({
                      format: exp.format,
                      vendorName,
                      products: summary.products,
                    });
                    triggerDownload(filename, csv);
                    setNotice(`Downloaded ${filename} (${summary.products.length} rows).`);
                  }}
                  className="rb-card-interactive p-3.5 text-left rounded-xl cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xs font-semibold text-[#111318] group-hover:text-[#0D6E66] transition-colors">
                      {exp.label}
                    </span>
                    <Download className="w-3.5 h-3.5 text-[#475569] group-hover:text-[#0D6E66] shrink-0 transition-colors" />
                  </div>
                  <div className="text-[11px] text-[#475569] mt-1">{exp.subtitle}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
