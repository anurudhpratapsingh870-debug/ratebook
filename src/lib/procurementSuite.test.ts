import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditInvoiceAgainstRateCard,
  evaluateInboundAlertRules,
  generateCreditMemoEmail,
  parseInvoiceRows,
} from './invoiceGuard';
import { evaluateStoreMargins, generateErpExportCsv } from './marginAndErp';
import { buildRfqFromDiff } from './pipelineAdapters';
import { generateVendorPoCsv, levelRfqQuotes } from './rfqLeveling';
import { SAMPLE_VENDOR_BUNDLES } from './sampleVendors';

test('Phase 3: auditInvoiceAgainstRateCard catches price overcharge, pack shrink, and unapproved surcharge', () => {
  const rateCard = SAMPLE_VENDOR_BUNDLES[0].snapshots[2]; // NorthStar Q3 (NSF-0014: $24/12 = $2.00; NSF-0042: $62.50/10 = $6.25)

  const audit = auditInvoiceAgainstRateCard({
    invoiceNumber: 'INV-8841',
    invoiceDate: '2026-10-12',
    vendorName: 'NorthStar Specialty Wholesale',
    rateCard,
    lines: [
      // Exact match
      { id: '1', sku: 'NSF-115', description: 'Raw Wildflower Honey', qtyBilled: 5, billedLinePrice: 42.0, packQty: 12, packUnit: 'bottle' },
      // Overcharged case price: $68.00 vs agreed $62.50 x 4 cases = $22.00 overcharge
      { id: '2', sku: 'NSF-0042', description: 'Single-Origin Matcha Tin 100g', qtyBilled: 4, billedLinePrice: 68.0, packQty: 10, packUnit: 'tin' },
      // Pack mismatch shrink: $24.00 for pack of 10 vs agreed $2.00/bottle => agreed for 100 bottles = $200 vs billed $240 = $40 overcharge
      { id: '3', sku: 'NSF-0014', description: 'Organic Cold-Brew Coffee', qtyBilled: 10, billedLinePrice: 24.0, packQty: 10, packUnit: 'bottle' },
      // Unapproved fuel surcharge: $45.00
      { id: '4', sku: 'FEE-FUEL', description: 'Emergency Fuel Surcharge', qtyBilled: 1, billedLinePrice: 45.0, packQty: 1, packUnit: 'fee', isSurcharge: true },
    ],
  });

  assert.equal(audit.cleanMatchCount, 1);
  assert.equal(audit.overchargeLineCount, 2);
  assert.equal(audit.surchargeLineCount, 1);
  assert.equal(audit.totalSurcharges, 45);
  assert.equal(audit.totalOvercharge, 107); // 22 + 40 + 45

  const email = generateCreditMemoEmail(audit);
  assert.match(email.subject, /INV-8841/);
  assert.match(email.body, /\$107\.00/);

  // Test CSV row parser
  const parsed = parseInvoiceRows([
    ['SKU', 'Description', 'Qty', 'Price', 'Pack'],
    ['NSF-0042', 'Matcha Tin', '4', '$68.00', '10'],
  ]);
  assert.equal(parsed.lines.length, 1);
  assert.equal(parsed.lines[0].billedLinePrice, 68);
});

test('Phase 4: evaluateInboundAlertRules flags critical invoice overcharge and price list shrinkflation', () => {
  const digest = evaluateInboundAlertRules(
    {
      vendorName: 'NorthStar Specialty Wholesale',
      documentType: 'invoice',
      currency: 'USD',
      overchargeDollars: 312.5,
      surchargeCount: 1,
    },
    {
      minHikePct: 5,
      minOverchargeDollars: 50,
      alertOnShrinkflation: true,
      alertOnSurcharges: true,
    }
  );
  assert.equal(digest.shouldTrigger, true);
  assert.equal(digest.severity, 'critical');
  assert.equal(digest.reasons.length, 2);
  assert.match(digest.slackBlocksPreview, /\$312\.50/);
});

