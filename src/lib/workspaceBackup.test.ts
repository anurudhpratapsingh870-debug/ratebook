import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceBackupBundle,
  parseWorkspaceBackupJson,
} from './workspaceBackup';
import { escapeCsvCell, computePriceDiff } from './diffEngine';
import { auditInvoiceAgainstRateCard } from './invoiceGuard';
import { applySkuCrosswalk, evaluateStoreMargins } from './marginAndErp';
import {
  buildBaselineInvoiceForSnapshot,
  buildDisputesRecoveryCsv,
  buildRfqFromDiff,
} from './pipelineAdapters';
import { parseTabularPaste } from './fileParser';
import { snapshotToRfqVendorQuote } from './rfqLeveling';
import { buildSkuPriceHistory, type CatalogSnapshotRecord } from './vendorHistory';
import { DEFAULT_WORKSPACE_SETTINGS } from './sampleSuiteData';

test('escapeCsvCell neutralizes formula injection while preserving valid numbers', () => {
  // Formula injections must be single-quote escaped
  assert.equal(escapeCsvCell('=SUM(A1:A10)'), "'=SUM(A1:A10)");
  assert.equal(escapeCsvCell('+cmd|/c calc'), "'+cmd|/c calc");
  // If cell contains commas, CSV standard surrounds with quotes
  assert.equal(escapeCsvCell('@SUM(1,2)'), `"'@SUM(1,2)"`);
  assert.equal(escapeCsvCell('@cmd'), "'@cmd");
  assert.equal(escapeCsvCell('\tcmd'), "'\tcmd");
  assert.equal(escapeCsvCell('\rcmd'), `"'\\rcmd"`.replace('\\r', '\r'));
  assert.equal(escapeCsvCell('-cmd|/c calc'), "'-cmd|/c calc");

  // Legitimate numbers and text should be untouched
  assert.equal(escapeCsvCell('-12.50'), '-12.50');
  assert.equal(escapeCsvCell('-0.05'), '-0.05');
  assert.equal(escapeCsvCell('100.00'), '100.00');
  assert.equal(escapeCsvCell('Espresso Roast Whole Bean 1kg'), 'Espresso Roast Whole Bean 1kg');
  assert.equal(escapeCsvCell(12.99), '12.99');
  assert.equal(escapeCsvCell(null), '');
});

