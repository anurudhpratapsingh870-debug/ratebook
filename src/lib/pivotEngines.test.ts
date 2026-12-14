import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGuidedQbo90DayAuditSample,
  buildQboVendorCreditPayload,
  estimateRoiCalculator,
  normalizeQboBillToLines,
  type QboRawBill,
} from './quickbooksBridge';
import {
  anonymizeVendorSnapshotForBenchmark,
  computePercentile,
  computeSkuPeerBenchmarks,
  MIN_COHORT_BUYERS,
  normalizeDistributorKey,
  type AnonymizedBenchmarkContribution,
} from './benchmarkEngine';
import { SAMPLE_VENDOR_BUNDLES } from './sampleVendors';
import { computeVendorInflationSummary } from './vendorHistory';

test('normalizeQboBillToLines extracts SKUs, pack sizes, and surcharges deterministically', () => {
  const bill: QboRawBill = {
    Id: '777',
    DocNumber: 'INV-777',
    TxnDate: '2026-10-12',
    TotalAmt: 500.5,
    VendorRef: { value: '12', name: 'NorthStar Specialty Wholesale' },
    Line: [
      {
        Id: '1',
        Description: 'NSF-0014 Cold-Brew Coffee 32oz (10pk bottle)',
        Amount: 432,
        ItemBasedExpenseLineDetail: { Qty: 18, UnitPrice: 24, ItemRef: { name: 'NSF-0014' } },
      },
      {
        Id: '2',
        Description: 'Q4 Fuel & Liftgate Surcharge',
        Amount: 68.5,
        AccountBasedExpenseLineDetail: { AccountRef: { name: 'Freight' } },
      },
    ],
  };

  const lines = normalizeQboBillToLines(bill);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].sku, 'NSF-0014');
  assert.equal(lines[0].packQty, 10);
  assert.equal(lines[0].packUnit, 'bottle');
  assert.equal(lines[0].isSurcharge, false);
  assert.equal(lines[1].isSurcharge, true);
  assert.equal(lines[1].billedLinePrice, 68.5);
});

test('buildGuidedQbo90DayAuditSample flags overcharges and shrinkflation against vendor rate cards', () => {
  const vendors = SAMPLE_VENDOR_BUNDLES.map((b) => b.vendor);
  const snapshotsByVendor = Object.fromEntries(
    SAMPLE_VENDOR_BUNDLES.map((b) => [b.vendor.id, b.snapshots])
  );

  const synced = buildGuidedQbo90DayAuditSample({
    ownerId: 'demo',
    vendors,
    snapshotsByVendor,
  });

  assert.equal(synced.length, 3);
  const flagged = synced.filter((b) => b.auditStatus === 'overcharge_flagged');
  assert.ok(flagged.length >= 2, 'Expected at least 2 bills flagged with overcharges/surcharges');
  assert.ok(flagged[0].overchargeAmount > 0, 'Expected positive overcharge amount');
});

test('buildQboVendorCreditPayload builds valid QBO VendorCredit JSON and rejects invalid amounts', () => {
  const payload = buildQboVendorCreditPayload({
    dispute: {
      id: 'disp_12345678',
      vendorName: 'NorthStar Specialty Wholesale',
      referenceLabel: 'INV-8841 Matcha Overbill',
      claimedAmount: 420,
      recoveredAmount: 380,
      type: 'invoice_overcharge',
    },
    qboVendorRefId: '42',
    txnDateIso: '2026-10-20',
  });

  assert.equal(payload.VendorRef.value, '42');
  assert.equal(payload.Line[0].Amount, 380);
  assert.equal(payload.DocNumber, 'RB-CR-12345678');

  assert.throws(() =>
    buildQboVendorCreditPayload({
      dispute: {
        id: 'disp_bad',
        vendorName: 'NorthStar',
        referenceLabel: 'Zero claim',
        claimedAmount: 0,
        recoveredAmount: 0,
        type: 'price_hike',
      },
      qboVendorRefId: '42',
    })
  );
});

test('estimateRoiCalculator selects appropriate ROI tier ($249/$499/$799) and calculates payback', () => {
  const growth = estimateRoiCalculator({
    monthlySupplierSpendUsd: 80_000,
    monthlyInvoiceCount: 80,
  });
  assert.equal(growth.recommendedTierName, 'Growth');
  assert.equal(growth.recommendedMonthlyPriceUsd, 249);
  assert.ok(growth.roiMultiple > 4, 'Expected >4x ROI on $80k/mo spend');

  const enterprise = estimateRoiCalculator({
    monthlySupplierSpendUsd: 650_000,
    monthlyInvoiceCount: 520,
  });
  assert.equal(enterprise.recommendedTierName, 'Enterprise');
  assert.equal(enterprise.recommendedMonthlyPriceUsd, 799);
  assert.ok(enterprise.paybackDays < 45);
});

test('benchmark anonymizer strips PII and peer engine strictly enforces 25-buyer privacy cohort', () => {
  const bundle = SAMPLE_VENDOR_BUNDLES[0];
  const latest = bundle.snapshots[bundle.snapshots.length - 1];
  const contributions = anonymizeVendorSnapshotForBenchmark({
    ownerId: 'user_abc123',
    vendor: bundle.vendor,
    snapshot: latest,
    vertical: 'foodservice',
    region: 'us_northeast',
  });

  assert.ok(contributions.length > 0);
  assert.equal(normalizeDistributorKey('NorthStar Specialty Wholesale'), 'northstar');
  assert.equal(contributions[0].distributorKey, 'northstar');
  assert.equal('vendorName' in contributions[0], false);

  const skuHistories = computeVendorInflationSummary(bundle.snapshots, {
    [latest.items[0].normalizedSku]: 100,
  }).skuHistories.slice(0, 2);

  // 1) Under 25 contributors -> strictly cohort_building (no fake percentiles)
  const sparse = computeSkuPeerBenchmarks({
    vendor: bundle.vendor,
    skuHistories,
    volumesBySku: { [skuHistories[0].normalizedSku]: 100 },
    poolContributions: contributions,
    vertical: 'foodservice',
    region: 'us_northeast',
  });
  assert.equal(sparse.cohortUnlocked, false);
  assert.equal(sparse.rows[0].cohortMode, 'cohort_building');
  assert.equal(sparse.rows[0].medianUnitPriceUsd, null);

  // 2) Exactly 25 distinct contributors -> unlocks live percentiles
  const targetContrib =
    contributions.find((c) => c.canonicalSkuKey === skuHistories[0].normalizedSku) ??
    contributions[0];
  const livePool: AnonymizedBenchmarkContribution[] = [];
  for (let i = 0; i < MIN_COHORT_BUYERS; i++) {
    livePool.push({
      ...targetContrib,
      id: `bm_peer_${i}`,
      ownerId: `peer_owner_${i}`,
      effectiveUnitPriceUsd: Number((skuHistories[0].latestUnitCost * (0.85 + i * 0.01)).toFixed(4)),
    });
  }

  const unlocked = computeSkuPeerBenchmarks({
    vendor: bundle.vendor,
    skuHistories,
    volumesBySku: { [skuHistories[0].normalizedSku]: 100 },
    poolContributions: livePool,
    vertical: 'foodservice',
    region: 'us_northeast',
  });

  assert.equal(unlocked.cohortUnlocked, true);
  assert.equal(unlocked.rows[0].cohortMode, 'live_pool');
  assert.ok(unlocked.rows[0].p25UnitPriceUsd !== null);
  assert.ok(unlocked.rows[0].medianUnitPriceUsd !== null);
  assert.equal(computePercentile([10, 20, 30, 40], 50), 25);
});