test('Phase 5: levelRfqQuotes normalizes FX + shipping + duty + MOQ and computes split-order savings', () => {
  const result = levelRfqQuotes({
    baseCurrency: 'USD',
    basket: [
      { sku: 'SKU-A', normalizedSku: 'SKUA', name: 'Matcha Tin', orderQtyUnits: 100 },
      { sku: 'SKU-B', normalizedSku: 'SKUB', name: 'Olive Oil', orderQtyUnits: 100 },
    ],
    quotes: [
      {
        id: 'v_us',
        vendorName: 'US Wholesale',
        currency: 'USD',
        shippingPct: 0,
        vatOrDutyPct: 0,
        paymentTerms: 'Net 30',
        lines: [
          { sku: 'SKU-A', name: 'Matcha Tin', linePrice: 60, packQty: 10, packUnit: 'tin', moqUnits: 50, leadTimeDays: 5 }, // $6.00/unit
          { sku: 'SKU-B', name: 'Olive Oil', linePrice: 120, packQty: 12, packUnit: 'btl', moqUnits: 50, leadTimeDays: 5 }, // $10.00/unit
        ],
      },
      {
        id: 'v_eu',
        vendorName: 'Euro Direct',
        currency: 'EUR',
        shippingPct: 5,
        vatOrDutyPct: 5, // +10% landed
        paymentTerms: 'Net 45',
        lines: [
          // EUR 7.00/unit * 1.09 * 1.10 = $8.393 (more expensive)
          { sku: 'SKU-A', name: 'Matcha Tin', linePrice: 70, packQty: 10, packUnit: 'tin', moqUnits: 50, leadTimeDays: 10 },
          // EUR 6.00/unit * 1.09 * 1.10 = $7.194 (cheaper than $10.00!)
          { sku: 'SKU-B', name: 'Olive Oil', linePrice: 72, packQty: 12, packUnit: 'btl', moqUnits: 50, leadTimeDays: 10 },
        ],
      },
    ],
  });

  // US wins SKU-A ($600), EU wins SKU-B ($719.40) => Optimal Split = $1,319.40
  // Single vendor US = $1,600.00; Single vendor EU = $1,558.70 => Best single = $1,558.70
  assert.equal(result.rows[0].winningVendorId, 'v_us');
  assert.equal(result.rows[1].winningVendorId, 'v_eu');
  assert.equal(result.optimalSplitTotalBase, 1319.4);
  assert.ok(result.splitSavingsBase > 200);

  const poCsv = generateVendorPoCsv('Euro Direct', result, 'v_eu');
  assert.match(poCsv, /SKU-B/);
  assert.doesNotMatch(poCsv, /SKU-A/);

  const moqResult = levelRfqQuotes({
    baseCurrency: 'USD',
    basket: [{ sku: 'SKU-M', normalizedSku: 'SKUM', name: 'Bulk Sea Salt', orderQtyUnits: 20 }],
    quotes: [
      {
        id: 'v_moq',
        vendorName: 'Bulk Co',
        currency: 'USD',
        shippingPct: 0,
        vatOrDutyPct: 0,
        paymentTerms: 'Net 30',
        lines: [
          { sku: 'SKU-M', name: 'Bulk Sea Salt', linePrice: 50, packQty: 10, packUnit: 'bag', moqUnits: 60, leadTimeDays: 4 },
        ],
      },
    ],
  });
  // $5.00/unit * MOQ 60 = $300 total (uplifted from 20 units)
  assert.equal(moqResult.vendorTotals[0].moqUpliftCount, 1);
  assert.equal(moqResult.vendorTotals[0].coveredSkuCount, moqResult.vendorTotals[0].totalBasketSkus);
  assert.equal(moqResult.vendorTotals[0].fullBasketCostBase, 300);
});

test('Phase 6: evaluateStoreMargins catches BOM bundle margin floor breach and formats ERP CSV exports', () => {
  const summary = evaluateStoreMargins(
    [
      {
        id: 'p1',
        storeSku: 'SHOP-BREW-32',
        title: 'Cold Brew Single Bottle',
        channel: 'Shopify',
        retailPrice: 4.5,
        monthlyUnitsSold: 200,
        currency: 'USD',
        components: [{ supplierSku: 'NSF-0014', unitsPerRetailItem: 1 }],
      },
      {
        id: 'p2',
        storeSku: 'CAFE-MORNING-KIT',
        title: 'Morning Barista Gift Box (2x Cold Brew + 1x Almond Butter)',
        channel: 'Menu / Bundle',
        retailPrice: 12.0,
        monthlyUnitsSold: 80,
        currency: 'USD',
        components: [
          { supplierSku: 'NSF-0014', unitsPerRetailItem: 2 },
          { supplierSku: 'NSF-0029', unitsPerRetailItem: 1 },
        ],
      },
    ],
    {
      NSF14: { oldUnitCost: 1.85, newUnitCost: 2.4, currency: 'USD' },
      NSF29: { oldUnitCost: 1.9, newUnitCost: 2.4, currency: 'USD' },
    },
    50 // 50% margin floor
  );

  // p1: newCogs = 2.40, retail = 4.50 => margin = 46.67% (< 50% breach!)
  // p2: newCogs = 2*2.40 + 2.40 = 7.20, retail = 12.00 => margin = 40.00% (< 50% breach!)
  assert.equal(summary.breachedCount, 2);
  assert.ok(summary.monthlyProfitErosion < 0);

  const shopify = generateErpExportCsv({
    format: 'shopify_cogs',
    vendorName: 'NorthStar',
    products: summary.products,
  });
  assert.match(shopify.csv, /Variant SKU,Title,Variant Price,Cost per item/);
  assert.match(shopify.csv, /CAFE-MORNING-KIT/);

  const xero = generateErpExportCsv({
    format: 'xero_bills',
    vendorName: 'NorthStar',
    products: summary.products,
  });
  assert.match(xero.csv, /\*ContactName,\*InvoiceNumber/);
});