test('buildWorkspaceBackupBundle and parseWorkspaceBackupJson round-trip perfectly', () => {
  const dummyVendors = [
    {
      id: 'vnd_test_1',
      ownerId: 'usr_guest',
      name: 'Pacific Specialty Roasters',
      category: 'Coffee',
      currency: 'USD',
      contactEmail: 'orders@pacificroast.com',
      notes: '',
      defaultMapping: { sku: 0, name: 1, price: 2, packQty: null, unit: null, currency: null },
      snapshotCount: 1,
      latestSnapshotDate: '2026-01-01',
      latestSkuCount: 1,
    },
  ];

  const dummySnapshots: Record<string, CatalogSnapshotRecord[]> = {
    vnd_test_1: [
      {
        id: 'snap_1',
        ownerId: 'usr_guest',
        vendorId: 'vnd_test_1',
        label: '2026 Q1 Wholesale',
        effectiveDate: '2026-01-01',
        fileName: 'pacific_2026_q1.xlsx',
        currency: 'USD',
        skuCount: 1,
        items: [
          {
            rawSku: 'PSR-ESP-1KG',
            normalizedSku: 'PSR-ESP-1KG',
            name: 'Organic Espresso Roast',
            price: 18.5,
            packQty: 1,
            packUnit: 'kg',
            unitCost: 18.5,
            currency: 'USD',
            netContentTotal: 1000,
            netContentDimension: 'mass',
            netContentDisplay: '1000g',
          },
        ],
      },
    ],
  };

  const dummyDrafts = {
    rfqBasket: [],
    rfqQuotes: [],
    rfqSourceLabel: 'Test Basket',
    storeProducts: [],
    savedRfqScenarios: [
      {
        id: 'scen_1',
        name: 'Spring Peak Reorder',
        createdAtIso: '2026-04-01T00:00:00.000Z',
        baseCurrency: 'USD',
        sourceLabel: 'Test Basket',
        basket: [],
        quotes: [],
      },
    ],
    skuCrosswalk: [
      {
        storeSku: 'POS-COFFEE-01',
        supplierSku: 'PSR-ESP-1KG',
        note: 'Pacific Specialty Roasters 1:1',
        updatedAtIso: '2026-04-01T00:00:00.000Z',
      },
    ],
    invoiceAuditHistory: [
      {
        id: 'aud_1',
        invoiceNumber: 'INV-9921',
        invoiceDate: '2026-04-10',
        vendorId: 'vnd_test_1',
        vendorName: 'Pacific Specialty Roasters',
        rateCardId: 'snap_1',
        rateCardLabel: '2026 Q1 Wholesale',
        currency: 'USD',
        totalBilled: 185.0,
        totalAgreed: 185.0,
        totalOvercharge: 0,
        overchargeLineCount: 0,
        surchargeLineCount: 0,
        status: 'verified' as const,
        note: 'Clean match',
        auditedAtIso: '2026-04-10T12:00:00.000Z',
        lines: [],
      },
    ],
  };

  const bundle = buildWorkspaceBackupBundle({
    vendors: dummyVendors,
    snapshotsByVendor: dummySnapshots,
    volumesByVendor: { vnd_test_1: { 'PSR-ESP-1KG': 25 } },
    disputes: [],
    workspaceSettings: {
      ...DEFAULT_WORKSPACE_SETTINGS,
      monthlyAiExtractions: 3,
      inboundWebhookToken: 'whsec_test_token_123',
    },
    drafts: dummyDrafts,
  });

  assert.equal(bundle.format, 'ratebook_workspace_backup');
  assert.equal(bundle.version, 1);
  assert.ok(bundle.checksum.startsWith('rbk_'));
  assert.equal(bundle.vendors.length, 1);
  assert.equal(bundle.workspaceSettings?.monthlyAiExtractions, 3);
  assert.equal(bundle.drafts?.savedRfqScenarios?.length, 1);
  assert.equal(bundle.drafts?.skuCrosswalk?.length, 1);
  assert.equal(bundle.drafts?.invoiceAuditHistory?.length, 1);

  // Stringify and parse
  const jsonStr = JSON.stringify(bundle);
  const restored = parseWorkspaceBackupJson(jsonStr);

  assert.equal(restored.format, 'ratebook_workspace_backup');
  assert.equal(restored.vendors[0].name, 'Pacific Specialty Roasters');
  assert.equal(restored.snapshotsByVendor?.vnd_test_1[0].items[0].netContentDisplay, '1000g');
  assert.equal(restored.drafts?.skuCrosswalk?.[0].storeSku, 'POS-COFFEE-01');
  assert.equal(restored.drafts?.invoiceAuditHistory?.[0].invoiceNumber, 'INV-9921');
});

test('parseWorkspaceBackupJson rejects malformed non-backup JSON payloads', () => {
  assert.throws(() => {
    parseWorkspaceBackupJson('{"someOther": "json"}');
  }, /not a valid RateBook workspace backup/);

  assert.throws(() => {
    parseWorkspaceBackupJson('not valid json at all');
  }, /Failed to parse/);
});

test('computePriceDiff supports FX-normalized currency conversion', () => {
  const oldRows = [
    ['SKU', 'Product', 'Price', 'Currency'],
    ['SKU-EUR-1', 'European Grinder Burr', '100', 'EUR'],
  ];
  const newRows = [
    ['SKU', 'Product', 'Price', 'Currency'],
    ['SKU-EUR-1', 'European Grinder Burr', '110', 'EUR'],
  ];
  const mapping = {
    sku: 0,
    name: 1,
    price: 2,
    packQty: null,
    unit: null,
    currency: 3,
  };

  // FX rates where 1 EUR = 1.08 USD, so rateToUsd for EUR is 1.08
  const fxRatesToUsd = { EUR: 1.08, USD: 1.0 };

  const diffNormalized = computePriceDiff({
    oldRows,
    oldHeaderRowIndex: 0,
    oldMapping: mapping,
    newRows,
    newHeaderRowIndex: 0,
    newMapping: mapping,
    normalizeToCurrency: 'USD',
    fxRatesToUsd,
  });

  assert.equal(diffNormalized.summary.fxNormalizedToCurrency, 'USD');
  assert.equal(diffNormalized.summary.primaryCurrency, 'USD');
  // 100 EUR converted to 108 USD, 110 EUR converted to 118.8 USD -> priceDelta = +10.8 USD
  assert.equal(diffNormalized.rows[0].priceDelta, 10.8);
  assert.equal(diffNormalized.rows[0].currency, 'USD');
});

