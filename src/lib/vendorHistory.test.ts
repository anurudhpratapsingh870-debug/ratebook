import test from 'node:test';
import assert from 'node:assert/strict';
import { computePriceDiff, inferColumnMapping } from './diffEngine';
import {
  buildSkuPriceHistory,
  computeVendorInflationSummary,
  extractSnapshotItemsFromFile,
  sanitizeDocId,
  snapshotToParsedFile,
  validateSnapshotDraft,
  validateVendorDraft,
  type CatalogSnapshotRecord,
} from './vendorHistory';

function makeSnapshot(
  id: string,
  effectiveDate: string,
  label: string,
  items: CatalogSnapshotRecord['items']
): CatalogSnapshotRecord {
  return {
    id,
    ownerId: 'user_1',
    vendorId: 'vendor_1',
    label,
    effectiveDate,
    fileName: `${label}.csv`,
    currency: 'USD',
    skuCount: items.length,
    items,
  };
}

test('buildSkuPriceHistory computes 4-quarter cumulative inflation and shrinkflation', () => {
  const snapshots: CatalogSnapshotRecord[] = [
    makeSnapshot('s3', '2026-07-01', 'Q3 2026', [
      {
        rawSku: 'NSF-0014',
        normalizedSku: 'NSF14',
        name: 'Cold-Brew Concentrate',
        price: 24.0,
        packQty: 12,
        packUnit: 'bottle',
        unitCost: 2.0,
        currency: 'USD',
      },
    ]),
    makeSnapshot('s1', '2026-01-01', 'Q1 2026', [
      {
        rawSku: 'NSF-0014',
        normalizedSku: 'NSF14',
        name: 'Cold-Brew Concentrate',
        price: 22.8,
        packQty: 12,
        packUnit: 'bottle',
        unitCost: 1.9,
        currency: 'USD',
      },
    ]),
    makeSnapshot('s4', '2026-10-01', 'Q4 2026', [
      {
        rawSku: 'NSF-0014',
        normalizedSku: 'NSF14',
        name: 'Cold-Brew Concentrate',
        price: 24.0,
        packQty: 10,
        packUnit: 'bottle',
        unitCost: 2.4,
        currency: 'USD',
      },
    ]),
    makeSnapshot('s2', '2026-04-01', 'Q2 2026', [
      {
        rawSku: 'NSF-0014',
        normalizedSku: 'NSF14',
        name: 'Cold-Brew Concentrate',
        price: 23.4,
        packQty: 12,
        packUnit: 'bottle',
        unitCost: 1.95,
        currency: 'USD',
      },
    ]),
  ];

  const hist = buildSkuPriceHistory(snapshots, 'NSF-0014', 100);
  assert.ok(hist);
  assert.equal(hist.points.length, 4);
  assert.equal(hist.points[0].effectiveDate, '2026-01-01');
  assert.equal(hist.points[3].effectiveDate, '2026-10-01');
  assert.equal(hist.packShrinkDetected, true);
  assert.equal(hist.hikeEvents, 3);
  // $1.90 -> $2.40 = +26.32%
  assert.equal(hist.cumulativeUnitChangePct, 26.32);
  // ($2.40 - $1.90) * 100 units/mo * 12 = $600/yr
  assert.equal(hist.annualizedDriftDollars, 600);
});

