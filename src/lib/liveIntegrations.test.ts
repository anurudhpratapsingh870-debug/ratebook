import assert from 'node:assert/strict';
import test from 'node:test';
import { computePriceDiff, inferColumnMapping } from './diffEngine';
import { buildInboundWebhookCurl, normalizeFxResponse } from './liveIntegrations';
import { computeDisputeKpisInBaseCurrency } from './pipelineAdapters';
import { SAMPLE_DATASETS } from './sampleData';
import type { DisputeRecord } from './sampleSuiteData';
import { computeExecutiveVerdict } from './workbenchMetrics';

test('normalizeFxResponse parses live ECB rates and ignores invalid entries', () => {
  const parsed = normalizeFxResponse({
    source: 'ecb_live',
    date: '2026-10-15',
    ratesToUsd: {
      USD: 1,
      EUR: 1.1425,
      GBP: 1.311,
      BAD: -5,
      ZERO: 0,
      NAN_VAL: 'nope',
    },
  });

  assert.equal(parsed.source, 'ecb_live');
  assert.equal(parsed.date, '2026-10-15');
  assert.equal(parsed.ratesToUsd.EUR, 1.1425);
  assert.equal(parsed.ratesToUsd.GBP, 1.311);
  assert.equal(parsed.ratesToUsd.USD, 1);
  assert.equal(parsed.ratesToUsd.BAD, undefined);
  assert.equal(parsed.ratesToUsd.ZERO, undefined);
});

test('normalizeFxResponse gracefully falls back when payload is malformed', () => {
  const parsed = normalizeFxResponse(null);
  assert.equal(parsed.source, 'reference_fallback');
  assert.equal(parsed.ratesToUsd.USD, 1);
  assert.ok(parsed.ratesToUsd.EUR > 1);
});

test('buildInboundWebhookCurl formats a valid POST /api/inbound-email snippet', () => {
  const snippet = buildInboundWebhookCurl('https://ratebook.example.com/', 'audit-acme');
  assert.ok(snippet.includes('POST "https://ratebook.example.com/api/inbound-email"'));
  assert.ok(snippet.includes('"workspaceKey":"audit-acme"'));
  assert.ok(snippet.includes('NSF-0014'));
});

test('live ECB FX rates propagate into Disputes KPIs and Executive Verdict totals', () => {
  const eurDispute: DisputeRecord = {
    id: 'disp_fx_1',
    ownerId: 'demo',
    vendorId: 'v_eu',
    vendorName: 'EuroTech GmbH',
    type: 'price_hike',
    referenceLabel: 'Q4 Catalog Pushback',
    currency: 'EUR',
    claimedAmount: 1000,
    recoveredAmount: 500,
    status: 'resolved',
    approvalStatus: 'approved',
    counterOfferNote: 'Credit approved',
    emailSubject: 'Re: Q4 Rates',
    emailBody: 'Confirmed',
    updatedAtIso: '2026-10-15',
  };

  const kpisCustomFx = computeDisputeKpisInBaseCurrency([eurDispute], 'USD', {
    USD: 1,
    EUR: 1.25,
  });
  assert.equal(kpisCustomFx.totalRecovered, 625);

  const verdict = computeExecutiveVerdict({
    baseCurrency: 'USD',
    diffResult: null,
    activeCompareLabel: 'EuroTech GmbH',
    invoiceOvercharge: 200,
    invoiceCurrency: 'EUR',
    invoiceNumber: 'INV-EU-1',
    rfqSavings: 100,
    rfqCurrency: 'USD',
    marginBreachCount: 0,
    marginTotalProducts: 3,
    marginAnnualProfitErosion: 0,
    marginCurrency: 'USD',
    marginFloorPct: 48,
    disputes: [eurDispute],
    vendors: [],
    fxToUsd: { USD: 1, EUR: 1.25 },
  });

  // 200 EUR * 1.25 = 250 USD invoice overcharge; 500 EUR * 1.25 = 625 USD recovered
  assert.equal(verdict.invoiceOverchargeBase, 250);
  assert.equal(verdict.disputesRecoveredBase, 625);
});

test('Sysco Midwest Foodservice dataset catches shrinkflation, SKU slash drift, and decimal typo', () => {
  const sysco = SAMPLE_DATASETS.find((d) => d.id === 'sysco-foodservice');
  assert.ok(sysco, 'Sysco dataset should exist in SAMPLE_DATASETS');

  const oldRows = sysco.oldFile.sheets[0].rows;
  const newRows = sysco.newFile.sheets[0].rows;
  const oldMapping = inferColumnMapping(
    oldRows[sysco.oldFile.headerRowIndex],
    oldRows.slice(sysco.oldFile.headerRowIndex + 1, sysco.oldFile.headerRowIndex + 10)
  );
  const newMapping = inferColumnMapping(
    newRows[sysco.newFile.headerRowIndex],
    newRows.slice(sysco.newFile.headerRowIndex + 1, sysco.newFile.headerRowIndex + 10)
  );

  const diff = computePriceDiff({
    oldRows,
    oldHeaderRowIndex: sysco.oldFile.headerRowIndex,
    oldMapping,
    oldCurrencyHint: 'USD',
    newRows,
    newHeaderRowIndex: sysco.newFile.headerRowIndex,
    newMapping,
    newCurrencyHint: 'USD',
  });

  const cream = diff.rows.find((r) => r.sku === 'SYS-10428');
  assert.ok(cream, 'Should match Heavy Whipping Cream');
  assert.equal(cream.status, 'shrinkflation');
  assert.equal(cream.oldItem?.packQty, 12);
  assert.equal(cream.newItem?.packQty, 10);
  assert.equal(Math.round((cream.unitCostDeltaPct ?? 0) * 10) / 10, 20);

  const sourdough = diff.rows.find((r) => r.sku === 'SYS-30412');
  assert.ok(sourdough, 'Should match Artisan Sourdough');
  assert.equal(sourdough.status, 'shrinkflation');
  assert.equal(sourdough.oldItem?.packQty, 16);
  assert.equal(sourdough.newItem?.packQty, 14);

  const ribeye = diff.rows.find((r) => r.name.includes('Ribeye'));
  assert.ok(ribeye, 'Should match Ribeye across SYS-20310 / SYS/20310 slash drift');
  assert.equal(ribeye.matchMethod, 'normalized_sku');
  assert.equal(ribeye.status, 'hike');

  const tomatoes = diff.rows.find((r) => r.sku === 'SYS-41805');
  assert.ok(tomatoes, 'Should match San Marzano Tomatoes');
  assert.equal(tomatoes.extremeAnomaly, true);
  assert.equal(Math.round(tomatoes.unitCostDeltaPct ?? 0), 900);
});