test('buildSkuPriceHistory detects shrinkflation across consecutive snapshots', () => {
  const snapshots: CatalogSnapshotRecord[] = [
    {
      id: 'snap_v1',
      ownerId: 'usr_guest',
      vendorId: 'vnd_beans',
      label: '2025 Q4',
      effectiveDate: '2025-10-01',
      fileName: 'v1.csv',
      currency: 'USD',
      skuCount: 1,
      items: [
        {
          rawSku: 'COF-1',
          normalizedSku: 'COF1',
          name: 'House Blend 1kg Bag',
          price: 20.0,
          packQty: 1,
          packUnit: 'bag',
          unitCost: 20.0,
          currency: 'USD',
          netContentTotal: 1000,
          netContentDimension: 'mass',
          netContentDisplay: '1000g',
        },
      ],
    },
    {
      id: 'snap_v2',
      ownerId: 'usr_guest',
      vendorId: 'vnd_beans',
      label: '2026 Q1',
      effectiveDate: '2026-01-01',
      fileName: 'v2.csv',
      currency: 'USD',
      skuCount: 1,
      items: [
        {
          rawSku: 'COF-1',
          normalizedSku: 'COF1',
          name: 'House Blend 800g Bag',
          price: 20.0,
          packQty: 1,
          packUnit: 'bag',
          unitCost: 20.0, // Same nominal price
          currency: 'USD',
          netContentTotal: 800, // Reduced from 1000g to 800g (-20%)
          netContentDimension: 'mass',
          netContentDisplay: '800g',
        },
      ],
    },
  ];

  const hist = buildSkuPriceHistory(snapshots, 'COF-1');
  assert.ok(hist !== null);
  assert.equal(hist.normalizedSku, 'COF1');
  assert.equal(hist.points.length, 2);
  assert.equal(hist.packShrinkDetected, true);
  assert.equal(hist.hikeEvents, 1);
});

test('applySkuCrosswalk resolves unmapped store SKUs and evaluateStoreMargins preserves BOM components', () => {
  const products = [
    {
      id: 'p1',
      storeSku: 'SHOP-ESP-01',
      title: 'House Espresso Retail Bag',
      channel: 'Shopify' as const,
      retailPrice: 34.0,
      monthlyUnitsSold: 40,
      currency: 'USD',
      components: [{ supplierSku: 'SHOP-ESP-01', unitsPerRetailItem: 1 }],
    },
    {
      id: 'p2',
      storeSku: 'BND-CAFE',
      title: 'Cafe Bundle',
      channel: 'Menu / Bundle' as const,
      retailPrice: 55.0,
      monthlyUnitsSold: 20,
      currency: 'USD',
      components: [
        { supplierSku: 'PSR-ESP-1KG', unitsPerRetailItem: 1 },
        { supplierSku: 'PSR-SYR-01', unitsPerRetailItem: 2 },
      ],
    },
  ];

  const mapped = applySkuCrosswalk(products, [
    {
      storeSku: 'SHOP-ESP-01',
      supplierSku: 'PSR-ESP-1KG',
      updatedAtIso: '2026-04-01T00:00:00.000Z',
    },
  ]);

  assert.equal(mapped[0].components[0].supplierSku, 'PSR-ESP-1KG');
  assert.equal(mapped[1].components.length, 2);

  const summary = evaluateStoreMargins(
    mapped,
    {
      PSRESP1KG: { oldUnitCost: 16.0, newUnitCost: 18.5, currency: 'USD' },
      PSRSYR1: { oldUnitCost: 4.0, newUnitCost: 5.0, currency: 'USD' },
    },
    48
  );

  assert.equal(summary.products.length, 2);
  const bundle = summary.products.find((p) => p.id === 'p2');
  assert.ok(bundle);
  assert.equal(bundle.components.length, 2);
  assert.equal(bundle.newCogs, 28.5);
});

