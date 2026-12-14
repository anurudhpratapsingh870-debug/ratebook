import { normalizeSku } from './diffEngine';
import type { InvoiceAuditHistoryRecord, InvoiceLineInput } from './invoiceGuard';
import type { SkuCrosswalkEntry, StoreProductRecord, SupplierUnitCostLookup } from './marginAndErp';
import {
  convertCurrency,
  DEFAULT_FX_TO_USD,
  snapshotToRfqVendorQuote,
  type RfqBasketRequirement,
  type RfqQuoteLine,
  type RfqVendorQuote,
  type SavedRfqScenario,
} from './rfqLeveling';
import {
  SAMPLE_INVOICE_PAYLOAD,
  SAMPLE_STORE_PRODUCTS,
  type DisputeRecord,
  type WorkspaceSettingsRecord,
} from './sampleSuiteData';
import type { ColumnMapping, DiffResult, ParsedFile } from './types';
import type { CatalogSnapshotRecord, SnapshotSkuItem, VendorRecord } from './vendorHistory';

export const LIVE_DIFF_RATECARD_ID = '__live_compare_diff__';

export interface MarginContextPayload {
  sourceType: 'live_diff' | 'vendor_history';
  sourceKey: string;
  vendorName: string;
  currency: string;
  costByNormalizedSku: Record<string, SupplierUnitCostLookup>;
  availableSupplierSkus: { sku: string; name: string; newUnitCost: number }[];
}

export interface DisputeKpiSummary {
  baseCurrency: string;
  totalRecovered: number;
  totalClaimedOpen: number;
  activeCount: number;
  pendingApprovals: number;
  hasMixedCurrencies: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Converts a live Compare DiffResult into an approved rate card snapshot
 * so buyers can immediately audit a vendor invoice against the catalog they just compared.
 * Uses the Baseline (old) catalog when available so unauthorized hikes on an invoice get caught,
 * or falls back to the Updated catalog items for newly added SKUs.
 */
export function buildRateCardSnapshotFromDiff(
  diff: DiffResult,
  supplierLabel: string,
  fileName: string,
  useBaselineAsApproved = true
): CatalogSnapshotRecord {
  const items: SnapshotSkuItem[] = [];
  const seen = new Set<string>();

  for (const row of diff.rows) {
    const chosen = useBaselineAsApproved ? row.oldItem ?? row.newItem : row.newItem ?? row.oldItem;
    if (!chosen || chosen.price === null || chosen.unitCost === null) continue;
    const normKey = normalizeSku(row.sku) || row.sku.toUpperCase();
    if (seen.has(normKey)) continue;
    seen.add(normKey);

    items.push({
      rawSku: chosen.rawSku || row.sku,
      normalizedSku: normKey,
      name: chosen.name || row.name,
      price: chosen.price,
      packQty: chosen.packQty,
      packUnit: chosen.packUnit || 'unit',
      unitCost: chosen.unitCost,
      currency: chosen.currency || diff.summary.primaryCurrency || 'USD',
    });
  }

  return {
    id: LIVE_DIFF_RATECARD_ID,
    ownerId: 'session',
    vendorId: LIVE_DIFF_RATECARD_ID,
    label: `${supplierLabel} (${useBaselineAsApproved ? 'Baseline Approved Rates' : 'Updated Catalog'})`,
    effectiveDate: new Date().toISOString().slice(0, 10),
    fileName: fileName || 'Active_Compare_Catalog.csv',
    currency: diff.summary.primaryCurrency || 'USD',
    skuCount: items.length,
    items,
  };
}

/**
 * Builds a realistic test invoice matching any vendor snapshot's actual SKUs so
 * switching suppliers in Invoices never produces false "Unlisted SKU" rows.
 */
export function buildSampleInvoiceForSnapshot(
  snapshot: CatalogSnapshotRecord,
  vendorName: string,
  liveDiff?: DiffResult | null
): {
  invoiceNumber: string;
  invoiceDate: string;
  lines: InvoiceLineInput[];
} {
  // Preserve the curated NorthStar Q3 invoice sample when NorthStar Q3 is selected
  if (
    snapshot.vendorId === SAMPLE_INVOICE_PAYLOAD.vendorId &&
    (snapshot.id === 'snap_ns_2026_q3' || snapshot.id === 'snap_ns_2026_q4')
  ) {
    return {
      invoiceNumber: SAMPLE_INVOICE_PAYLOAD.invoiceNumber,
      invoiceDate: SAMPLE_INVOICE_PAYLOAD.invoiceDate,
      lines: SAMPLE_INVOICE_PAYLOAD.lines.map((l) => ({ ...l })),
    };
  }

  const today = new Date().toISOString().slice(0, 10);
  const shortPrefix = vendorName
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 4)
    .toUpperCase() || 'SUP';

