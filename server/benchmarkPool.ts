import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  computePercentile,
  MIN_COHORT_BUYERS,
  normalizeDistributorKey,
  type BenchmarkRegion,
  type BenchmarkVertical,
  type SkuPeerBenchmarkResult,
} from '../src/lib/benchmarkEngine';
import { normalizeSku } from '../src/lib/diffEngine';

export interface ServerBenchmarkSignal {
  id: string;
  contributorHash: string;
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  distributorKey: string;
  canonicalSkuKey: string;
  normalizedUnit: string;
  effectiveUnitPriceUsd: number;
  observedMonth: string;
  updatedAtIso: string;
}

export interface ServerBenchmarkContributionInput {
  distributorName: string;
  canonicalSkuKey: string;
  normalizedUnit: string;
  effectiveUnitPriceUsd: number;
  observedMonth: string;
}

export interface ServerBenchmarkSkuQueryInput {
  normalizedSku: string;
  rawSku: string;
  name: string;
  normalizedUnit: string;
  userUnitPriceUsd: number;
  monthlyQty: number;
}

export interface AggregatedPeerBenchmarkResponse {
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  distributorKey: string;
  distinctContributors: number;
  minCohortRequired: number;
  cohortUnlocked: boolean;
  rows: SkuPeerBenchmarkResult[];
  totalAnnualRenegotiationUpsideUsd: number;
}

const DEFAULT_POOL_FILE = path.join(process.cwd(), '.ratebook-benchmarks.json');
const MAX_STORED_SIGNALS = 10_000;

const VALID_VERTICALS = new Set<BenchmarkVertical>([
  'foodservice',
  'wholesale_distribution',
  'retail_cpg',
  'manufacturing',
]);

const VALID_REGIONS = new Set<BenchmarkRegion>([
  'us_northeast',
  'us_midwest',
  'us_west',
  'us_south',
  'eu_uk',
  'global',
]);

const gPool = globalThis as typeof globalThis & {
  __ratebookBenchmarkSignals?: Map<string, ServerBenchmarkSignal>;
  __ratebookBenchmarkLock?: Promise<void>;
};

if (!gPool.__ratebookBenchmarkSignals) {
  gPool.__ratebookBenchmarkSignals = new Map<string, ServerBenchmarkSignal>();
}
if (!gPool.__ratebookBenchmarkLock) {
  gPool.__ratebookBenchmarkLock = Promise.resolve();
}

function withPoolLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = (gPool.__ratebookBenchmarkLock ?? Promise.resolve()).then(fn, fn);
  gPool.__ratebookBenchmarkLock = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function isValidBenchmarkVertical(val: unknown): val is BenchmarkVertical {
  return typeof val === 'string' && VALID_VERTICALS.has(val as BenchmarkVertical);
}

export function isValidBenchmarkRegion(val: unknown): val is BenchmarkRegion {
  return typeof val === 'string' && VALID_REGIONS.has(val as BenchmarkRegion);
}

export function hashContributorId(uid: string, hmacKey: Buffer): string {
  return crypto.createHmac('sha256', hmacKey).update(`bm_uid:${uid}`).digest('hex').slice(0, 32);
}

async function loadPoolFromDisk(storeFile = DEFAULT_POOL_FILE): Promise<Map<string, ServerBenchmarkSignal>> {
  const map = gPool.__ratebookBenchmarkSignals!;
  if (storeFile === DEFAULT_POOL_FILE && map.size > 0) {
    return map;
  }
  const target = storeFile === DEFAULT_POOL_FILE ? map : new Map<string, ServerBenchmarkSignal>();
  try {
    const raw = await fs.readFile(storeFile, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as ServerBenchmarkSignal).id === 'string' &&
          typeof (item as ServerBenchmarkSignal).contributorHash === 'string' &&
          typeof (item as ServerBenchmarkSignal).effectiveUnitPriceUsd === 'number'
        ) {
          target.set((item as ServerBenchmarkSignal).id, item as ServerBenchmarkSignal);
        }
      }
    }
  } catch {
    // Store not created yet
  }
  return target;
}

async function savePoolToDisk(
  signals: Map<string, ServerBenchmarkSignal>,
  storeFile = DEFAULT_POOL_FILE
): Promise<void> {
  const entries = Array.from(signals.values()).slice(-MAX_STORED_SIGNALS);
  if (signals.size > MAX_STORED_SIGNALS) {
    signals.clear();
    for (const entry of entries) {
      signals.set(entry.id, entry);
    }
  }
  try {
    await fs.writeFile(storeFile, JSON.stringify(entries), { mode: 0o600, encoding: 'utf8' });
  } catch {
    // Non-fatal fallback on read-only FS
  }
}

