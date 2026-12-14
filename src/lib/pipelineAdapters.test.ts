import test from 'node:test';
import assert from 'node:assert/strict';
import { computePriceDiff, inferColumnMapping } from './diffEngine';
import { auditInvoiceAgainstRateCard } from './invoiceGuard';
import { evaluateStoreMargins } from './marginAndErp';
import {
  buildMarginContextFromDiff,
  buildRateCardSnapshotFromDiff,
  buildRfqFromDiff,
  buildSampleInvoiceForSnapshot,
  computeDisputeKpisInBaseCurrency,
  LIVE_DIFF_RATECARD_ID,
  resolveStoreProductsForContext,
} from './pipelineAdapters';
import { levelRfqQuotes, DEFAULT_FX_TO_USD } from './rfqLeveling';
import { SAMPLE_DATASETS } from './sampleData';
import { SAMPLE_DISPUTES, SAMPLE_STORE_PRODUCTS } from './sampleSuiteData';
import { SAMPLE_VENDOR_BUNDLES } from './sampleVendors';

function runEuSampleDiff() {
  const eu = SAMPLE_DATASETS[1];
  const oldRows = eu.oldFile.sheets[0].rows;
  const newRows = eu.newFile.sheets[0].rows;
  const oldMap = inferColumnMapping(oldRows[eu.oldFile.headerRowIndex], oldRows.slice(1, 10));
  const newMap = inferColumnMapping(newRows[eu.newFile.headerRowIndex], newRows.slice(1, 10));
  return computePriceDiff({
    oldRows,
    oldHeaderRowIndex: eu.oldFile.headerRowIndex,
    oldMapping: oldMap,
    oldCurrencyHint: eu.oldFile.detectedCurrency,
    newRows,
    newHeaderRowIndex: eu.newFile.headerRowIndex,
    newMapping: newMap,
    newCurrencyHint: eu.newFile.detectedCurrency,
  });
}

test('Compare -> Invoices adapter builds valid EUR rate card and catches real overcharges with zero unlisted SKUs', () => {
  const diff = runEuSampleDiff();
  const rateCard = buildRateCardSnapshotFromDiff(
    diff,
    'EuroTech Components GmbH',
    'EuroTech_H1_Catalog_EUR.csv',
    true
  );

  assert.equal(rateCard.id, LIVE_DIFF_RATECARD_ID);
  assert.equal(rateCard.currency, 'EUR');
  assert.ok(rateCard.items.length >= 5);

  const inv = buildSampleInvoiceForSnapshot(rateCard, 'EuroTech Components GmbH', diff);
  const audit = auditInvoiceAgainstRateCard({
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: inv.invoiceDate,
    vendorName: 'EuroTech Components GmbH',
    rateCard,
    lines: inv.lines,
    currency: rateCard.currency,
  });

  assert.equal(audit.unlistedLineCount, 0);
  assert.ok(audit.totalOvercharge > 0, 'Expected real EUR overcharges to be caught');
  assert.equal(audit.currency, 'EUR');
});

test('Vendor switch -> Invoices sample generator matches EuroTech snapshot SKUs with zero unlisted items', () => {
  const euroVendor = SAMPLE_VENDOR_BUNDLES[1];
  const latestSnap = euroVendor.snapshots[euroVendor.snapshots.length - 1];
  const inv = buildSampleInvoiceForSnapshot(latestSnap, euroVendor.vendor.name);

  const audit = auditInvoiceAgainstRateCard({
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: inv.invoiceDate,
    vendorName: euroVendor.vendor.name,
    rateCard: latestSnap,
    lines: inv.lines,
    currency: latestSnap.currency,
  });

  assert.equal(audit.unlistedLineCount, 0);
  assert.ok(audit.totalOvercharge > 0);
  assert.equal(audit.surchargeLineCount, 1);
});

test('Compare -> Margins adapter auto-projects EUR retail products when existing store SKUs are NorthStar USD', () => {
  const diff = runEuSampleDiff();
  const ctx = buildMarginContextFromDiff(diff, 'EuroTech Components GmbH');
  assert.equal(ctx.currency, 'EUR');
  assert.ok(ctx.availableSupplierSkus.length >= 5);

  const resolved = resolveStoreProductsForContext(SAMPLE_STORE_PRODUCTS, ctx, 48);
  assert.equal(resolved.autoProjected, true);
  assert.ok(resolved.products.length >= 5);

  const summary = evaluateStoreMargins(resolved.products, ctx.costByNormalizedSku, 48);
  assert.ok(summary.products.every((p) => p.newCogs > 0), 'Every projected EUR product must have non-zero COGS');
  assert.ok(summary.breachedCount > 0, 'Expected hiked EUR SKUs to trigger margin floor breaches');
});

test('Compare -> RFQ adapter builds levelable multi-currency basket with split-order savings', () => {
  const diff = runEuSampleDiff();
  const rfq = buildRfqFromDiff(diff, 'EuroTech Components GmbH');

  assert.equal(rfq.baseCurrency, 'EUR');
  assert.ok(rfq.basket.length >= 4);
  assert.equal(rfq.quotes.length, 3);

  const leveled = levelRfqQuotes({
    quotes: rfq.quotes,
    basket: rfq.basket,
    baseCurrency: rfq.baseCurrency,
    fxToUsd: DEFAULT_FX_TO_USD,
  });

  assert.ok(leveled.optimalSplitTotalBase > 0);
  assert.ok(leveled.rows.every((r) => r.winningVendorId !== null));
});

test('Dispute KPI totals convert mixed USD and EUR amounts accurately into base currency', () => {
  const kpisUsd = computeDisputeKpisInBaseCurrency(SAMPLE_DISPUTES, 'USD');
  assert.equal(kpisUsd.hasMixedCurrencies, true);
  assert.equal(kpisUsd.totalRecovered, 1420);
  assert.equal(kpisUsd.totalClaimedOpen, Math.round(2640 * DEFAULT_FX_TO_USD.EUR * 100) / 100);
  assert.equal(kpisUsd.activeCount, 1);
  assert.equal(kpisUsd.pendingApprovals, 1);
});