  // If we have a live diff whose new prices differ from baseline, simulate an invoice billed at the NEW (unapproved) rates!
  if (liveDiff && snapshot.id === LIVE_DIFF_RATECARD_ID) {
    const billedFromDiff: InvoiceLineInput[] = [];
    const interestingRows = liveDiff.rows
      .filter((r) => r.oldItem && r.newItem && r.newItem.price !== null)
      .slice(0, 5);

    interestingRows.forEach((row, idx) => {
      const newIt = row.newItem!;
      billedFromDiff.push({
        id: `diff_inv_${idx + 1}`,
        sku: newIt.rawSku || row.sku,
        description: newIt.name || row.name,
        qtyBilled: 8 + idx * 2,
        billedLinePrice: round2(newIt.price ?? 0),
        packQty: newIt.packQty || 1,
        packUnit: newIt.packUnit || 'unit',
      });
    });

    if (billedFromDiff.length > 0) {
      billedFromDiff.push({
        id: 'diff_inv_fee',
        sku: 'FEE-FREIGHT',
        description: 'Unapproved Fuel & Handling Surcharge',
        qtyBilled: 1,
        billedLinePrice: snapshot.currency === 'EUR' ? 54.0 : 65.0,
        packQty: 1,
        packUnit: 'fee',
        isSurcharge: true,
      });
      return {
        invoiceNumber: `INV-${shortPrefix}-9042`,
        invoiceDate: today,
        lines: billedFromDiff,
      };
    }
  }

  // Generic vendor snapshot: build realistic invoice lines from the snapshot's actual SKUs
  const sampleItems = snapshot.items.slice(0, 5);
  const lines: InvoiceLineInput[] = sampleItems.map((item, idx) => {
    let billedPrice = item.price;
    let billedPack = item.packQty;

    if (idx === 0 && item.packQty >= 8) {
      // Simulate hidden pack shrinkflation on SKU #1
      billedPack = Math.max(1, Math.round(item.packQty * 0.8));
    } else if (idx === 1 || idx === 2) {
      // Simulate +11% unauthorized price bump on SKUs #2 & #3
      billedPrice = round2(item.price * 1.11);
    } else if (idx === 4) {
      // Simulate minor credit/price drop on SKU #5
      billedPrice = round2(item.price * 0.96);
    }

    return {
      id: `auto_inv_${snapshot.id}_${idx + 1}`,
      sku: item.rawSku,
      description: item.name,
      qtyBilled: idx === 0 ? 12 : 8 + idx * 2,
      billedLinePrice: billedPrice,
      packQty: billedPack,
      packUnit: item.packUnit || 'unit',
    };
  });

  lines.push({
    id: `auto_inv_${snapshot.id}_fee`,
    sku: 'FEE-FUEL',
    description: 'Fuel & Logistics Handling Surcharge',
    qtyBilled: 1,
    billedLinePrice: snapshot.currency === 'EUR' ? 48.0 : 58.5,
    packQty: 1,
    packUnit: 'fee',
    isSurcharge: true,
  });

  return {
    invoiceNumber: `INV-${shortPrefix}-2026`,
    invoiceDate: today,
    lines,
  };
}

/**
 * Builds a clean, non-fabricated starter invoice worksheet aligned to the snapshot's actual SKUs
 * and agreed prices (0 synthetic overcharges or fake fees) when the user switches suppliers
 * without an uploaded invoice.
 */
export function buildBaselineInvoiceForSnapshot(
  snapshot: CatalogSnapshotRecord,
  vendorName: string
): {
  invoiceNumber: string;
  invoiceDate: string;
  lines: InvoiceLineInput[];
} {
  const today = new Date().toISOString().slice(0, 10);
  const shortPrefix =
    vendorName
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 4)
      .toUpperCase() || 'SUP';

  const lines: InvoiceLineInput[] = snapshot.items.slice(0, 8).map((item, idx) => ({
    id: `base_inv_${snapshot.id}_${idx + 1}`,
    sku: item.rawSku,
    description: item.name,
    qtyBilled: 10,
    billedLinePrice: item.price,
    packQty: Math.max(1, item.packQty || 1),
    packUnit: item.packUnit || 'unit',
  }));

  return {
    invoiceNumber: `INV-${shortPrefix}-${today.replace(/-/g, '').slice(2)}`,
    invoiceDate: today,
    lines,
  };
}