test('auditInvoiceAgainstRateCard enforces tolerances, FX alignment, header reconciliation, and baseline zero-overcharge', () => {
  const rateCard: CatalogSnapshotRecord = {
    id: 'snap_rc_1',
    ownerId: 'u1',
    vendorId: 'v1',
    label: 'Q1 Approved EUR',
    effectiveDate: '2026-01-01',
    fileName: 'rc.csv',
    currency: 'EUR',
    skuCount: 1,
    items: [
      {
        rawSku: 'EUR-100',
        normalizedSku: 'EUR100',
        name: 'Alpine Syrup',
        price: 100,
        packQty: 10,
        packUnit: 'bottle',
        unitCost: 10,
        currency: 'EUR',
      },
    ],
  };

  // Baseline invoice must produce zero overcharges
  const baseline = buildBaselineInvoiceForSnapshot(rateCard, 'Alpine');
  const cleanAudit = auditInvoiceAgainstRateCard({
    invoiceNumber: baseline.invoiceNumber,
    invoiceDate: baseline.invoiceDate,
    vendorName: 'Alpine',
    rateCard,
    lines: baseline.lines,
    currency: 'EUR',
  });
  assert.equal(cleanAudit.totalOvercharge, 0);
  assert.equal(cleanAudit.cleanMatchCount, 1);

  // Cross-currency USD invoice vs EUR rate card with tolerance + header math check
  const fxAudit = auditInvoiceAgainstRateCard({
    invoiceNumber: 'INV-FX-1',
    invoiceDate: '2026-04-12',
    vendorName: 'Alpine',
    rateCard,
    lines: [
      {
        id: 'l1',
        sku: 'EUR-100',
        description: 'Alpine Syrup',
        qtyBilled: 2,
        billedLinePrice: 108.5, // 100 EUR * 1.08 = 108 USD -> +0.50 USD / line -> within 1% tolerance
        packQty: 10,
        packUnit: 'bottle',
      },
    ],
    currency: 'USD',
    statedSubtotal: 220.0, // Actual sum is 217.0 -> delta = 3.0
    toleranceAmount: 0.05,
    tolerancePct: 1.0,
    fxRatesToUsd: { EUR: 1.08, USD: 1.0 },
  });

  assert.equal(fxAudit.fxRateUsed, 1.08);
  assert.equal(fxAudit.lines[0].status, 'matched');
  assert.equal(fxAudit.headerReconDelta, -3);
});

