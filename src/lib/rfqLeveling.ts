import { escapeCsvCell, normalizeSku } from './diffEngine';
import type { CatalogSnapshotRecord, VendorRecord } from './vendorHistory';

export const DEFAULT_FX_TO_USD: Record<string, number> = {
  USD: 1.0,
  EUR: 1.09,
  GBP: 1.28,
  CAD: 0.73,
  AUD: 0.66,
  INR: 0.012,
  CNY: 0.14,
};

export interface RfqQuoteLine {
  sku: string;
  name: string;
  linePrice: number;
  packQty: number;
  packUnit: string;
  moqUnits: number;
  leadTimeDays: number;
}

export interface RfqVendorQuote {
  id: string;
  vendorName: string;
  currency: string;
  shippingPct: number; // e.g., 4 means +4% landed freight
  vatOrDutyPct: number; // e.g., 5 means +5% import duty / non-recoverable VAT
  paymentTerms: string;
  lines: RfqQuoteLine[];
}

export interface SavedRfqScenario {
  id: string;
  name: string;
  createdAtIso: string;
  baseCurrency: string;
  sourceLabel: string | null;
  basket: RfqBasketRequirement[];
  quotes: RfqVendorQuote[];
}

export interface RfqBasketRequirement {
  sku: string;
  normalizedSku: string;
  name: string;
  orderQtyUnits: number;
}

export interface RfqVendorCell {
  vendorId: string;
  vendorName: string;
  originalCurrency: string;
  originalUnitCost: number;
  landedUnitCostBase: number;
  extendedCostBase: number;
  moqUnits: number;
  moqMet: boolean;
  leadTimeDays: number;
  isWinner: boolean;
}

export interface RfqComparisonRow {
  sku: string;
  normalizedSku: string;
  name: string;
  orderQtyUnits: number;
  cells: Record<string, RfqVendorCell | null>;
  winningVendorId: string | null;
  winningVendorName: string | null;
  winningLandedUnitCost: number | null;
  winningExtendedCost: number | null;
  highestLandedUnitCost: number | null;
  spreadPct: number | null;
}

export interface RfqVendorTotals {
  vendorId: string;
  vendorName: string;
  currency: string;
  coveredSkuCount: number;
  totalBasketSkus: number;
  fullBasketCostBase: number | null;
  moqUpliftCount?: number;
  wonSkuCount: number;
  splitOrderAllocationBase: number;
}