/**
 * Builds the Margins cost lookup context directly from a live Compare DiffResult.
 */
export function buildMarginContextFromDiff(
  diff: DiffResult,
  supplierLabel: string
): MarginContextPayload {
  const costByNormalizedSku: Record<string, SupplierUnitCostLookup> = {};
  const availableSupplierSkus: { sku: string; name: string; newUnitCost: number }[] = [];
  const currency = diff.summary.primaryCurrency || 'USD';

  for (const row of diff.rows) {
    const newCost = row.newItem?.unitCost ?? row.oldItem?.unitCost;
    const oldCost = row.oldItem?.unitCost ?? newCost;
    if (newCost === null || newCost === undefined || oldCost === null || oldCost === undefined) {
      continue;
    }
    const norm = normalizeSku(row.sku) || row.sku.toUpperCase();
    if (costByNormalizedSku[norm]) continue;

    costByNormalizedSku[norm] = {
      oldUnitCost: oldCost,
      newUnitCost: newCost,
      currency: row.currency || currency,
    };
    availableSupplierSkus.push({
      sku: row.sku,
      name: row.name,
      newUnitCost: newCost,
    });
  }

  return {
    sourceType: 'live_diff',
    sourceKey: `diff:${supplierLabel}:${availableSupplierSkus.length}:${currency}`,
    vendorName: supplierLabel,
    currency,
    costByNormalizedSku,
    availableSupplierSkus,
  };
}

/**
 * Generates realistic retail store SKUs mapped to the active supplier's actual catalog
 * whenever the current store product list doesn't overlap with the active supplier's SKUs
 * (so EuroTech EUR or user-uploaded CSVs never display $0.00 COGS).
 */
export function resolveStoreProductsForContext(
  existingProducts: StoreProductRecord[],
  context: MarginContextPayload,
  targetMarginFloorPct: number
): { products: StoreProductRecord[]; autoProjected: boolean } {
  const matchedExisting = existingProducts.filter((p) =>
    p.components.some((c) => Boolean(context.costByNormalizedSku[normalizeSku(c.supplierSku)]))
  );

  // If existing store products already cover at least 1 SKU in this supplier context, keep them!
  if (matchedExisting.length > 0) {
    return { products: existingProducts, autoProjected: false };
  }

  // Check if the curated NorthStar sample products match this context
  const matchedNorthStar = SAMPLE_STORE_PRODUCTS.filter((p) =>
    p.components.some((c) => Boolean(context.costByNormalizedSku[normalizeSku(c.supplierSku)]))
  );
  if (matchedNorthStar.length > 0) {
    return { products: SAMPLE_STORE_PRODUCTS.map((p) => ({ ...p })), autoProjected: false };
  }

  // Otherwise auto-project realistic retail SKUs from the active supplier's actual SKUs
  // Prioritize SKUs whose unit cost increased so the user immediately sees margin breaches!
  const rankedSkus = [...context.availableSupplierSkus].sort((a, b) => {
    const ca = context.costByNormalizedSku[normalizeSku(a.sku)];
    const cb = context.costByNormalizedSku[normalizeSku(b.sku)];
    const deltaA = ca && ca.oldUnitCost > 0 ? (ca.newUnitCost - ca.oldUnitCost) / ca.oldUnitCost : 0;
    const deltaB = cb && cb.oldUnitCost > 0 ? (cb.newUnitCost - cb.oldUnitCost) / cb.oldUnitCost : 0;
    return deltaB - deltaA;
  });

  const floorRatio = Math.min(0.85, Math.max(0.15, targetMarginFloorPct / 100));
  // Anchor baseline retail pricing just above the target margin floor (+2 pts) so vendor hikes visibly breach the floor
  const targetBaselineMargin = Math.min(0.88, floorRatio + 0.02);

  const projected: StoreProductRecord[] = rankedSkus.slice(0, 8).map((item, idx) => {
    const costInfo = context.costByNormalizedSku[normalizeSku(item.sku)];
    const baseCost = costInfo?.oldUnitCost || item.newUnitCost || 1;
    const suggestedBaselineRetail = Math.max(1, baseCost / (1 - targetBaselineMargin));
    // Round cleanly to .99 or .50 retail style
    const retailPrice = round2(Math.ceil(suggestedBaselineRetail * 2) / 2);

    return {
      id: `auto_store_${normalizeSku(item.sku)}_${idx}`,
      storeSku: `RTL-${item.sku.replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase()}`,
      title: item.name,
      channel: idx % 3 === 1 ? 'WooCommerce' : 'Shopify',
      retailPrice,
      monthlyUnitsSold: 120 - idx * 10 > 30 ? 120 - idx * 10 : 45,
      currency: costInfo?.currency || context.currency || 'USD',
      components: [{ supplierSku: item.sku, unitsPerRetailItem: 1 }],
    };
  });

  return { products: projected, autoProjected: true };
}