test('buildRfqFromDiff pulls real workspace vendors without synthetic benchmarks when disabled', () => {
  const diff = computePriceDiff({
    oldRows: [
      ['SKU', 'Name', 'Price', 'Pack'],
      ['SKU-1', 'Matcha Tin', '50.00', '10'],
    ],
    oldHeaderRowIndex: 0,
    oldMapping: { sku: 0, name: 1, price: 2, packQty: 3, unit: null, currency: null },
    newRows: [
      ['SKU', 'Name', 'Price', 'Pack'],
      ['SKU-1', 'Matcha Tin', '62.00', '10'],
    ],
    newHeaderRowIndex: 0,
    newMapping: { sku: 0, name: 1, price: 2, packQty: 3, unit: null, currency: null },
  });

  const altVendor = {
    id: 'v_alt',
    ownerId: 'u1',
    name: 'Kyoto Direct',
    category: 'Tea',
    currency: 'USD',
    contactEmail: '',
    notes: '',
    defaultMapping: { sku: 0, name: 1, price: 2, packQty: 3, unit: null, currency: null },
    snapshotCount: 1,
    latestSnapshotDate: '2026-03-01',
    latestSkuCount: 1,
    isSamplePreview: false,
  };
  const altSnap: CatalogSnapshotRecord = {
    id: 'snap_alt',
    ownerId: 'u1',
    vendorId: 'v_alt',
    label: 'Spring 2026',
    effectiveDate: '2026-03-01',
    fileName: 'kyoto.csv',
    currency: 'USD',
    skuCount: 1,
    items: [
      {
        rawSku: 'SKU-1',
        normalizedSku: 'SKU1',
        name: 'Matcha Tin',
        price: 54.0,
        packQty: 10,
        packUnit: 'tin',
        unitCost: 5.4,
        currency: 'USD',
      },
    ],
  };

  const singleQuote = snapshotToRfqVendorQuote(altVendor, altSnap);
  assert.equal(singleQuote.vendorName, 'Kyoto Direct (Spring 2026)');
  assert.equal(singleQuote.lines[0].linePrice, 54);

  const rfq = buildRfqFromDiff(diff, 'Incumbent Co', { USD: 1 }, {
    savedVendors: [altVendor],
    snapshotsByVendor: { v_alt: [altSnap] },
    includeSampleBenchmarks: false,
  });

  assert.equal(rfq.quotes.length, 2);
  assert.ok(rfq.quotes.some((q) => q.vendorName.includes('Kyoto Direct')));
  assert.ok(!rfq.quotes.some((q) => q.vendorName.includes('Sample Benchmark')));
});

test('parseTabularPaste parses Excel TSV and European semicolon CSV and rejects single-line input', () => {
  const tsv = [
    'SKU\tDescription\tUnit Price\tPack Qty',
    'NS-100\tEspresso Whole Bean 1kg\t$19.50\t6',
    'NS-200\tOat Milk Barista 1L\t$24.00\t12',
  ].join('\n');

  const parsedTsv = parseTabularPaste(tsv, 'Baseline Paste');
  assert.equal(parsedTsv.fileName, 'Baseline_Paste.csv');
  assert.equal(parsedTsv.sourceType, 'csv');
  assert.equal(parsedTsv.detectedCurrency, 'USD');
  assert.equal(parsedTsv.sheets[0].rows.length, 3);
  assert.equal(parsedTsv.sheets[0].rows[1][0], 'NS-100');
  assert.equal(parsedTsv.sheets[0].rows[1][2], '$19.50');

  const euCsv = [
    'Artikelnummer;Bezeichnung;Preis',
    'EU-01;"Kaffeebohne, dunkel";€18,50',
    'EU-02;"Filterpapier 100 Stk";€4,20',
  ].join('\n');
  const parsedEu = parseTabularPaste(euCsv, 'EU Paste');
  assert.equal(parsedEu.detectedCurrency, 'EUR');
  assert.equal(parsedEu.sheets[0].rows[1][1], 'Kaffeebohne, dunkel');
  assert.equal(parsedEu.sheets[0].rows[1][2], '€18,50');

  assert.throws(() => parseTabularPaste('SKU\tPrice', 'Too Short'), /at least a header row/i);
});

test('buildDisputesRecoveryCsv neutralizes formula injection and computes open balance', () => {
  const csv = buildDisputesRecoveryCsv([
    {
      id: 'disp_1',
      ownerId: 'demo',
      vendorId: 'vnd_1',
      vendorName: '=HYPERLINK("http://evil","NorthStar")',
      type: 'invoice_overcharge',
      referenceLabel: 'INV-9001',
      currency: 'USD',
      claimedAmount: 450.25,
      recoveredAmount: 150.0,
      status: 'sent',
      approvalStatus: 'approved',
      counterOfferNote: '+1+1',
      emailSubject: 'Invoice Overcharge Claim',
      emailBody: 'Please credit difference',
      updatedAtIso: '2026-04-02T12:00:00.000Z',
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Open Balance'));
  assert.ok(lines[1].includes(`"'=HYPERLINK(""http://evil"",""NorthStar"")"`));
  assert.ok(lines[1].includes("'+1+1"));
  assert.ok(lines[1].includes('300.25'));
});

