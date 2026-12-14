import { normalizeSku } from './diffEngine';
import { DEFAULT_FX_TO_USD } from './rfqLeveling';
import type { CatalogSnapshotRecord, SkuHistorySummary, VendorRecord } from './vendorHistory';

export type BenchmarkVertical =
  | 'foodservice'
  | 'wholesale_distribution'
  | 'retail_cpg'
  | 'manufacturing';

export type BenchmarkRegion = 'us_northeast' | 'us_midwest' | 'us_west' | 'us_south' | 'eu_uk' | 'global';

export const BENCHMARK_VERTICALS: { id: BenchmarkVertical; label: string }[] = [
  { id: 'foodservice', label: 'Hospitality & Foodservice' },
  { id: 'wholesale_distribution', label: 'Wholesale & Distribution' },
  { id: 'retail_cpg', label: 'Retail & CPG Product Brands' },
  { id: 'manufacturing', label: 'Light Manufacturing & Assembly' },
];

export const BENCHMARK_REGIONS: { id: BenchmarkRegion; label: string }[] = [
  { id: 'us_northeast', label: 'US Northeast' },
  { id: 'us_midwest', label: 'US Midwest' },
  { id: 'us_west', label: 'US West' },
  { id: 'us_south', label: 'US South' },
  { id: 'eu_uk', label: 'Europe & UK' },
  { id: 'global', label: 'Global / Multi-Region' },
];

export const MIN_COHORT_BUYERS = 25;

export interface AnonymizedBenchmarkContribution {
  id: string;
  ownerId: string; // Owner UID strictly for opt-out/deletion enforcement; never shown in UI
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  distributorKey: string;
  canonicalSkuKey: string;
  normalizedUnit: string;
  effectiveUnitPriceUsd: number;
  observedMonth: string; // YYYY-MM
  updatedAtIso: string;
}

export interface SkuPeerBenchmarkResult {
  normalizedSku: string;
  rawSku: string;
  name: string;
  normalizedUnit: string;
  userUnitPriceUsd: number;
  cohortMode: 'live_pool' | 'cohort_building';
  contributorCount: number;
  minCohortRequired: number;
  p25UnitPriceUsd: number | null;
  medianUnitPriceUsd: number | null;
  p75UnitPriceUsd: number | null;
  deltaVsMedianPct: number | null;
  estimatedAnnualUpsideUsd: number;
  positionLabel: 'Below Market' | 'At Market' | 'Above Median' | 'Cohort Building';
}

export interface BenchmarkPoolSummary {
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  distributorKey: string;
  distinctContributors: number;
  minCohortRequired: number;
  cohortUnlocked: boolean;
  rows: SkuPeerBenchmarkResult[];
  totalAnnualRenegotiationUpsideUsd: number;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function normalizeDistributorKey(vendorName: string): string {
  const cleaned = vendorName
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|gmbh|corp|co|company|wholesale|distribution|foods|specialty)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'general_distributor';
}

export function anonymizeVendorSnapshotForBenchmark(params: {
  ownerId: string;
  vendor: Pick<VendorRecord, 'name'>;
  snapshot: CatalogSnapshotRecord;
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  fxRatesToUsd?: Record<string, number>;
}): AnonymizedBenchmarkContribution[] {
  const distributorKey = normalizeDistributorKey(params.vendor.name);
  const currency = (params.snapshot.currency || 'USD').toUpperCase();
  const fxRate = params.fxRatesToUsd?.[currency] ?? DEFAULT_FX_TO_USD[currency] ?? 1;
  const observedMonth = (params.snapshot.effectiveDate || new Date().toISOString().slice(0, 10)).slice(0, 7);
  const nowIso = new Date().toISOString().slice(0, 10);

  const out: AnonymizedBenchmarkContribution[] = [];
  for (const item of params.snapshot.items.slice(0, 150)) {
    if (!Number.isFinite(item.unitCost) || item.unitCost <= 0) continue;
    const canonicalSkuKey = normalizeSku(item.normalizedSku || item.rawSku).slice(0, 64);
    if (!canonicalSkuKey) continue;
    const effectiveUnitPriceUsd = round4(item.unitCost * fxRate);
    if (effectiveUnitPriceUsd <= 0 || effectiveUnitPriceUsd > 1_000_000) continue;

    // Deterministic doc ID per (owner, distributor, sku, month) to avoid duplicate inflation
    const safeOwnerSuffix = params.ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
    const id = `bm_${safeOwnerSuffix}_${distributorKey.slice(0, 20)}_${canonicalSkuKey.slice(0, 28)}_${observedMonth.replace('-', '')}`;

    out.push({
      id,
      ownerId: params.ownerId,
      vertical: params.vertical,
      region: params.region,
      distributorKey,
      canonicalSkuKey,
      normalizedUnit: (item.packUnit || 'unit').toLowerCase().slice(0, 24),
      effectiveUnitPriceUsd,
      observedMonth,
      updatedAtIso: nowIso,
    });
  }

  return out;
}