export interface RfqLevelingResult {
  baseCurrency: string;
  rows: RfqComparisonRow[];
  vendorTotals: RfqVendorTotals[];
  optimalSplitTotalBase: number;
  bestSingleVendorName: string | null;
  bestSingleVendorTotalBase: number | null;
  splitSavingsBase: number;
  splitSavingsPct: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function convertCurrency(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  fxToUsd: Record<string, number> = DEFAULT_FX_TO_USD
): number {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return amount;
  const fromRate = fxToUsd[from] ?? 1;
  const toRate = fxToUsd[to] ?? 1;
  const usdValue = amount * fromRate;
  return usdValue / toRate;
}

export function levelRfqQuotes(input: {
  quotes: RfqVendorQuote[];
  basket: RfqBasketRequirement[];
  baseCurrency: string;
  fxToUsd?: Record<string, number>;
}): RfqLevelingResult {
  const fx = input.fxToUsd ?? DEFAULT_FX_TO_USD;
  const baseCurrency = input.baseCurrency.toUpperCase();

  // Index each quote's lines by normalizedSku
  const quoteLineIndex = new Map<string, Map<string, RfqQuoteLine>>();
  for (const q of input.quotes) {
    const map = new Map<string, RfqQuoteLine>();
    for (const line of q.lines) {
      const key = normalizeSku(line.sku);
      if (key && !map.has(key)) map.set(key, line);
    }
    quoteLineIndex.set(q.id, map);
  }

  const rows: RfqComparisonRow[] = [];
  const splitTotalsByVendor = new Map<string, { wonCount: number; cost: number }>();
  const singleTotalsByVendor = new Map<string, { coveredCount: number; moqUpliftCount: number; cost: number }>();

  for (const q of input.quotes) {
    splitTotalsByVendor.set(q.id, { wonCount: 0, cost: 0 });
    singleTotalsByVendor.set(q.id, { coveredCount: 0, moqUpliftCount: 0, cost: 0 });
  }

  for (const req of input.basket) {
    const normKey = req.normalizedSku || normalizeSku(req.sku);
    const cells: Record<string, RfqVendorCell | null> = {};
    const candidates: RfqVendorCell[] = [];

    for (const q of input.quotes) {
      const line = quoteLineIndex.get(q.id)?.get(normKey);
      if (!line) {
        cells[q.id] = null;
        continue;
      }

      const pack = Math.max(1, line.packQty || 1);
      const originalUnitCost = round4(line.linePrice / pack);
      const rawUnitBase = convertCurrency(originalUnitCost, q.currency, baseCurrency, fx);
      const landedMultiplier = 1 + (Math.max(0, q.shippingPct) + Math.max(0, q.vatOrDutyPct)) / 100;
      const landedUnitCostBase = round4(rawUnitBase * landedMultiplier);
      const moqMet = req.orderQtyUnits >= (line.moqUnits || 0);
      const effectiveOrderQty = Math.max(req.orderQtyUnits, line.moqUnits || 0);
      const extendedCostBase = round2(landedUnitCostBase * req.orderQtyUnits);
      const moqAdjustedExtendedBase = round2(landedUnitCostBase * effectiveOrderQty);

      const cell: RfqVendorCell = {
        vendorId: q.id,
        vendorName: q.vendorName,
        originalCurrency: q.currency,
        originalUnitCost,
        landedUnitCostBase,
        extendedCostBase,
        moqUnits: line.moqUnits,
        moqMet,
        leadTimeDays: line.leadTimeDays,
        isWinner: false,
      };
      cells[q.id] = cell;
      candidates.push(cell);

      // Include every quoted SKU in full-basket evaluation, uplifting order qty to MOQ when needed
      const single = singleTotalsByVendor.get(q.id)!;
      single.coveredCount++;
      if (!moqMet) single.moqUpliftCount++;
      single.cost = round2(single.cost + moqAdjustedExtendedBase);
    }

    // Choose lowest landed unit cost among MOQ-eligible vendors (fallback to cheapest overall if none meet MOQ)
    const eligible = candidates.filter((c) => c.moqMet);
    const pool = eligible.length > 0 ? eligible : candidates;
    let winner: RfqVendorCell | null = null;
    let highest: RfqVendorCell | null = null;

    for (const c of pool) {
      if (!winner || c.landedUnitCostBase < winner.landedUnitCostBase) {
        winner = c;
      }
      if (!highest || c.landedUnitCostBase > highest.landedUnitCostBase) {
        highest = c;
      }
    }

    if (winner) {
      winner.isWinner = true;
      const splitEntry = splitTotalsByVendor.get(winner.vendorId)!;
      splitEntry.wonCount++;
      splitEntry.cost = round2(splitEntry.cost + winner.extendedCostBase);
    }

    const spreadPct =
      winner && highest && winner.landedUnitCostBase > 0
        ? round2(
            ((highest.landedUnitCostBase - winner.landedUnitCostBase) /
              winner.landedUnitCostBase) *
              100
          )
        : null;

    rows.push({
      sku: req.sku,
      normalizedSku: normKey,
      name: req.name,
      orderQtyUnits: req.orderQtyUnits,
      cells,
      winningVendorId: winner?.vendorId ?? null,
      winningVendorName: winner?.vendorName ?? null,
      winningLandedUnitCost: winner?.landedUnitCostBase ?? null,
      winningExtendedCost: winner?.extendedCostBase ?? null,
      highestLandedUnitCost: highest?.landedUnitCostBase ?? null,
      spreadPct,
    });
  }

  const totalBasketSkus = input.basket.length;
  const vendorTotals: RfqVendorTotals[] = input.quotes.map((q) => {
    const single = singleTotalsByVendor.get(q.id)!;
    const split = splitTotalsByVendor.get(q.id)!;
    return {
      vendorId: q.id,
      vendorName: q.vendorName,
      currency: q.currency,
      coveredSkuCount: single.coveredCount,
      totalBasketSkus,
      fullBasketCostBase: single.coveredCount === totalBasketSkus ? single.cost : null,
      moqUpliftCount: single.moqUpliftCount,
      wonSkuCount: split.wonCount,
      splitOrderAllocationBase: split.cost,
    };
  });

  const optimalSplitTotalBase = round2(
    rows.reduce((acc, r) => acc + (r.winningExtendedCost ?? 0), 0)
  );

  const fullCoverVendors = vendorTotals.filter((v) => v.fullBasketCostBase !== null);
  let bestSingle: RfqVendorTotals | null = null;
  for (const v of fullCoverVendors) {
    if (!bestSingle || (v.fullBasketCostBase ?? Infinity) < (bestSingle.fullBasketCostBase ?? Infinity)) {
      bestSingle = v;
    }
  }

  const bestSingleVendorTotalBase = bestSingle?.fullBasketCostBase ?? null;
  const splitSavingsBase =
    bestSingleVendorTotalBase !== null
      ? round2(Math.max(0, bestSingleVendorTotalBase - optimalSplitTotalBase))
      : 0;
  const splitSavingsPct =
    bestSingleVendorTotalBase && bestSingleVendorTotalBase > 0
      ? round2((splitSavingsBase / bestSingleVendorTotalBase) * 100)
      : 0;

  return {
    baseCurrency,
    rows,
    vendorTotals,
    optimalSplitTotalBase,
    bestSingleVendorName: bestSingle?.vendorName ?? null,
    bestSingleVendorTotalBase,
    splitSavingsBase,
    splitSavingsPct,
  };
}

export function snapshotToRfqVendorQuote(
  vendor: VendorRecord,
  snapshot: CatalogSnapshotRecord,
  options?: {
    shippingPct?: number;
    vatOrDutyPct?: number;
    paymentTerms?: string;
    leadTimeDays?: number;
  }
): RfqVendorQuote {
  return {
    id: `rfq_vendor_${vendor.id}`,
    vendorName: `${vendor.name} (${snapshot.label})`,
    currency: snapshot.currency || vendor.currency || 'USD',
    shippingPct: options?.shippingPct ?? 0,
    vatOrDutyPct: options?.vatOrDutyPct ?? 0,
    paymentTerms: options?.paymentTerms ?? 'Net 30',
    lines: snapshot.items.map((item) => ({
      sku: item.rawSku,
      name: item.name,
      linePrice: item.price,
      packQty: Math.max(1, item.packQty || 1),
      packUnit: item.packUnit || 'unit',
      moqUnits: Math.max(1, item.packQty || 1),
      leadTimeDays: options?.leadTimeDays ?? 7,
    })),
  };
}

export function generateVendorPoCsv(
  vendorName: string,
  result: RfqLevelingResult,
  vendorId: string
): string {
  const winningRows = result.rows.filter((r) => r.winningVendorId === vendorId);
  const header = [
    'Vendor',
    'SKU',
    'Product Name',
    'Order Qty (Units)',
    `Landed Unit Cost (${result.baseCurrency})`,
    `Extended Total (${result.baseCurrency})`,
    'Lead Time (Days)',
  ].map(escapeCsvCell);

  const lines = winningRows.map((r) => {
    const cell = r.cells[vendorId];
    return [
      vendorName,
      r.sku,
      r.name,
      r.orderQtyUnits,
      (cell?.landedUnitCostBase ?? 0).toFixed(4),
      (cell?.extendedCostBase ?? 0).toFixed(2),
      cell?.leadTimeDays ?? '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [header.join(','), ...lines].join('\n');
}