test('computeVendorInflationSummary excludes extreme typo anomalies from avg inflation & exposure', () => {
  const snapshots: CatalogSnapshotRecord[] = [
    makeSnapshot('q1', '2026-01-01', 'Q1', [
      {
        rawSku: 'A-1',
        normalizedSku: 'A1',
        name: 'Normal Item',
        price: 100,
        packQty: 10,
        packUnit: 'unit',
        unitCost: 10,
        currency: 'USD',
      },
      {
        rawSku: 'B-2',
        normalizedSku: 'B2',
        name: 'Decimal Typo Item',
        price: 14.5,
        packQty: 1,
        packUnit: 'box',
        unitCost: 14.5,
        currency: 'USD',
      },
    ]),
    makeSnapshot('q2', '2026-04-01', 'Q2', [
      {
        rawSku: 'A-1',
        normalizedSku: 'A1',
        name: 'Normal Item',
        price: 110,
        packQty: 10,
        packUnit: 'unit',
        unitCost: 11,
        currency: 'USD',
      },
      {
        rawSku: 'B-2',
        normalizedSku: 'B2',
        name: 'Decimal Typo Item',
        price: 145.0,
        packQty: 1,
        packUnit: 'box',
        unitCost: 145.0,
        currency: 'USD',
      },
    ]),
  ];

  const summary = computeVendorInflationSummary(snapshots, { A1: 50, B2: 50 });
  assert.equal(summary.avgCumulativeInflationPct, 10);
  // Only A1's ($11 - $10) * 50 * 12 = $600 is counted; B2's +900% typo is excluded
  assert.equal(summary.totalAnnualizedExposure, 600);
  assert.equal(summary.creepingHikeSkuCount, 1);
});

test('snapshotToParsedFile round-trips cleanly into computePriceDiff', () => {
  const oldSnap = makeSnapshot('old', '2026-07-01', 'Q3 2026', [
    {
      rawSku: 'NSF-0014',
      normalizedSku: 'NSF14',
      name: 'Cold-Brew Concentrate',
      price: 24.0,
      packQty: 12,
      packUnit: 'bottle',
      unitCost: 2.0,
      currency: 'USD',
    },
  ]);
  const newSnap = makeSnapshot('new', '2026-10-01', 'Q4 2026', [
    {
      rawSku: 'NSF-0014',
      normalizedSku: 'NSF14',
      name: 'Cold-Brew Concentrate',
      price: 24.0,
      packQty: 10,
      packUnit: 'bottle',
      unitCost: 2.4,
      currency: 'USD',
    },
  ]);

  const oldFile = snapshotToParsedFile(oldSnap, 'NorthStar');
  const newFile = snapshotToParsedFile(newSnap, 'NorthStar');

  const oldMap = inferColumnMapping(oldFile.sheets[0].rows[0], oldFile.sheets[0].rows.slice(1));
  const newMap = inferColumnMapping(newFile.sheets[0].rows[0], newFile.sheets[0].rows.slice(1));

  const diff = computePriceDiff({
    oldRows: oldFile.sheets[0].rows,
    oldHeaderRowIndex: 0,
    oldMapping: oldMap,
    oldCurrencyHint: 'USD',
    newRows: newFile.sheets[0].rows,
    newHeaderRowIndex: 0,
    newMapping: newMap,
    newCurrencyHint: 'USD',
  });

  assert.equal(diff.summary.shrinkflationCount, 1);
  assert.equal(diff.rows[0].status, 'shrinkflation');
  assert.equal(diff.rows[0].unitCostDeltaPct, 20);

  // Also test extractSnapshotItemsFromFile bounds
  const extracted = extractSnapshotItemsFromFile(newFile, newMap, 1);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].unitCost, 2.4);
});

test('validation helpers enforce firebase-blueprint constraints', () => {
  assert.equal(validateVendorDraft({ name: '   ' }).ok, false);
  assert.equal(validateVendorDraft({ name: 'Acme', currency: 'US' }).ok, false);
  assert.equal(validateVendorDraft({ name: 'Acme', currency: 'USD', contactEmail: 'bad-email' }).ok, false);
  assert.equal(validateVendorDraft({ name: 'Acme', currency: 'eur', contactEmail: 'rep@acme.eu' }).ok, true);

  assert.equal(validateSnapshotDraft({ label: '', effectiveDate: '2026-10-01', fileName: 'a.csv' }).ok, false);
  assert.equal(validateSnapshotDraft({ label: 'Q4', effectiveDate: '10/01/2026', fileName: 'a.csv' }).ok, false);
  assert.equal(validateSnapshotDraft({ label: 'Q4', effectiveDate: '2026-10-01', fileName: 'a.csv' }).ok, true);

  const safeId = sanitizeDocId('bad$id/with spaces!!');
  assert.match(safeId, /^[a-zA-Z0-9_-]+$/);
});