export function computePercentile(sortedValues: number[], percentile: number): number | null {
  if (sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return sortedValues[0];
  const idx = (percentile / 100) * (sortedValues.length - 1);
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  if (lower === upper) return sortedValues[lower];
  const weight = idx - lower;
  return round4(sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight);
}

export function computeSkuPeerBenchmarks(params: {
  vendor: Pick<VendorRecord, 'name' | 'currency'>;
  skuHistories: SkuHistorySummary[];
  volumesBySku: Record<string, number>;
  poolContributions: AnonymizedBenchmarkContribution[];
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  fxRatesToUsd?: Record<string, number>;
  minCohortRequired?: number;
}): BenchmarkPoolSummary {
  const distributorKey = normalizeDistributorKey(params.vendor.name);
  const minCohort = params.minCohortRequired ?? MIN_COHORT_BUYERS;
  const currency = (params.vendor.currency || 'USD').toUpperCase();
  const fxRate = params.fxRatesToUsd?.[currency] ?? DEFAULT_FX_TO_USD[currency] ?? 1;

  // Filter pool rows to matching vertical + distributor (or matching vertical when distributor pool is sparse)
  const matchingPool = params.poolContributions.filter(
    (row) => row.vertical === params.vertical && row.distributorKey === distributorKey
  );

  const distinctOwners = new Set(matchingPool.map((r) => r.ownerId));
  const bySku = new Map<string, AnonymizedBenchmarkContribution[]>();
  for (const row of matchingPool) {
    const existing = bySku.get(row.canonicalSkuKey) ?? [];
    existing.push(row);
    bySku.set(row.canonicalSkuKey, existing);
  }

  const rows: SkuPeerBenchmarkResult[] = params.skuHistories.map((sku) => {
    const userUnitPriceUsd = round4(sku.latestUnitCost * fxRate);
    const key = normalizeSku(sku.normalizedSku || sku.rawSku);
    const peerEntries = bySku.get(key) ?? [];
    const peerDistinctCount = new Set(peerEntries.map((p) => p.ownerId)).size;
    const monthlyQty = Math.max(0, Number(params.volumesBySku[sku.normalizedSku] ?? 0));

    if (peerDistinctCount >= minCohort) {
      const sortedPrices = peerEntries
        .map((p) => p.effectiveUnitPriceUsd)
        .filter((v) => Number.isFinite(v) && v > 0)
        .sort((a, b) => a - b);

      const p25 = computePercentile(sortedPrices, 25);
      const median = computePercentile(sortedPrices, 50);
      const p75 = computePercentile(sortedPrices, 75);
      const deltaVsMedianPct =
        median && median > 0 ? round2(((userUnitPriceUsd - median) / median) * 100) : null;

      const annualUpside =
        p25 && userUnitPriceUsd > p25 && monthlyQty > 0
          ? round2((userUnitPriceUsd - p25) * monthlyQty * 12)
          : 0;

      const positionLabel: SkuPeerBenchmarkResult['positionLabel'] =
        deltaVsMedianPct === null
          ? 'At Market'
          : deltaVsMedianPct > 3
            ? 'Above Median'
            : deltaVsMedianPct < -3
              ? 'Below Market'
              : 'At Market';

      return {
        normalizedSku: sku.normalizedSku,
        rawSku: sku.rawSku,
        name: sku.name,
        normalizedUnit: sku.packUnit || 'unit',
        userUnitPriceUsd,
        cohortMode: 'live_pool',
        contributorCount: peerDistinctCount,
        minCohortRequired: minCohort,
        p25UnitPriceUsd: p25,
        medianUnitPriceUsd: median,
        p75UnitPriceUsd: p75,
        deltaVsMedianPct,
        estimatedAnnualUpsideUsd: annualUpside,
        positionLabel,
      };
    }

    return {
      normalizedSku: sku.normalizedSku,
      rawSku: sku.rawSku,
      name: sku.name,
      normalizedUnit: sku.packUnit || 'unit',
      userUnitPriceUsd,
      cohortMode: 'cohort_building',
      contributorCount: peerDistinctCount,
      minCohortRequired: minCohort,
      p25UnitPriceUsd: null,
      medianUnitPriceUsd: null,
      p75UnitPriceUsd: null,
      deltaVsMedianPct: null,
      estimatedAnnualUpsideUsd: 0,
      positionLabel: 'Cohort Building',
    };
  });

  const totalAnnualRenegotiationUpsideUsd = round2(
    rows.reduce((acc, r) => acc + r.estimatedAnnualUpsideUsd, 0)
  );

  return {
    vertical: params.vertical,
    region: params.region,
    distributorKey,
    distinctContributors: distinctOwners.size,
    minCohortRequired: minCohort,
    cohortUnlocked: distinctOwners.size >= minCohort,
    rows,
    totalAnnualRenegotiationUpsideUsd,
  };
}
