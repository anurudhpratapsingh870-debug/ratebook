import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  BookmarkPlus,
  ChevronDown,
  Download,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatCurrencyValue, normalizeSku, parseLocalizedPrice } from '../lib/diffEngine';
import {
  extractRfqPdfWithAi,
  INITIAL_FX_STATE,
  type LiveFxState,
} from '../lib/liveIntegrations';
import {
  generateVendorPoCsv,
  levelRfqQuotes,
  snapshotToRfqVendorQuote,
  type RfqBasketRequirement,
  type RfqQuoteLine,
  type RfqVendorQuote,
  type SavedRfqScenario,
} from '../lib/rfqLeveling';
import { buildSampleBenchmarkQuotesForBasket } from '../lib/pipelineAdapters';
import { DOWNLOADABLE_SAMPLE_FILES } from '../lib/sampleData';
import type { WorkspaceSettingsRecord } from '../lib/sampleSuiteData';
import type { CatalogSnapshotRecord, VendorRecord } from '../lib/vendorHistory';

interface RfqLevelingWorkspaceProps {
  basket: RfqBasketRequirement[];
  quotes: RfqVendorQuote[];
  sourceLabel: string | null;
  hasLiveDiff: boolean;
  liveDiffLabel: string | null;
  settings: WorkspaceSettingsRecord;
  fxState?: LiveFxState;
  fxRefreshing?: boolean;
  onRefreshFx?: () => Promise<void>;
  onChangeBasket: (next: RfqBasketRequirement[]) => void;
  onChangeQuotes: (next: RfqVendorQuote[]) => void;
  onPullFromCompare: () => void;
  onResetSampleRfq: () => void;
  onSaveSettings: (next: WorkspaceSettingsRecord) => Promise<void>;
  vendors?: VendorRecord[];
  snapshotsByVendor?: Record<string, CatalogSnapshotRecord[]>;
  savedScenarios?: SavedRfqScenario[];
  onSaveScenario?: (scenario: SavedRfqScenario) => void;
  onDeleteScenario?: (scenarioId: string) => void;
  onLoadScenario?: (scenario: SavedRfqScenario) => void;
  onAiExtractionComplete?: () => void;
}

const SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD'] as const;