export function buildSampleBenchmarkQuotesForBasket(
  basket: RfqBasketRequirement[],
  baseCurrency: string,
  fxToUsd: Record<string, number> = DEFAULT_FX_TO_USD,
  referenceQuote?: RfqVendorQuote
): RfqVendorQuote[] {
  const altRegionalCurrency = baseCurrency === 'EUR' ? 'USD' : 'EUR';
  const altDirectCurrency = baseCurrency === 'GBP' ? 'USD' : 'GBP';
  const refMap = new Map<string, RfqQuoteLine>();
  for (const l of referenceQuote?.lines ?? []) {
    refMap.set(normalizeSku(l.sku), l);
  }

  const altRegionalLines: RfqQuoteLine[] = [];
  const altDirectLines: RfqQuoteLine[] = [];

  basket.forEach((req, idx) => {
    const refLine = refMap.get(req.normalizedSku);
    const pack = Math.max(1, refLine?.packQty ?? 1);
    const baseUnitCost =
      refLine && refLine.linePrice > 0
        ? convertCurrency(refLine.linePrice / pack, referenceQuote?.currency || baseCurrency, baseCurrency, fxToUsd)
        : 4.5;

    const altAUnit = baseUnitCost * (idx % 2 === 0 ? 0.89 : 0.97);
    const altAConv = convertCurrency(altAUnit, baseCurrency, altRegionalCurrency, fxToUsd);
    altRegionalLines.push({
      sku: req.sku,
      name: req.name,
      linePrice: round2(altAConv * pack),
      packQty: pack,
      packUnit: refLine?.packUnit || 'unit',
      moqUnits: Math.max(48, pack * 6),
      leadTimeDays: 10,
    });

    const altBUnit = baseUnitCost * (idx % 2 === 1 ? 0.87 : 0.99);
    const altBConv = convertCurrency(altBUnit, baseCurrency, altDirectCurrency, fxToUsd);
    altDirectLines.push({
      sku: req.sku,
      name: req.name,
      linePrice: round2(altBConv * pack),
      packQty: pack,
      packUnit: refLine?.packUnit || 'unit',
      moqUnits: Math.max(48, pack * 5),
      leadTimeDays: 8,
    });
  });

  return [
    {
      id: 'rfq_benchmark_alt_a',
      vendorName: `Sample Benchmark A (${altRegionalCurrency})`,
      currency: altRegionalCurrency,
      shippingPct: 4.5,
      vatOrDutyPct: 2.5,
      paymentTerms: 'Net 45',
      lines: altRegionalLines,
    },
    {
      id: 'rfq_benchmark_alt_b',
      vendorName: `Sample Benchmark B (${altDirectCurrency})`,
      currency: altDirectCurrency,
      shippingPct: 3.5,
      vatOrDutyPct: 1.5,
      paymentTerms: 'Net 15',
      lines: altDirectLines,
    },
  ];
}

/**
 * Builds an RFQ basket + incumbent supplier quote from a live Compare diff's hiked & shrunk SKUs,
 * pulling overlapping real saved workspace supplier catalogs automatically when available.
 */