test('Invoice Guard parses EU fractional qty cleanly and avoids false surcharge alerts on packaged SKUs', () => {
  const rateCard = SAMPLE_VENDOR_BUNDLES[0].snapshots[2];
  const parsed = parseInvoiceRows([
    ['SKU', 'Description', 'Qty', 'Price', 'Pack'],
    ['NSF-115', 'Raw Wildflower Honey', '1,5', '$42.00', '12'],
    ['BAG-99', 'Delivery Bag 50pk', '2', '$18.00', '50'],
    ['', 'Unapproved Fuel & Handling Surcharge', '1', '$45.00', '1'],
  ]);

  assert.equal(parsed.lines[0].qtyBilled, 1.5);
  assert.equal(parsed.lines[1].isSurcharge, false);
  assert.equal(parsed.lines[2].isSurcharge, true);

  const audit = auditInvoiceAgainstRateCard({
    invoiceNumber: 'INV-EU-501',
    invoiceDate: '2026-11-01',
    vendorName: 'NorthStar',
    rateCard,
    lines: parsed.lines,
  });

  const bagLine = audit.lines.find((l) => l.sku === 'BAG-99');
  assert.ok(bagLine);
  assert.equal(bagLine.status, 'unlisted_sku');
  assert.equal(audit.surchargeLineCount, 1);
  assert.equal(audit.unlistedLineCount, 1);
  assert.equal(audit.totalAgreed, 99); // 1.5*42 + 2*18 = 63 + 36
});

test('buildRfqFromDiff uses supplied live ECB FX rates for competitor benchmarks', () => {
  const diff = {
    rows: [
      {
        id: 'r1',
        status: 'hike' as const,
        matchMethod: 'exact_sku' as const,
        sku: 'SKU-FX-1',
        oldSku: 'SKU-FX-1',
        newSku: 'SKU-FX-1',
        name: 'Specialty Olive Oil',
        oldItem: {
          rowId: 'old_1',
          sourceRowNumber: 2,
          rawSku: 'SKU-FX-1',
          normalizedSku: 'SKUFX1',
          name: 'Specialty Olive Oil',
          rawPrice: '$20.00',
          price: 20,
          currency: 'USD',
          packQty: 10,
          packUnit: 'unit',
          packSource: 'column' as const,
          unitCost: 2,
        },
        newItem: {
          rowId: 'new_1',
          sourceRowNumber: 2,
          rawSku: 'SKU-FX-1',
          normalizedSku: 'SKUFX1',
          name: 'Specialty Olive Oil',
          rawPrice: '$24.00',
          price: 24,
          currency: 'USD',
          packQty: 10,
          packUnit: 'unit',
          packSource: 'column' as const,
          unitCost: 2.4,
        },
        priceDelta: 4,
        priceDeltaPct: 20,
        unitCostDelta: 0.4,
        unitCostDeltaPct: 20,
        packChanged: false,
        extremeAnomaly: false,
        currency: 'USD',
      },
    ],
    exceptions: [],
    summary: {
      totalCompared: 1,
      matchedCount: 1,
      hikeCount: 1,
      shrinkflationCount: 0,
      dropCount: 0,
      packOnlyCount: 0,
      addedCount: 0,
      removedCount: 0,
      unchangedCount: 0,
      exceptionCount: 0,
      extremeAnomalyCount: 0,
      avgUnitChangePct: 20,
      maxUnitHikePct: 20,
      primaryCurrency: 'USD',
      oldCurrency: 'USD',
      newCurrency: 'USD',
      currencyMismatch: false,
    },
  };

  const rfqLive = buildRfqFromDiff(diff, 'Test Vendor', { USD: 1, EUR: 1.25, GBP: 1.3 });
  const altEuroLive = rfqLive.quotes.find((q) => q.currency === 'EUR');
  const rfqDefault = buildRfqFromDiff(diff, 'Test Vendor');
  const altEuroDefault = rfqDefault.quotes.find((q) => q.currency === 'EUR');
  assert.ok(altEuroLive && altEuroDefault);
  assert.equal(altEuroLive.lines[0].linePrice, 17.09); // Math.round(((2.4 * 0.89 / 1.25) * 10) * 100) / 100
  assert.notEqual(altEuroLive.lines[0].linePrice, altEuroDefault.lines[0].linePrice);
});