export async function contributeToBenchmarkPool(params: {
  contributorHash: string;
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  items: ServerBenchmarkContributionInput[];
  storeFile?: string;
}): Promise<{ contributedCount: number }> {
  const storeFile = params.storeFile ?? DEFAULT_POOL_FILE;
  const nowIso = new Date().toISOString().slice(0, 10);

  return withPoolLock(async () => {
    const signals = await loadPoolFromDisk(storeFile);
    let contributedCount = 0;

    for (const rawItem of params.items.slice(0, 200)) {
      const distributorKey = normalizeDistributorKey(rawItem.distributorName || 'general');
      const canonicalSkuKey = normalizeSku(rawItem.canonicalSkuKey || '').slice(0, 64);
      const price = Number(rawItem.effectiveUnitPriceUsd);
      if (!canonicalSkuKey || !Number.isFinite(price) || price <= 0 || price > 1_000_000) {
        continue;
      }
      const observedMonth = /^\d{4}-\d{2}$/.test(rawItem.observedMonth)
        ? rawItem.observedMonth
        : nowIso.slice(0, 7);
      const normalizedUnit =
        String(rawItem.normalizedUnit || 'unit')
          .toLowerCase()
          .replace(/[^a-z0-9_/-]/g, '')
          .slice(0, 24) || 'unit';

      const id = `${params.contributorHash}_${distributorKey.slice(0, 24)}_${canonicalSkuKey.slice(0, 28)}_${observedMonth.replace('-', '')}`;
      signals.set(id, {
        id,
        contributorHash: params.contributorHash,
        vertical: params.vertical,
        region: params.region,
        distributorKey,
        canonicalSkuKey,
        normalizedUnit,
        effectiveUnitPriceUsd: round4(price),
        observedMonth,
        updatedAtIso: nowIso,
      });
      contributedCount += 1;
    }

    await savePoolToDisk(signals, storeFile);
    return { contributedCount };
  });
}

export async function purgeFromBenchmarkPool(
  contributorHash: string,
  storeFile = DEFAULT_POOL_FILE
): Promise<{ purgedCount: number }> {
  return withPoolLock(async () => {
    const signals = await loadPoolFromDisk(storeFile);
    let purgedCount = 0;
    for (const [id, entry] of signals.entries()) {
      if (entry.contributorHash === contributorHash) {
        signals.delete(id);
        purgedCount += 1;
      }
    }
    await savePoolToDisk(signals, storeFile);
    return { purgedCount };
  });
}

export async function queryAggregatedPeerBenchmarks(params: {
  contributorHash: string;
  vertical: BenchmarkVertical;
  region: BenchmarkRegion;
  vendorName: string;
  skus: ServerBenchmarkSkuQueryInput[];
  minCohortRequired?: number;
  storeFile?: string;
}): Promise<AggregatedPeerBenchmarkResponse> {
  const storeFile = params.storeFile ?? DEFAULT_POOL_FILE;
  const minCohort = Math.max(MIN_COHORT_BUYERS, params.minCohortRequired ?? MIN_COHORT_BUYERS);
  const distributorKey = normalizeDistributorKey(params.vendorName || 'general');

  const signals = await loadPoolFromDisk(storeFile);
  const matchingSignals: ServerBenchmarkSignal[] = [];
  for (const entry of signals.values()) {
    if (entry.vertical === params.vertical && entry.distributorKey === distributorKey) {
      matchingSignals.push(entry);
    }
  }

  const distinctContributorsSet = new Set(matchingSignals.map((s) => s.contributorHash));
  const bySku = new Map<string, ServerBenchmarkSignal[]>();
  for (const sig of matchingSignals) {
    const list = bySku.get(sig.canonicalSkuKey) ?? [];
    list.push(sig);
    bySku.set(sig.canonicalSkuKey, list);
  }

  const rows: SkuPeerBenchmarkResult[] = params.skus.slice(0, 150).map((sku) => {
    const key = normalizeSku(sku.normalizedSku || sku.rawSku).slice(0, 64);
    const peerEntries = bySku.get(key) ?? [];
    const peerDistinctCount = new Set(peerEntries.map((p) => p.contributorHash)).size;
    const userUnitPriceUsd = round4(Math.max(0, Number(sku.userUnitPriceUsd) || 0));
    const monthlyQty = Math.max(0, Number(sku.monthlyQty) || 0);

    if (peerDistinctCount >= minCohort) {
      // Deduplicate per contributor (use latest price per contributor) so a single buyer cannot skew quartiles
      const latestByContributor = new Map<string, number>();
      for (const entry of peerEntries) {
        latestByContributor.set(entry.contributorHash, entry.effectiveUnitPriceUsd);
      }
      const sortedPrices = Array.from(latestByContributor.values())
        .filter((v) => Number.isFinite(v) && v > 0)
        .sort((a, b) => a - b);

      const p25 = computePercentile(sortedPrices, 25);
      const median = computePercentile(sortedPrices, 50);
      const p75 = computePercentile(sortedPrices, 75);
      const deltaVsMedianPct =
        median && median > 0 && userUnitPriceUsd > 0
          ? round2(((userUnitPriceUsd - median) / median) * 100)
          : null;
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
        normalizedUnit: sku.normalizedUnit || 'unit',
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
      normalizedUnit: sku.normalizedUnit || 'unit',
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
    distinctContributors: distinctContributorsSet.size,
    minCohortRequired: minCohort,
    cohortUnlocked: distinctContributorsSet.size >= minCohort,
    rows,
    totalAnnualRenegotiationUpsideUsd,
  };
}