export function buildRfqFromDiff(
  diff: DiffResult,
  supplierLabel: string,
  fxToUsd: Record<string, number> = DEFAULT_FX_TO_USD,
  options?: {
    savedVendors?: VendorRecord[];
    snapshotsByVendor?: Record<string, CatalogSnapshotRecord[]>;
    includeSampleBenchmarks?: boolean;
  }
): {
  sourceLabel: string;
  baseCurrency: string;
  basket: RfqBasketRequirement[];
  quotes: RfqVendorQuote[];
} {
  const currency = diff.summary.primaryCurrency || 'USD';
  const prioritized = diff.rows
    .filter((r) => r.newItem && r.newItem.price !== null && r.newItem.unitCost !== null)
    .sort((a, b) => (b.unitCostDeltaPct ?? -999) - (a.unitCostDeltaPct ?? -999))
    .slice(0, 6);

  const basket: RfqBasketRequirement[] = [];
  const incumbentLines: RfqQuoteLine[] = [];

  for (const row of prioritized) {
    const newIt = row.newItem!;
    const norm = normalizeSku(row.sku) || row.sku.toUpperCase();
    const pack = Math.max(1, newIt.packQty || 1);
    const orderQtyUnits = Math.max(60, pack * 12);

    basket.push({
      sku: row.sku,
      normalizedSku: norm,
      name: row.name,
      orderQtyUnits,
    });

    incumbentLines.push({
      sku: row.sku,
      name: row.name,
      linePrice: round2(newIt.price ?? 0),
      packQty: pack,
      packUnit: newIt.packUnit || 'unit',
      moqUnits: Math.max(24, pack * 4),
      leadTimeDays: 5,
    });
  }

  const incumbentQuote: RfqVendorQuote = {
    id: 'rfq_incumbent_diff',
    vendorName: `${supplierLabel} (Current Quote)`,
    currency,
    shippingPct: 2.0,
    vatOrDutyPct: 0,
    paymentTerms: 'Net 30',
    lines: incumbentLines,
  };

  const quotes: RfqVendorQuote[] = [incumbentQuote];

  // Pull real overlapping supplier catalogs saved in the workspace
  if (options?.savedVendors && options?.snapshotsByVendor) {
    const basketNorms = new Set(basket.map((b) => b.normalizedSku));
    for (const vendor of options.savedVendors) {
      if (vendor.name.toLowerCase() === supplierLabel.toLowerCase()) continue;
      const snaps = options.snapshotsByVendor[vendor.id] ?? [];
      const latestSnap = snaps[snaps.length - 1];
      if (!latestSnap) continue;
      const hasOverlap = latestSnap.items.some((item) =>
        basketNorms.has(item.normalizedSku || normalizeSku(item.rawSku))
      );
      if (hasOverlap) {
        quotes.push(snapshotToRfqVendorQuote(vendor, latestSnap));
      }
    }
  }

  if (options?.includeSampleBenchmarks !== false) {
    quotes.push(...buildSampleBenchmarkQuotesForBasket(basket, currency, fxToUsd, incumbentQuote));
  }

  return {
    sourceLabel: `Benchmarked ${basket.length} SKUs from ${supplierLabel}`,
    baseCurrency: currency,
    basket,
    quotes,
  };
}

/**
 * Computes Dispute KPI totals normalized cleanly into the workspace's base currency
 * using DEFAULT_FX_TO_USD so mixed USD + EUR cases never add raw mismatched numbers.
 */
export function computeDisputeKpisInBaseCurrency(
  disputes: DisputeRecord[],
  baseCurrency = 'USD',
  fxToUsd: Record<string, number> = DEFAULT_FX_TO_USD
): DisputeKpiSummary {
  let totalRecovered = 0;
  let totalClaimedOpen = 0;
  let activeCount = 0;
  let pendingApprovals = 0;
  const seenCurrencies = new Set<string>();

  for (const d of disputes) {
    const cur = (d.currency || 'USD').toUpperCase();
    seenCurrencies.add(cur);

    totalRecovered += convertCurrency(d.recoveredAmount, cur, baseCurrency, fxToUsd);

    if (d.status === 'draft' || d.status === 'sent' || d.status === 'countered') {
      activeCount++;
      const openNative = Math.max(0, d.claimedAmount - d.recoveredAmount);
      totalClaimedOpen += convertCurrency(openNative, cur, baseCurrency, fxToUsd);
    }

    if (d.approvalStatus === 'pending') {
      pendingApprovals++;
    }
  }

  return {
    baseCurrency: baseCurrency.toUpperCase(),
    totalRecovered: round2(totalRecovered),
    totalClaimedOpen: round2(totalClaimedOpen),
    activeCount,
    pendingApprovals,
    hasMixedCurrencies: seenCurrencies.size > 1,
  };
}

// ---------------------------------------------------------------------------
// Guest Browser Persistence (localStorage) so signed-out sessions survive reload
// ---------------------------------------------------------------------------

const GUEST_STORAGE_KEY = 'ratebook_guest_pipeline_v1';
const COMPARE_SESSION_KEY = 'ratebook_active_compare_v1';

