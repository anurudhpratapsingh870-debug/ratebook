import {
  extractNetContentInfo,
  extractPackInfo,
  normalizeSku,
  parseLocalizedPrice,
} from './diffEngine';
import type { ColumnMapping, ParsedFile } from './types';

export const MAX_SNAPSHOT_ITEMS = 5000;
export const SNAPSHOT_CHUNK_SIZE = 400;
export const MAX_VENDOR_NAME_LEN = 120;
export const MAX_VENDOR_CATEGORY_LEN = 80;
export const MAX_VENDOR_NOTES_LEN = 1200;
export const MAX_EMAIL_LEN = 254;
export const MAX_SNAPSHOT_LABEL_LEN = 120;
export const MAX_FILENAME_LEN = 200;
export const MAX_MONTHLY_QTY = 10_000_000;

export const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const CURRENCY_PATTERN = /^[A-Z]{3}$/;
export const ISO_DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export function chunkArray<T>(items: T[], chunkSize = SNAPSHOT_CHUNK_SIZE): T[][] {
  if (items.length === 0) return [];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

export interface SnapshotSkuItem {
  rawSku: string;
  normalizedSku: string;
  name: string;
  price: number;
  packQty: number;
  packUnit: string;
  unitCost: number;
  currency: string;
  netContentTotal?: number | null;
  netContentDimension?: 'mass' | 'volume' | null;
  netContentDisplay?: string;
}

export interface VendorRecord {
  id: string;
  ownerId: string;
  orgId?: string;
  name: string;
  category: string;
  currency: string;
  contactEmail: string;
  notes: string;
  defaultMapping: ColumnMapping;
  snapshotCount: number;
  latestSnapshotDate: string;
  latestSkuCount: number;
  isSamplePreview?: boolean;
}

export interface CatalogSnapshotRecord {
  id: string;
  ownerId: string;
  vendorId: string;
  label: string;
  effectiveDate: string; // YYYY-MM-DD
  fileName: string;
  currency: string;
  skuCount: number;
  items: SnapshotSkuItem[];
}

export interface SkuPricePoint {
  snapshotId: string;
  label: string;
  effectiveDate: string;
  price: number;
  packQty: number;
  packUnit: string;
  unitCost: number;
  currency: string;
  netContentTotal?: number | null;
  netContentDimension?: 'mass' | 'volume' | null;
  netContentDisplay?: string;
}

export interface SkuHistorySummary {
  normalizedSku: string;
  rawSku: string;
  name: string;
  currency: string;
  points: SkuPricePoint[];
  firstUnitCost: number;
  latestUnitCost: number;
  firstLinePrice: number;
  latestLinePrice: number;
  firstPackQty: number;
  latestPackQty: number;
  packUnit: string;
  cumulativeUnitChangePct: number;
  cumulativeLineChangePct: number;
  packShrinkDetected: boolean;
  extremeAnomalyDetected: boolean;
  hikeEvents: number;
  monthlyQty: number;
  annualizedDriftDollars: number;
}

export interface VendorInflationSummary {
  snapshotCount: number;
  earliestDate: string | null;
  latestDate: string | null;
  totalTrackedSkus: number;
  avgCumulativeInflationPct: number;
  creepingHikeSkuCount: number;
  shrinkflationSkuCount: number;
  dropSkuCount: number;
  totalAnnualizedExposure: number;
  skuHistories: SkuHistorySummary[];
}

export function sanitizeDocId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  if (cleaned.length >= 1 && DOC_ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}_${Date.now()}`;
}

export function createSafeRecordId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return sanitizeDocId(`${prefix}_${Date.now()}_${rand}`, prefix);
}

export function normalizeCurrencyCode(code: string | undefined | null): string {
  const clean = (code ?? 'USD').trim().toUpperCase();
  return CURRENCY_PATTERN.test(clean) ? clean : 'USD';
}

export function sanitizeColumnMapping(mapping: Partial<ColumnMapping> | null | undefined): ColumnMapping {
  const clampCol = (val: number | null | undefined): number | null => {
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val > 200) {
      return null;
    }
    return val;
  };
  return {
    sku: clampCol(mapping?.sku),
    name: clampCol(mapping?.name),
    price: clampCol(mapping?.price),
    packQty: clampCol(mapping?.packQty),
    unit: clampCol(mapping?.unit),
    currency: clampCol(mapping?.currency),
  };
}

export function validateVendorDraft(input: {
  name: string;
  category?: string;
  currency?: string;
  contactEmail?: string;
  notes?: string;
}): { ok: true; data: { name: string; category: string; currency: string; contactEmail: string; notes: string } } | { ok: false; error: string } {
  const name = input.name.trim();
  if (!name) {
    return { ok: false, error: 'Vendor name is required.' };
  }
  if (name.length > MAX_VENDOR_NAME_LEN) {
    return { ok: false, error: `Vendor name must be ${MAX_VENDOR_NAME_LEN} characters or fewer.` };
  }

  const currency = (input.currency ?? 'USD').trim().toUpperCase();
  if (!CURRENCY_PATTERN.test(currency)) {
    return { ok: false, error: 'Currency must be a 3-letter ISO code (e.g. USD, EUR, GBP).' };
  }

  const contactEmail = (input.contactEmail ?? '').trim();
  if (contactEmail.length > MAX_EMAIL_LEN) {
    return { ok: false, error: `Contact email must be ${MAX_EMAIL_LEN} characters or fewer.` };
  }
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
    return { ok: false, error: 'Enter a valid vendor contact email or leave it blank.' };
  }

  const category = (input.category ?? '').trim().slice(0, MAX_VENDOR_CATEGORY_LEN);
  const notes = (input.notes ?? '').trim().slice(0, MAX_VENDOR_NOTES_LEN);

  return {
    ok: true,
    data: { name, category, currency, contactEmail, notes },
  };
}

export function validateSnapshotDraft(input: {
  label: string;
  effectiveDate: string;
  fileName: string;
  currency?: string;
}): { ok: true; data: { label: string; effectiveDate: string; fileName: string; currency: string } } | { ok: false; error: string } {
  const label = input.label.trim();
  if (!label) {
    return { ok: false, error: 'Snapshot label is required (e.g. Q4 2026 Price List).' };
  }
  if (label.length > MAX_SNAPSHOT_LABEL_LEN) {
    return { ok: false, error: `Snapshot label must be ${MAX_SNAPSHOT_LABEL_LEN} characters or fewer.` };
  }

  const effectiveDate = input.effectiveDate.trim();
  if (!ISO_DATE_PATTERN.test(effectiveDate)) {
    return { ok: false, error: 'Effective date must be in YYYY-MM-DD format.' };
  }

  const fileName = input.fileName.trim().slice(0, MAX_FILENAME_LEN) || 'catalog.csv';
  const currency = normalizeCurrencyCode(input.currency);

  return {
    ok: true,
    data: { label, effectiveDate, fileName, currency },
  };
}

export function extractSnapshotItemsFromFile(
  file: ParsedFile,
  mapping: ColumnMapping,
  maxItems = MAX_SNAPSHOT_ITEMS
): SnapshotSkuItem[] {
  const sheet = file.sheets[file.activeSheetIndex];
  if (!sheet || mapping.price === null) return [];

  const deduped = new Map<string, SnapshotSkuItem>();

  for (let r = file.headerRowIndex + 1; r < sheet.rows.length; r++) {
    if (deduped.size >= maxItems) break;
    const row = sheet.rows[r];
    if (!row || row.every((c) => !String(c ?? '').trim())) continue;

    const rawPrice = String(row[mapping.price] ?? '').trim();
    if (!rawPrice) continue;

    const parsedPrice = parseLocalizedPrice(rawPrice);
    if (parsedPrice.value === null || parsedPrice.value < 0) continue;

    const rawSku =
      mapping.sku !== null ? String(row[mapping.sku] ?? '').trim().slice(0, 120) : '';
    const name =
      mapping.name !== null
        ? String(row[mapping.name] ?? '').trim().slice(0, 200)
        : rawSku || `Row ${r + 1}`;

    if (!rawSku && !name) continue;

    const effectiveRawSku = rawSku || `ROW-${r + 1}`;
    const normalized = normalizeSku(effectiveRawSku) || normalizeSku(name) || `ROW${r + 1}`;
    if (deduped.has(normalized)) continue;

    const packCell =
      mapping.packQty !== null ? String(row[mapping.packQty] ?? '').trim() : '';
    const unitCell =
      mapping.unit !== null ? String(row[mapping.unit] ?? '').trim() : '';
    const currencyCell =
      mapping.currency !== null ? String(row[mapping.currency] ?? '').trim() : '';

    const packInfo = extractPackInfo(packCell, name, unitCell);
    const netContent = extractNetContentInfo(name || effectiveRawSku, unitCell, packInfo.qty);
    const currency = normalizeCurrencyCode(
      currencyCell || parsedPrice.currency || file.detectedCurrency
    );
    const unitCost = Number((parsedPrice.value / packInfo.qty).toFixed(4));

    deduped.set(normalized, {
      rawSku: effectiveRawSku,
      normalizedSku: normalized,
      name: name || effectiveRawSku,
      price: Number(parsedPrice.value.toFixed(4)),
      packQty: packInfo.qty,
      packUnit: (packInfo.unit || 'unit').slice(0, 24),
      unitCost,
      currency,
      ...(netContent.total !== null && netContent.dimension
        ? {
            netContentTotal: netContent.total,
            netContentDimension: netContent.dimension,
            netContentDisplay: netContent.display.slice(0, 48),
          }
        : {}),
    });
  }

  return Array.from(deduped.values());
}

export function snapshotToParsedFile(
  snapshot: CatalogSnapshotRecord,
  vendorName?: string
): ParsedFile {
  const rows: string[][] = [
    ['SKU', 'Product Description', 'Price', 'Pack Qty', 'Unit', 'Currency'],
    ...snapshot.items.map((item) => [
      item.rawSku,
      item.name,
      item.price.toFixed(2),
      String(item.packQty),
      item.packUnit,
      item.currency || snapshot.currency,
    ]),
  ];

  const displayName = vendorName
    ? `${vendorName} — ${snapshot.label} (${snapshot.effectiveDate})`
    : `${snapshot.label} (${snapshot.effectiveDate})`;

  return {
    id: `snapshot_${snapshot.id}`,
    fileName: displayName,
    fileSize: Math.max(1024, snapshot.items.length * 140),
    sourceType: 'sample',
    sheets: [
      {
        name: snapshot.label,
        rows,
        score: 100,
      },
    ],
    activeSheetIndex: 0,
    headerRowIndex: 0,
    detectedCurrency: snapshot.currency,
    aiNote: `Loaded from saved snapshot (${snapshot.effectiveDate})`,
  };
}

export function sortSnapshotsChronologically(
  snapshots: CatalogSnapshotRecord[]
): CatalogSnapshotRecord[] {
  return [...snapshots].sort((a, b) => {
    const cmp = a.effectiveDate.localeCompare(b.effectiveDate);
    if (cmp !== 0) return cmp;
    return a.id.localeCompare(b.id);
  });
}

export function buildSkuPriceHistory(
  snapshots: CatalogSnapshotRecord[],
  targetNormalizedSku: string,
  monthlyQty = 0
): SkuHistorySummary | null {
  const cleanTarget = normalizeSku(targetNormalizedSku) || targetNormalizedSku;
  const ordered = sortSnapshotsChronologically(snapshots);
  const points: SkuPricePoint[] = [];
  let rawSku = targetNormalizedSku;
  let name = targetNormalizedSku;
  let currency = 'USD';

  for (const snap of ordered) {
    const match = snap.items.find(
      (item) =>
        item.normalizedSku === cleanTarget ||
        normalizeSku(item.rawSku) === cleanTarget
    );
    if (!match) continue;
    rawSku = match.rawSku;
    name = match.name;
    currency = match.currency || snap.currency;
    points.push({
      snapshotId: snap.id,
      label: snap.label,
      effectiveDate: snap.effectiveDate,
      price: match.price,
      packQty: match.packQty,
      packUnit: match.packUnit,
      unitCost: match.unitCost,
      currency,
      ...(match.netContentTotal !== undefined
        ? {
            netContentTotal: match.netContentTotal,
            netContentDimension: match.netContentDimension ?? null,
            netContentDisplay: match.netContentDisplay,
          }
        : {}),
    });
  }

  if (points.length === 0) return null;

  const first = points[0];
  const latest = points[points.length - 1];

  let cumulativeUnitChangePct =
    first.unitCost > 0
      ? Number((((latest.unitCost - first.unitCost) / first.unitCost) * 100).toFixed(2))
      : 0;
  const cumulativeLineChangePct =
    first.price > 0
      ? Number((((latest.price - first.price) / first.price) * 100).toFixed(2))
      : 0;

  let packShrinkDetected = false;
  let extremeAnomalyDetected = false;
  let hikeEvents = 0;

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    let stepPct = prev.unitCost > 0 ? ((curr.unitCost - prev.unitCost) / prev.unitCost) * 100 : 0;

    const comparableContent = Boolean(
      prev.netContentDimension &&
        curr.netContentDimension &&
        prev.netContentDimension === curr.netContentDimension &&
        prev.netContentTotal &&
        curr.netContentTotal &&
        prev.netContentTotal > 0 &&
        curr.netContentTotal > 0
    );
    const contentShrank = Boolean(
      comparableContent && curr.netContentTotal! < prev.netContentTotal! * 0.995
    );

    if (curr.packQty < prev.packQty || contentShrank) {
      packShrinkDetected = true;
    }

    if (contentShrank) {
      const prevPerContent = prev.price / prev.netContentTotal!;
      const currPerContent = curr.price / curr.netContentTotal!;
      if (prevPerContent > 0 && currPerContent > prevPerContent * 1.0005) {
        const contentStepPct = ((currPerContent - prevPerContent) / prevPerContent) * 100;
        if (curr.packQty >= prev.packQty && contentStepPct > stepPct) {
          stepPct = contentStepPct;
        }
      }
    }

    if (stepPct > 0.05) {
      hikeEvents++;
    }
    if (stepPct >= 50) {
      extremeAnomalyDetected = true;
    }
  }

  // Adjust cumulative percentage and annualized exposure if weight/volume shrink occurred without a pack count change
  let effectiveLatestUnitCost = latest.unitCost;
  if (
    first.netContentDimension &&
    latest.netContentDimension &&
    first.netContentDimension === latest.netContentDimension &&
    first.netContentTotal &&
    latest.netContentTotal &&
    first.netContentTotal > 0 &&
    latest.netContentTotal < first.netContentTotal * 0.995 &&
    latest.packQty >= first.packQty
  ) {
    const firstPerContent = first.price / first.netContentTotal;
    const latestPerContent = latest.price / latest.netContentTotal;
    if (firstPerContent > 0 && latestPerContent > firstPerContent * 1.0005) {
      const contentCumPct = Number(
        (((latestPerContent - firstPerContent) / firstPerContent) * 100).toFixed(2)
      );
      if (contentCumPct > cumulativeUnitChangePct) {
        cumulativeUnitChangePct = contentCumPct;
        effectiveLatestUnitCost = Number((first.unitCost * (1 + contentCumPct / 100)).toFixed(4));
      }
    }
  }

  const safeQty = Math.max(0, Math.min(MAX_MONTHLY_QTY, Number.isFinite(monthlyQty) ? monthlyQty : 0));
  const annualizedDriftDollars = Number(
    ((effectiveLatestUnitCost - first.unitCost) * safeQty * 12).toFixed(2)
  );

  return {
    normalizedSku: cleanTarget,
    rawSku,
    name,
    currency,
    points,
    firstUnitCost: first.unitCost,
    latestUnitCost: latest.unitCost,
    firstLinePrice: first.price,
    latestLinePrice: latest.price,
    firstPackQty: first.packQty,
    latestPackQty: latest.packQty,
    packUnit: latest.packUnit,
    cumulativeUnitChangePct,
    cumulativeLineChangePct,
    packShrinkDetected,
    extremeAnomalyDetected,
    hikeEvents,
    monthlyQty: safeQty,
    annualizedDriftDollars,
  };
}

export function computeVendorInflationSummary(
  snapshots: CatalogSnapshotRecord[],
  monthlyVolumes: Record<string, number>
): VendorInflationSummary {
  const ordered = sortSnapshotsChronologically(snapshots);
  if (ordered.length === 0) {
    return {
      snapshotCount: 0,
      earliestDate: null,
      latestDate: null,
      totalTrackedSkus: 0,
      avgCumulativeInflationPct: 0,
      creepingHikeSkuCount: 0,
      shrinkflationSkuCount: 0,
      dropSkuCount: 0,
      totalAnnualizedExposure: 0,
      skuHistories: [],
    };
  }

  const skuKeys = new Set<string>();
  for (const snap of ordered) {
    for (const item of snap.items) {
      skuKeys.add(item.normalizedSku || normalizeSku(item.rawSku));
    }
  }

  const skuHistories: SkuHistorySummary[] = [];
  for (const key of skuKeys) {
    const qty = monthlyVolumes[key] ?? 0;
    const summary = buildSkuPriceHistory(ordered, key, qty);
    if (summary) skuHistories.push(summary);
  }

  skuHistories.sort((a, b) => b.cumulativeUnitChangePct - a.cumulativeUnitChangePct);

  const comparableMultiPoint = skuHistories.filter(
    (s) => s.points.length >= 2 && !s.extremeAnomalyDetected
  );
  const avgCumulativeInflationPct =
    comparableMultiPoint.length > 0
      ? Number(
          (
            comparableMultiPoint.reduce((acc, s) => acc + s.cumulativeUnitChangePct, 0) /
            comparableMultiPoint.length
          ).toFixed(1)
        )
      : 0;

  const creepingHikeSkuCount = skuHistories.filter(
    (s) => s.points.length >= 2 && s.cumulativeUnitChangePct > 3 && !s.extremeAnomalyDetected
  ).length;

  const shrinkflationSkuCount = skuHistories.filter((s) => s.packShrinkDetected).length;
  const dropSkuCount = skuHistories.filter(
    (s) => s.points.length >= 2 && s.cumulativeUnitChangePct < -0.5
  ).length;

  const totalAnnualizedExposure = Number(
    skuHistories
      .filter((s) => !s.extremeAnomalyDetected && s.annualizedDriftDollars > 0)
      .reduce((acc, s) => acc + s.annualizedDriftDollars, 0)
      .toFixed(2)
  );

  return {
    snapshotCount: ordered.length,
    earliestDate: ordered[0].effectiveDate,
    latestDate: ordered[ordered.length - 1].effectiveDate,
    totalTrackedSkus: skuHistories.length,
    avgCumulativeInflationPct,
    creepingHikeSkuCount,
    shrinkflationSkuCount,
    dropSkuCount,
    totalAnnualizedExposure,
    skuHistories,
  };
}