function downloadCsvFile(filename: string, csv: string) {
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

export function RfqLevelingWorkspace({
  basket,
  quotes,
  sourceLabel,
  hasLiveDiff,
  liveDiffLabel,
  settings,
  fxState = INITIAL_FX_STATE,
  fxRefreshing = false,
  onRefreshFx,
  onChangeBasket,
  onChangeQuotes,
  onPullFromCompare,
  onResetSampleRfq,
  onSaveSettings,
  vendors = [],
  snapshotsByVendor = {},
  savedScenarios = [],
  onSaveScenario,
  onDeleteScenario,
  onLoadScenario,
  onAiExtractionComplete,
}: RfqLevelingWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [baseCurrency, setBaseCurrency] = useState<string>(settings.baseCurrency || 'USD');
  useEffect(() => {
    setBaseCurrency(settings.baseCurrency || 'USD');
  }, [settings.baseCurrency]);

  const [selectedPullVendorId, setSelectedPullVendorId] = useState<string>(
    vendors[0]?.id ?? ''
  );
  useEffect(() => {
    if (vendors.length > 0 && !vendors.some((v) => v.id === selectedPullVendorId)) {
      setSelectedPullVendorId(vendors[0].id);
    }
  }, [vendors, selectedPullVendorId]);

  const [scenarioPromptOpen, setScenarioPromptOpen] = useState(false);
  const [scenarioNameInput, setScenarioNameInput] = useState('');
  const [activeScenarioId, setActiveScenarioId] = useState<string>('');
  const [addSkuOpen, setAddSkuOpen] = useState(false);
  const [newSkuCode, setNewSkuCode] = useState('');
  const [newSkuName, setNewSkuName] = useState('');
  const [newSkuQty, setNewSkuQty] = useState('100');

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [pendingQuoteMapping, setPendingQuoteMapping] = useState<{
    fileName: string;
    headers: string[];
    rows: string[][];
    skuCol: number;
    nameCol: number;
    priceCol: number;
    packCol: number;
    moqCol: number;
    leadCol: number;
  } | null>(null);

  const result = useMemo(
    () =>
      levelRfqQuotes({
        quotes,
        basket,
        baseCurrency,
        fxToUsd: fxState.ratesToUsd,
      }),
    [quotes, basket, baseCurrency, fxState.ratesToUsd]
  );

  const bestSingleTotals = useMemo(
    () => result.vendorTotals.find((v) => v.vendorName === result.bestSingleVendorName) ?? null,
    [result.vendorTotals, result.bestSingleVendorName]
  );

  const handleCurrencyChange = (nextCurrency: string) => {
    setBaseCurrency(nextCurrency);
    void onSaveSettings({ ...settings, baseCurrency: nextCurrency }).catch(() => {
      // Non-blocking preference save
    });
  };

  const handlePullSavedVendor = () => {
    const vendor = vendors.find((v) => v.id === selectedPullVendorId);
    if (!vendor) return;
    const snaps = snapshotsByVendor[vendor.id] ?? [];
    const latestSnap = snaps[snaps.length - 1];
    if (!latestSnap) {
      setUploadError(`No saved catalog snapshots found for ${vendor.name}.`);
      return;
    }
    const convertedQuote = snapshotToRfqVendorQuote(vendor, latestSnap);
    const existingIdx = quotes.findIndex(
      (q) => q.id === convertedQuote.id || q.vendorName.toLowerCase() === vendor.name.toLowerCase()
    );
    if (existingIdx >= 0) {
      const next = [...quotes];
      next[existingIdx] = convertedQuote;
      onChangeQuotes(next);
    } else {
      onChangeQuotes([...quotes, convertedQuote]);
    }
    setUploadNotice(`Pulled approved rate card for ${vendor.name} (${latestSnap.label}) into RFQ bid grid.`);
    setTimeout(() => setUploadNotice(null), 4000);
  };

  const handleAddSampleBenchmarks = () => {
    const benchmarks = buildSampleBenchmarkQuotesForBasket(
      basket,
      baseCurrency,
      fxState.ratesToUsd,
      quotes[0]
    );
    const existingNames = new Set(quotes.map((q) => q.vendorName.toLowerCase()));
    const newQuotes = benchmarks.filter((b) => !existingNames.has(b.vendorName.toLowerCase()));
    if (newQuotes.length === 0) {
      setUploadNotice('Sample benchmark alternate quotes are already present in the grid.');
    } else {
      onChangeQuotes([...quotes, ...newQuotes]);
      setUploadNotice(`Added ${newQuotes.length} alternative benchmark quotes to the leveling grid.`);
    }
    setTimeout(() => setUploadNotice(null), 4000);
  };

  const handleSaveCurrentScenario = (e: React.FormEvent) => {
    e.preventDefault();
    const name = scenarioNameInput.trim() || `Scenario ${new Date().toLocaleDateString()}`;
    const scenario: SavedRfqScenario = {
      id: `rfq_scen_${Date.now()}`,
      name,
      createdAtIso: new Date().toISOString(),
      baseCurrency,
      sourceLabel,
      basket,
      quotes,
    };
    onSaveScenario?.(scenario);
    setActiveScenarioId(scenario.id);
    setScenarioPromptOpen(false);
    setScenarioNameInput('');
    setUploadNotice(`Saved RFQ scenario "${name}".`);
    setTimeout(() => setUploadNotice(null), 4000);
  };

  const handleSelectScenario = (scenarioId: string) => {
    setActiveScenarioId(scenarioId);
    const scen = savedScenarios.find((s) => s.id === scenarioId);
    if (!scen) return;
    if (onLoadScenario) {
      onLoadScenario(scen);
    } else {
      onChangeBasket(scen.basket);
      onChangeQuotes(scen.quotes);
      setBaseCurrency(scen.baseCurrency);
    }
    setUploadNotice(`Loaded scenario "${scen.name}".`);
    setTimeout(() => setUploadNotice(null), 4000);
  };

  const handleUpdateBasketQty = (sku: string, nextQty: number) => {
    const safeQty = Math.max(1, Math.min(1_000_000, Math.round(nextQty) || 1));
    onChangeBasket(
      basket.map((item) => (item.sku === sku ? { ...item, orderQtyUnits: safeQty } : item))
    );
  };

  const handleUpdateQuoteTerms = (
    vendorId: string,
    field: 'shippingPct' | 'vatOrDutyPct',
    value: number
  ) => {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
    onChangeQuotes(quotes.map((q) => (q.id === vendorId ? { ...q, [field]: clamped } : q)));
  };

  const handleRemoveQuote = (vendorId: string) => {
    if (quotes.length <= 1) return;
    onChangeQuotes(quotes.filter((q) => q.id !== vendorId));
  };

  const handleAddBasketSku = (e: React.FormEvent) => {
    e.preventDefault();
    const sku = newSkuCode.trim();
    if (!sku) return;
    const norm = normalizeSku(sku);
    if (basket.some((b) => b.normalizedSku === norm)) {
      setUploadError(`SKU "${sku}" is already in the RFQ basket.`);
      return;
    }
    const qty = Math.max(1, Math.round(parseInt(newSkuQty, 10) || 100));
    onChangeBasket([
      ...basket,
      {
        sku,
        normalizedSku: norm,
        name: newSkuName.trim() || sku,
        orderQtyUnits: qty,
      },
    ]);
    setNewSkuCode('');
    setNewSkuName('');
    setNewSkuQty('100');
    setAddSkuOpen(false);
    setUploadError(null);
  };

  const commitParsedQuoteRows = (
    fileName: string,
    rows: string[][],
    cols: {
      skuCol: number;
      nameCol: number;
      priceCol: number;
      packCol: number;
      moqCol: number;
      leadCol: number;
    }
  ): boolean => {
    const parsedLines: RfqQuoteLine[] = [];
    let detectedCurrency = baseCurrency;

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      const sku = String(r[cols.skuCol] ?? '').trim();
      const priceInfo = parseLocalizedPrice(String(r[cols.priceCol] ?? ''));
      if (!sku || priceInfo.value === null || priceInfo.value <= 0) continue;
      if (priceInfo.currency) detectedCurrency = priceInfo.currency;

      const packVal =
        cols.packCol >= 0 ? parseLocalizedPrice(String(r[cols.packCol] ?? '1')).value ?? 1 : 1;
      const moqVal =
        cols.moqCol >= 0 ? parseLocalizedPrice(String(r[cols.moqCol] ?? '0')).value ?? 0 : 0;
      const leadVal =
        cols.leadCol >= 0 ? parseLocalizedPrice(String(r[cols.leadCol] ?? '7')).value ?? 7 : 7;

      parsedLines.push({
        sku,
        name: cols.nameCol >= 0 && r[cols.nameCol] ? String(r[cols.nameCol]).trim() : sku,
        linePrice: priceInfo.value,
        packQty: Number.isFinite(packVal) && packVal > 0 ? packVal : 1,
        packUnit: 'unit',
        moqUnits: Number.isFinite(moqVal) && moqVal >= 0 ? Math.round(moqVal) : 0,
        leadTimeDays: Number.isFinite(leadVal) && leadVal > 0 ? Math.round(leadVal) : 7,
      });
    }

    if (parsedLines.length === 0) {
      return false;
    }

    const cleanVendorName = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const newQuote: RfqVendorQuote = {
      id: `rfq_upload_${Date.now()}`,
      vendorName: cleanVendorName || 'Uploaded Supplier Quote',
      currency: detectedCurrency,
      shippingPct: 0,
      vatOrDutyPct: 0,
      paymentTerms: 'Net 30',
      lines: parsedLines,
    };

    onChangeQuotes([...quotes, newQuote]);
    const existingNorms = new Set(basket.map((b) => b.normalizedSku));
    const matchedCount = parsedLines.filter((l) =>
      existingNorms.has(normalizeSku(l.sku))
    ).length;
    setUploadNotice(
      `Added "${newQuote.vendorName}" (${parsedLines.length} lines · ${matchedCount} matched to current order basket; assumed 0% freight/duty — adjust below if applicable).`
    );
    return true;
  };

  const handleUploadQuoteCsv = async (file: File) => {
    setUploadError(null);
    setUploadNotice(null);
    setPendingQuoteMapping(null);
    try {
      if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
        setExtractingPdf(true);
        try {
          const extracted = await extractRfqPdfWithAi(file);
          const parsedLines: RfqQuoteLine[] = extracted.lines.map((l) => ({
            sku: l.sku,
            name: l.description || l.sku,
            linePrice: Math.max(0, l.unitPrice * Math.max(1, l.packQty || 1)),
            packQty: Math.max(1, l.packQty || 1),
            packUnit: 'unit',
            moqUnits: Math.max(0, l.moqUnits || 0),
            leadTimeDays: Math.max(1, l.leadDays || 10),
          }));
          const newQuote: RfqVendorQuote = {
            id: `rfq_pdf_${Date.now()}`,
            vendorName: extracted.vendorName,
            currency: extracted.currency,
            shippingPct: Math.max(0, extracted.shippingPct),
            vatOrDutyPct: Math.max(0, extracted.dutyPct),
            paymentTerms: extracted.paymentTerms || 'Net 30',
            lines: parsedLines,
          };
          onChangeQuotes([...quotes, newQuote]);
          onAiExtractionComplete?.();
          const existingNorms = new Set(basket.map((b) => b.normalizedSku));
          const matchedCount = parsedLines.filter((l) =>
            existingNorms.has(normalizeSku(l.sku))
          ).length;
          setUploadNotice(
            `AI extracted PDF quote "${newQuote.vendorName}" (${newQuote.currency} · ${parsedLines.length} lines · ${matchedCount} matched to basket).`
          );
          return;
        } finally {
          setExtractingPdf(false);
        }
      }

      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false });
      if (rows.length < 2) {
        throw new Error('Quote file must contain a header row and at least one SKU row.');
      }

      const headers = rows[0].map((c, idx) => String(c ?? '').trim() || `Column ${idx + 1}`);
      const lowerHeaders = headers.map((c) => c.toLowerCase());
      const skuCol = lowerHeaders.findIndex((h) => /sku|code|item|part/.test(h));
      const nameCol = lowerHeaders.findIndex((h) => /name|desc|product|title/.test(h));
      const priceCol = lowerHeaders.findIndex((h) => /price|cost|rate|unit/.test(h));
      const packCol = lowerHeaders.findIndex((h) => /pack|case|qty|per/.test(h));
      const moqCol = lowerHeaders.findIndex((h) => /moq|min/.test(h));
      const leadCol = lowerHeaders.findIndex((h) => /lead|days|eta/.test(h));

      if (skuCol === -1 || priceCol === -1) {
        setPendingQuoteMapping({
          fileName: file.name,
          headers,
          rows,
          skuCol: skuCol >= 0 ? skuCol : 0,
          nameCol: nameCol >= 0 ? nameCol : headers.length > 1 ? 1 : 0,
          priceCol: priceCol >= 0 ? priceCol : headers.length > 2 ? 2 : 0,
          packCol,
          moqCol,
          leadCol,
        });
        return;
      }

      const added = commitParsedQuoteRows(file.name, rows, {
        skuCol,
        nameCol,
        priceCol,
        packCol,
        moqCol,
        leadCol,
      });
      if (!added) {
        setPendingQuoteMapping({
          fileName: file.name,
          headers,
          rows,
          skuCol,
          nameCol: nameCol >= 0 ? nameCol : 0,
          priceCol,
          packCol,
          moqCol,
          leadCol,
        });
      }
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Could not parse quote spreadsheet.');
    }
  };

  const handleApplyPendingQuoteMapping = () => {
    if (!pendingQuoteMapping) return;
    setUploadError(null);
    const ok = commitParsedQuoteRows(pendingQuoteMapping.fileName, pendingQuoteMapping.rows, {
      skuCol: pendingQuoteMapping.skuCol,
      nameCol: pendingQuoteMapping.nameCol,
      priceCol: pendingQuoteMapping.priceCol,
      packCol: pendingQuoteMapping.packCol,
      moqCol: pendingQuoteMapping.moqCol,
      leadCol: pendingQuoteMapping.leadCol,
    });
    if (!ok) {
      setUploadError('No valid SKU/price rows found using those columns. Check your Price column.');
      return;
    }
    setPendingQuoteMapping(null);
  };

  return (
    <section className="py-7 space-y-6 rb-fade-in">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E2E6EE]">
        <div>
          <div className="text-xs font-semibold text-[#0D6E66]">
            Multi-Vendor RFQ Bid Leveling &amp; Split-Order Matrix
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] mt-1">
            Level Competing Quotes
          </h1>
          <p className="text-sm text-[#475569] mt-1.5 max-w-2xl">
            Normalize supplier quotes across USD, EUR, and GBP with pack sizes, freight, import
            duty, and MOQs—then export split-order purchase orders to lock in the lowest landed
            cost.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasLiveDiff && (
            <button
              type="button"
              onClick={onPullFromCompare}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0D6E66] bg-[#F0FDFA] hover:bg-[#CCFBF1] border border-[#99F6E4] rounded-lg transition-colors cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              Pull Hiked SKUs ({liveDiffLabel || 'Compare'})
            </button>
          )}

          <div className="inline-flex items-center gap-2 px-3 py-2 bg-white border border-[#CBD2DE] rounded-lg">
            <label htmlFor="rfq-base-currency" className="text-xs font-medium text-[#475569]">
              Base
            </label>
            <select
              id="rfq-base-currency"
              value={baseCurrency}
              onChange={(e) => handleCurrencyChange(e.target.value)}
              className="text-xs font-mono font-semibold text-[#111318] bg-transparent focus:outline-none cursor-pointer"
            >
              {SUPPORTED_CURRENCIES.map((cur) => (
                <option key={cur} value={cur}>
                  {cur}
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
            >
              More
              <ChevronDown className="w-3.5 h-3.5 text-[#475569]" />
            </button>
            {moreMenuOpen && (
              <div
                className="absolute right-0 mt-1.5 w-60 bg-white border border-[#E2E6EE] rounded-xl shadow-lg py-1.5 z-20 text-xs"
                onMouseLeave={() => setMoreMenuOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleAddSampleBenchmarks();
                  }}
                  className="w-full text-left flex items-center gap-2 px-3.5 py-2 text-[#111318] hover:bg-[#F1F4F8] cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#0D6E66]" />
                  Add Benchmark Quotes (Demo)
                </button>
                <a
                  href={DOWNLOADABLE_SAMPLE_FILES.rfqQuoteEurCsv}
                  download="RFQ_Quote_Alpine_EUR.csv"
                  onClick={() => setMoreMenuOpen(false)}
                  className="flex items-center gap-2 px-3.5 py-2 text-[#111318] hover:bg-[#F1F4F8]"
                >
                  <Download className="w-3.5 h-3.5 text-[#475569]" />
                  Download Sample EUR Quote CSV
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    onResetSampleRfq();
                  }}
                  className="w-full text-left flex items-center gap-2 px-3.5 py-2 text-[#111318] hover:bg-[#F1F4F8] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#475569]" />
                  Load Sample RFQ Basket
                </button>
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadQuoteCsv(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={extractingPdf}
            onClick={() => fileInputRef.current?.click()}
            className="rb-btn-ink inline-flex items-center gap-2 px-4 py-2 text-xs font-medium disabled:opacity-60 rounded-lg cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {extractingPdf ? 'Extracting PDF...' : 'Add Supplier Quote'}
          </button>
        </div>
      </div>

      {/* Single Consolidated Control & Live ECB FX Strip */}
      <div className="rb-surface px-4 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[#475569]">
          <span
            data-testid="rfq-fx-source"
            className={`font-medium ${
              fxState.source === 'ecb_live' ? 'text-[#15803D]' : 'text-[#475569]'
            }`}
          >
            {fxState.source === 'ecb_live'
              ? `Live ECB FX · ${fxState.date}`
              : `Reference FX · ${fxState.date}`}
          </span>
          <span className="font-mono tabular-nums text-[#111318]">
            1 EUR = ${(fxState.ratesToUsd.EUR ?? 1.09).toFixed(4)} · 1 GBP = $
            {(fxState.ratesToUsd.GBP ?? 1.27).toFixed(4)}
          </span>
          {onRefreshFx && (
            <button
              type="button"
              disabled={fxRefreshing}
              onClick={() => void onRefreshFx()}
              className="inline-flex items-center gap-1 text-[#111318] hover:text-[#0D6E66] font-medium cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${fxRefreshing ? 'animate-spin' : ''}`} />
              {fxRefreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {vendors.length > 0 && (
            <div className="inline-flex items-center gap-1.5">
              <select
                aria-label="Pull saved vendor quote"
                value={selectedPullVendorId}
                onChange={(e) => setSelectedPullVendorId(e.target.value)}
                className="px-2.5 py-1 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318] max-w-[165px] truncate"
              >
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.currency})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handlePullSavedVendor}
                className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer"
              >
                <Plus className="w-3 h-3 text-[#0D6E66]" />
                Pull Vendor
              </button>
            </div>
          )}

          {savedScenarios.length > 0 && (
            <div className="inline-flex items-center gap-1">
              <select
                aria-label="Load saved RFQ scenario"
                value={activeScenarioId}
                onChange={(e) => handleSelectScenario(e.target.value)}
                className="px-2.5 py-1 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318] max-w-[150px] truncate"
              >
                <option value="">Saved scenarios...</option>
                {savedScenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.quotes.length})
                  </option>
                ))}
              </select>
              {activeScenarioId && onDeleteScenario && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteScenario(activeScenarioId);
                    setActiveScenarioId('');
                  }}
                  title="Delete selected scenario"
                  className="p-1 text-[#475569] hover:text-[#BE123C] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {scenarioPromptOpen ? (
            <form onSubmit={handleSaveCurrentScenario} className="inline-flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                placeholder="Scenario name..."
                value={scenarioNameInput}
                onChange={(e) => setScenarioNameInput(e.target.value)}
                className="px-2.5 py-1 text-xs bg-white border border-[#0D6E66] rounded-lg text-[#111318] w-32"
              />
              <button
                type="submit"
                className="rb-btn-primary px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setScenarioPromptOpen(false)}
                className="text-xs text-[#475569] hover:text-[#111318] px-1 cursor-pointer"
              >
                Cancel
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setScenarioPromptOpen(true)}
              className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-[#0D6E66]" />
              Save Scenario
            </button>
          )}
        </div>
      </div>

      {sourceLabel && (
        <div className="rb-surface px-4 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-[#111318]">
          <span>
            <strong className="font-display font-semibold text-[#0D6E66] mr-1.5">
              Pipeline Linked:
            </strong>
            {sourceLabel} — edits to order quantities, freight %, and uploaded quotes stay saved
            across tabs.
          </span>
        </div>
      )}

      {pendingQuoteMapping && (
        <div className="rb-surface rounded-xl p-5 border border-[#0D6E66]/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111318]">
                Map Quote Columns — {pendingQuoteMapping.fileName}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Select which spreadsheet columns contain SKU and Quote Price to level this supplier
                against your basket.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingQuoteMapping(null)}
              className="text-xs text-[#475569] hover:text-[#111318] cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'SKU / Code *', key: 'skuCol' as const, optional: false },
              { label: 'Product Name', key: 'nameCol' as const, optional: true },
              { label: 'Unit / Line Price *', key: 'priceCol' as const, optional: false },
              { label: 'Pack Size', key: 'packCol' as const, optional: true },
              { label: 'MOQ Units', key: 'moqCol' as const, optional: true },
              { label: 'Lead Days', key: 'leadCol' as const, optional: true },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-[#111318] mb-1">
                  {field.label}
                </label>
                <select
                  value={pendingQuoteMapping[field.key]}
                  onChange={(e) =>
                    setPendingQuoteMapping((prev) =>
                      prev ? { ...prev, [field.key]: Number(e.target.value) } : null
                    )
                  }
                  className="w-full px-2.5 py-2 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                >
                  {field.optional && <option value={-1}>Not mapped</option>}
                  {pendingQuoteMapping.headers.map((h, idx) => (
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
              onClick={handleApplyPendingQuoteMapping}
              className="rb-btn-primary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              Add Mapped Supplier Quote
            </button>
          </div>
        </div>
      )}

      {uploadNotice && (
        <div className="px-4 py-2.5 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg text-xs text-[#15803D] font-medium">
          ✓ {uploadNotice}
        </div>
      )}
      {uploadError && (
        <div
          role="alert"
          className="px-4 py-2.5 bg-[#FFF1F2] border border-[#FECDD3] rounded-lg text-xs text-[#9F1239]"
        >
          {uploadError}
        </div>
      )}

      {basket.length === 0 && quotes.length === 0 ? (
        <div className="rb-surface rounded-xl p-8 sm:p-10 text-center space-y-4">
          <Scale className="w-6 h-6 text-[#0D6E66] mx-auto" strokeWidth={1.75} />
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="font-display text-lg font-semibold text-[#111318]">
              Start leveling competing supplier bids
            </h2>
            <p className="text-xs text-[#475569] leading-relaxed">
              Add your required SKUs and upload 2 or more supplier quotes (PDF, Excel, or CSV) across USD, EUR, or GBP to calculate split-order savings.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rb-btn-ink inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Supplier Quote
            </button>
            <button
              type="button"
              onClick={() => setAddSkuOpen(true)}
              className="rb-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#0D6E66]" />
              Add SKU to Basket
            </button>
            <button
              type="button"
              onClick={onResetSampleRfq}
              className="rb-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#0D6E66]" />
              Load Sample 3-Vendor RFQ
            </button>
          </div>
        </div>
      ) : (
        <>
      {/* 4-KPI Summary Strip */}
      <div className="rb-surface grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E6EE] rounded-xl overflow-hidden">
        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Optimal Split-Order Basket</div>
          <div
            data-testid="rfq-optimal-split-total"
            className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]"
          >
            {formatCurrencyValue(result.optimalSplitTotalBase, baseCurrency)}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            Across {quotes.length} leveled suppliers
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Best Single-Vendor Basket</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
            {result.bestSingleVendorTotalBase !== null
              ? formatCurrencyValue(result.bestSingleVendorTotalBase, baseCurrency)
              : 'Partial'}
          </div>
          <div className="text-xs text-[#475569] mt-0.5 truncate">
            {result.bestSingleVendorName ?? 'No single vendor covers all SKUs'}
            {bestSingleTotals?.moqUpliftCount ? ' · includes MOQ min qty uplift' : ''}
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Split-Order Savings</div>
          <div
            data-testid="rfq-split-savings"
            className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#15803D]"
          >
            {formatCurrencyValue(result.splitSavingsBase, baseCurrency)}
          </div>
          <div className="text-xs font-mono text-[#15803D] mt-0.5">
            {result.splitSavingsPct > 0
              ? `▼ ${result.splitSavingsPct.toFixed(1)}% vs best single vendor`
              : 'Single vendor is optimal'}
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">SKUs Leveled</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
            {result.rows.length}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            FX + pack + freight + duty normalized
          </div>
        </div>
      </div>

      {/* Supplier Terms & Split PO Export Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {quotes.map((q) => {
          const totals = result.vendorTotals.find((v) => v.vendorId === q.id);
          const wonSkus = totals?.wonSkuCount ?? 0;
          const allocation = totals?.splitOrderAllocationBase ?? 0;

          return (
            <div
              key={q.id}
              className="rb-surface rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-semibold text-[#111318] truncate">
                      {q.vendorName}
                    </h2>
                    <div className="text-xs text-[#475569] font-mono mt-0.5">
                      Quote in {q.currency} · {q.paymentTerms}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`font-mono text-xs font-semibold px-2 py-0.5 rounded whitespace-nowrap ${
                        wonSkus > 0
                          ? 'bg-[#F0FDF4] text-[#15803D]'
                          : 'bg-[#F1F4F8] text-[#475569]'
                      }`}
                    >
                      {wonSkus} / {basket.length} Won
                    </span>
                    {quotes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveQuote(q.id)}
                        aria-label={`Remove ${q.vendorName} quote`}
                        title="Remove vendor quote from comparison"
                        className="p-1 text-[#64748B] hover:text-[#BE123C] hover:bg-[#FFF1F2] rounded-md transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {(totals?.moqUpliftCount ?? 0) > 0 && (
                  <div className="text-[11px] font-medium text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-md px-2.5 py-1">
                    Single-vendor total includes MOQ min qty uplift on {totals?.moqUpliftCount}{' '}
                    {totals?.moqUpliftCount === 1 ? 'SKU' : 'SKUs'}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor={`ship-${q.id}`}
                      className="block text-[11px] font-medium text-[#475569] mb-1"
                    >
                      Freight / Shipping (%)
                    </label>
                    <input
                      id={`ship-${q.id}`}
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={q.shippingPct}
                      onChange={(e) =>
                        handleUpdateQuoteTerms(q.id, 'shippingPct', parseFloat(e.target.value))
                      }
                      className="w-full px-2.5 py-1.5 font-mono text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-md text-[#111318]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`duty-${q.id}`}
                      className="block text-[11px] font-medium text-[#475569] mb-1"
                    >
                      Import Duty / VAT (%)
                    </label>
                    <input
                      id={`duty-${q.id}`}
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={q.vatOrDutyPct}
                      onChange={(e) =>
                        handleUpdateQuoteTerms(q.id, 'vatOrDutyPct', parseFloat(e.target.value))
                      }
                      className="w-full px-2.5 py-1.5 font-mono text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-md text-[#111318]"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[#E2E6EE] flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-[#475569]">Split Allocation</div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#111318]">
                    {formatCurrencyValue(allocation, baseCurrency)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={wonSkus === 0}
                  onClick={() => {
                    const csv = generateVendorPoCsv(q.vendorName, result, q.id);
                    const slug = q.vendorName
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .slice(0, 28);
                    downloadCsvFile(`po-${slug}.csv`, csv);
                  }}
                  className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium disabled:opacity-40 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#475569]" />
                  Export PO CSV
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Landed Unit Cost Matrix */}
      <div className="rb-surface rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E6EE] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#0D6E66]" />
            <h2 className="font-display text-sm font-semibold text-[#111318]">
              Landed Unit Cost Comparison Matrix ({baseCurrency})
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#15803D] font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              Lowest MOQ-eligible landed cost highlighted per SKU
            </span>
            <button
              type="button"
              onClick={() => setAddSkuOpen((v) => !v)}
              className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-[#0D6E66]" />
              {addSkuOpen ? 'Close' : 'Add SKU'}
            </button>
          </div>
        </div>

        {addSkuOpen && (
          <form
            onSubmit={handleAddBasketSku}
            className="px-5 py-3 bg-[#F0FDFA]/50 border-b border-[#E2E6EE] flex flex-wrap items-end gap-2.5 text-xs"
          >
            <div>
              <label htmlFor="rfq-new-sku" className="block text-[11px] font-medium text-[#475569] mb-1">
                SKU Code *
              </label>
              <input
                id="rfq-new-sku"
                type="text"
                required
                placeholder="e.g. NSF-405"
                value={newSkuCode}
                onChange={(e) => setNewSkuCode(e.target.value)}
                className="w-32 px-2.5 py-1.5 font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
              />
            </div>
            <div className="flex-1 min-w-[160px]">
              <label htmlFor="rfq-new-name" className="block text-[11px] font-medium text-[#475569] mb-1">
                Product Description
              </label>
              <input
                id="rfq-new-name"
                type="text"
                placeholder="e.g. Organic Oat Barista Milk 1L"
                value={newSkuName}
                onChange={(e) => setNewSkuName(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
              />
            </div>
            <div>
              <label htmlFor="rfq-new-qty" className="block text-[11px] font-medium text-[#475569] mb-1">
                Order Qty
              </label>
              <input
                id="rfq-new-qty"
                type="number"
                min={1}
                value={newSkuQty}
                onChange={(e) => setNewSkuQty(e.target.value)}
                className="w-24 px-2.5 py-1.5 font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
              />
            </div>
            <button
              type="submit"
              className="rb-btn-primary px-3.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
            >
              Add to Basket
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E6EE] bg-[#F8F9FB] text-xs font-medium text-[#475569]">
                <th className="py-2.5 pl-5 pr-3">SKU &amp; Item</th>
                <th className="py-2.5 px-3 text-right">Order Qty</th>
                {quotes.map((q) => (
                  <th key={q.id} className="py-2.5 px-3 text-right whitespace-nowrap">
                    {q.vendorName}
                    <div className="text-[10px] font-mono text-[#475569] font-normal">
                      {q.currency} · +{q.shippingPct + q.vatOrDutyPct}% landed
                    </div>
                  </th>
                ))}
                <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">Price Spread</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F4F8] text-sm">
              {result.rows.map((row) => (
                <tr key={row.sku} className="hover:bg-[#F8F9FB]">
                  <td className="py-3 pl-5 pr-3">
                    <div className="font-mono text-xs font-semibold text-[#111318]">{row.sku}</div>
                    <div className="text-xs text-[#475569] mt-0.5">{row.name}</div>
                  </td>

                  <td className="py-3 px-3 text-right">
                    <input
                      type="number"
                      aria-label={`Order quantity for ${row.sku}`}
                      min={1}
                      step={12}
                      value={row.orderQtyUnits}
                      onChange={(e) =>
                        handleUpdateBasketQty(row.sku, parseInt(e.target.value, 10))
                      }
                      className="w-20 px-2 py-1 text-right font-mono tabular-nums text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-md text-[#111318]"
                    />
                  </td>

                  {quotes.map((q) => {
                    const cell = row.cells[q.id];
                    if (!cell) {
                      return (
                        <td
                          key={q.id}
                          className="py-3 px-3 text-right font-mono text-xs text-[#475569]"
                        >
                          No bid
                        </td>
                      );
                    }
                    return (
                      <td
                        key={q.id}
                        className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          cell.isWinner ? 'bg-[#F0FDF4]' : ''
                        }`}
                      >
                        <div
                          className={`text-xs font-semibold ${
                            cell.isWinner ? 'text-[#15803D]' : 'text-[#111318]'
                          }`}
                        >
                          {cell.isWinner ? '★ ' : ''}
                          {formatCurrencyValue(cell.landedUnitCostBase, baseCurrency)} / u
                        </div>
                        <div className="text-[11px] text-[#475569]">
                          {formatCurrencyValue(cell.extendedCostBase, baseCurrency)} total
                        </div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            cell.moqMet ? 'text-[#475569]' : 'text-[#B45309] font-semibold'
                          }`}
                        >
                          {cell.moqMet
                            ? `MOQ ${cell.moqUnits} · ${cell.leadTimeDays}d`
                            : `Below MOQ (${cell.moqUnits})`}
                        </div>
                      </td>
                    );
                  })}

                  <td className="py-3 pl-3 pr-5 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                    {row.spreadPct !== null && row.spreadPct > 0 ? (
                      <span className="text-[#BE123C] font-semibold">
                        +{row.spreadPct.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="text-[#475569]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}
    </section>
  );
}