export interface PersistedCompareSession {
  oldFile: ParsedFile | null;
  newFile: ParsedFile | null;
  oldMapping: ColumnMapping;
  newMapping: ColumnMapping;
  activeCompareVendorId: string | null;
  confirmedFuzzyMatches: Record<string, string>;
  dismissedFuzzyPairs: string[];
  normalizeDiffCurrency: string;
}

function compactParsedFileForStorage(file: ParsedFile | null): ParsedFile | null {
  if (!file) return null;
  return {
    id: file.id,
    fileName: file.fileName,
    fileSize: file.fileSize,
    sourceType: file.sourceType,
    sheets: file.sheets.slice(0, 3).map((s) => ({
      name: s.name,
      score: s.score,
      rows: s.rows.slice(0, 1500),
    })),
    activeSheetIndex: file.activeSheetIndex,
    headerRowIndex: file.headerRowIndex,
    detectedCurrency: file.detectedCurrency,
    needsAiPdfFallback: file.needsAiPdfFallback,
    aiNote: file.aiNote,
    extractionDiagnostics: file.extractionDiagnostics,
  };
}

export function saveCompareSession(session: PersistedCompareSession): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session.oldFile && !session.newFile) {
      window.localStorage.removeItem(COMPARE_SESSION_KEY);
      return;
    }
    const payload: PersistedCompareSession = {
      ...session,
      oldFile: compactParsedFileForStorage(session.oldFile),
      newFile: compactParsedFileForStorage(session.newFile),
    };
    window.localStorage.setItem(COMPARE_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function loadCompareSession(): PersistedCompareSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(COMPARE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as PersistedCompareSession;
  } catch {
    return null;
  }
}

export function clearCompareSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(COMPARE_SESSION_KEY);
  } catch {
    // Ignore
  }
}

export interface PersistedInvoiceDraft {
  vendorId: string;
  rateCardId: string;
  invoiceNumber: string;
  invoiceDate: string;
  lines: InvoiceLineInput[];
}

export interface PersistedGuestWorkspace {
  cleanWorkspace?: boolean;
  vendors: VendorRecord[];
  selectedVendorId: string | null;
  snapshotsByVendor: Record<string, CatalogSnapshotRecord[]>;
  volumesByVendor: Record<string, Record<string, number>>;
  disputes: DisputeRecord[];
  workspaceSettings: WorkspaceSettingsRecord;
  rfqBasket: RfqBasketRequirement[];
  rfqQuotes: RfqVendorQuote[];
  rfqSourceLabel: string | null;
  savedRfqScenarios?: SavedRfqScenario[];
  storeProducts: StoreProductRecord[];
  storeProductsByContext?: Record<string, StoreProductRecord[]>;
  skuCrosswalk?: SkuCrosswalkEntry[];
  invoiceDraft?: PersistedInvoiceDraft | null;
  invoiceAuditHistory?: InvoiceAuditHistoryRecord[];
}

export function buildDisputesRecoveryCsv(disputes: DisputeRecord[]): string {
  const safeCell = (raw: string | number | null | undefined): string => {
    const str = String(raw ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return /[",\n\r]/.test(neutralized)
      ? `"${neutralized.replace(/"/g, '""')}"`
      : neutralized;
  };
  const headers = [
    'Case ID',
    'Vendor',
    'Type',
    'Reference',
    'Currency',
    'Claimed Amount',
    'Recovered Amount',
    'Open Balance',
    'Negotiation Status',
    'Buyer Sign-Off',
    'Updated Date',
    'Notes',
  ];
  const rows = disputes.map((d) => {
    const openBalance =
      d.status === 'resolved' || d.status === 'rejected'
        ? 0
        : Math.max(0, round2(d.claimedAmount - d.recoveredAmount));
    return [
      safeCell(d.id),
      safeCell(d.vendorName),
      safeCell(d.type),
      safeCell(d.referenceLabel),
      safeCell(d.currency),
      safeCell(d.claimedAmount.toFixed(2)),
      safeCell(d.recoveredAmount.toFixed(2)),
      safeCell(openBalance.toFixed(2)),
      safeCell(d.status),
      safeCell(d.approvalStatus),
      safeCell(d.updatedAtIso),
      safeCell(d.counterOfferNote),
    ].join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

export function loadGuestWorkspace(): Partial<PersistedGuestWorkspace> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Partial<PersistedGuestWorkspace>;
  } catch {
    return null;
  }
}

export function saveGuestWorkspace(payload: PersistedGuestWorkspace): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearGuestWorkspace(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(GUEST_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
