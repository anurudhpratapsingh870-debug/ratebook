import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActionQueue,
  buildCommandPaletteEntries,
  computeExecutiveVerdict,
  convertToBaseCurrency,
  filterCommandPaletteEntries,
} from './workbenchMetrics';
import { DEFAULT_FX_TO_USD } from './rfqLeveling';
import { SAMPLE_DISPUTES } from './sampleSuiteData';
import { SAMPLE_VENDOR_BUNDLES } from './sampleVendors';
import { SAMPLE_DATASETS } from './sampleData';
import { computePriceDiff, inferColumnMapping } from './diffEngine';

test('convertToBaseCurrency accurately converts EUR to USD using shared FX table', () => {
  const usd = convertToBaseCurrency(100, 'EUR', 'USD');
  assert.ok(Math.abs(usd - 100 * DEFAULT_FX_TO_USD.EUR) < 0.01);
  assert.equal(convertToBaseCurrency(250, 'USD', 'USD'), 250);
});

test('computeExecutiveVerdict aggregates invoice overcharges, RFQ savings, and FX-normalized disputes', () => {
  const verdict = computeExecutiveVerdict({
    baseCurrency: 'USD',
    diffResult: null,
    activeCompareLabel: 'No Active Diff',
    invoiceOvercharge: 355,
    invoiceCurrency: 'USD',
    invoiceNumber: 'INV-2026-4418',
    rfqSavings: 270,
    rfqCurrency: 'USD',
    marginBreachCount: 2,
    marginTotalProducts: 6,
    marginAnnualProfitErosion: -4200,
    marginCurrency: 'USD',
    marginFloorPct: 48,
    disputes: SAMPLE_DISPUTES,
    vendors: SAMPLE_VENDOR_BUNDLES.map((b) => b.vendor),
  });

  assert.equal(verdict.invoiceOverchargeBase, 355);
  assert.equal(verdict.rfqSavingsBase, 270);
  assert.equal(verdict.breachedSkuCount, 2);
  assert.equal(verdict.annualMarginErosionBase, 4200);
  assert.ok(verdict.totalProtectedAndRecoverableBase > 355 + 270);
});

test('buildActionQueue prioritizes critical invoice overcharges and margin breaches before opportunities', () => {
  const queue = buildActionQueue({
    baseCurrency: 'USD',
    diffResult: null,
    activeCompareLabel: 'Active Catalog',
    invoiceOvercharge: 355,
    invoiceCurrency: 'USD',
    invoiceNumber: 'INV-2026-4418',
    rfqSavings: 270,
    rfqCurrency: 'USD',
    marginBreachCount: 3,
    marginTotalProducts: 6,
    marginAnnualProfitErosion: -3600,
    marginCurrency: 'USD',
    marginFloorPct: 48,
    disputes: SAMPLE_DISPUTES,
    vendors: SAMPLE_VENDOR_BUNDLES.map((b) => b.vendor),
  });

  assert.ok(queue.length >= 4);
  assert.equal(queue[0].severity, 'critical');
  assert.equal(queue[1].severity, 'critical');
  assert.ok(queue.some((q) => q.actionType === 'open_invoices'));
  assert.ok(queue.some((q) => q.actionType === 'open_margins'));
  assert.ok(queue.some((q) => q.actionType === 'open_rfq'));
});

test('buildCommandPaletteEntries indexes active diff SKUs, vendors, and filters accurately', () => {
  const sample = SAMPLE_DATASETS[1]; // EU Electronics
  const oldSheet = sample.oldFile.sheets[0];
  const newSheet = sample.newFile.sheets[0];
  const diff = computePriceDiff({
    oldRows: oldSheet.rows,
    oldHeaderRowIndex: sample.oldFile.headerRowIndex,
    oldMapping: inferColumnMapping(
      oldSheet.rows[sample.oldFile.headerRowIndex],
      oldSheet.rows.slice(sample.oldFile.headerRowIndex + 1, sample.oldFile.headerRowIndex + 12)
    ),
    oldCurrencyHint: 'EUR',
    newRows: newSheet.rows,
    newHeaderRowIndex: sample.newFile.headerRowIndex,
    newMapping: inferColumnMapping(
      newSheet.rows[sample.newFile.headerRowIndex],
      newSheet.rows.slice(sample.newFile.headerRowIndex + 1, sample.newFile.headerRowIndex + 12)
    ),
    newCurrencyHint: 'EUR',
  });

  const snapshotsByVendor: Record<string, (typeof SAMPLE_VENDOR_BUNDLES)[0]['snapshots']> = {};
  for (const b of SAMPLE_VENDOR_BUNDLES) snapshotsByVendor[b.vendor.id] = b.snapshots;

  const entries = buildCommandPaletteEntries({
    vendors: SAMPLE_VENDOR_BUNDLES.map((b) => b.vendor),
    snapshotsByVendor,
    diffResult: diff,
  });

  const defaultVisible = filterCommandPaletteEntries(entries, '');
  assert.ok(defaultVisible.every((e) => e.group !== 'SKUs'));

  const usbHits = filterCommandPaletteEntries(entries, 'USB');
  assert.ok(usbHits.length > 0);
  assert.ok(usbHits.some((e) => e.group === 'SKUs'));
});
