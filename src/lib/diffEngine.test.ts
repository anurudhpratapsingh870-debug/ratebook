import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNameSimilarity,
  computePriceDiff,
  detectHeaderRow,
  extractPackInfo,
  generateDiffCsv,
  generatePushbackEmail,
  inferColumnMapping,
  normalizeSku,
  parseLocalizedPrice,
} from './diffEngine';

test('detectHeaderRow skips vendor banner and preamble rows', () => {
  const rows = [
    ['ACME WHOLESALE SUPPLY INC.', '', '', ''],
    ['Effective Date: Oct 1, 2026', '', '', ''],
    ['', '', '', ''],
    ['SKU', 'Product Description', 'Wholesale Price', 'Case Pack'],
    ['ACM-01', 'Widget Alpha', '$24.00', '12'],
  ];
  assert.equal(detectHeaderRow(rows), 3);
});

test('normalizeSku removes punctuation, spaces, and leading zeros consistently', () => {
  assert.equal(normalizeSku('NSF-0042'), 'NSF42');
  assert.equal(normalizeSku('nsf 42'), 'NSF42');
  assert.equal(normalizeSku('NSF/108'), 'NSF108');
  assert.equal(normalizeSku('00412'), '412');
  assert.equal(normalizeSku('412'), '412');
});

test('parseLocalizedPrice parses US, EU comma-decimal, and currency symbols accurately', () => {
  assert.deepEqual(parseLocalizedPrice('$1,240.50'), { value: 1240.5, currency: 'USD' });
  assert.deepEqual(parseLocalizedPrice('€1.240,50'), { value: 1240.5, currency: 'EUR' });
  assert.deepEqual(parseLocalizedPrice('€18,90'), { value: 18.9, currency: 'EUR' });
  assert.deepEqual(parseLocalizedPrice('£42.00'), { value: 42, currency: 'GBP' });
  assert.deepEqual(parseLocalizedPrice('N/A'), { value: null, currency: '' });
});

test('extractPackInfo detects shrinkflation pack quantities from columns and inline descriptions', () => {
  assert.equal(extractPackInfo('12', 'Cold Brew', 'bottle').qty, 12);
  assert.equal(extractPackInfo('Case of 24', 'Almond Butter', 'jar').qty, 24);
  assert.equal(extractPackInfo('', 'Sparkling Water 12x500ml', '').qty, 12);
  assert.equal(extractPackInfo('', 'Coffee Pods 24/cs', '').qty, 24);
  assert.equal(extractPackInfo('', 'Single Bottle 500ml', '').qty, 1);
});

test('computePriceDiff catches hidden shrinkflation, SKU drift, extreme anomalies, duplicates, and fuzzy matches', () => {
  const oldRows = [
    ['SKU', 'Product Name', 'Price', 'Pack Qty'],
    ['A-001', 'Cold Brew Concentrate 32oz', '$24.00', '12'],
    ['A-002', 'Matcha Tin 100g', '$50.00', '10'],
    ['A-003', 'Sea Salt Flakes', '$10.00', '6'],
    ['A-004', 'Oat Milk 1L', '$20.00', '12'],
    ['A-005', 'Aged Balsamic Vinegar Modena 500ml', '$60.00', '6'],
  ];

  const newRows = [
    ['Item Code', 'Description', 'Wholesale Price', 'Case Pack'],
    // Shrinkflation: price flat $24, pack 12 -> 10 (+20% unit cost)
    ['A-001', 'Cold Brew Concentrate 32oz', '$24.00', '10'],
    // Normalized SKU drift (A 2 -> A-002) + 10% hike
    ['A 2', 'Matcha Tin 100g', '$55.00', '10'],
    // Extreme anomaly typo ($10 -> $100)
    ['A-003', 'Sea Salt Flakes', '$100.00', '6'],
    // Duplicate SKU in updated sheet
    ['A-004', 'Oat Milk 1L Tier 1', '$22.00', '12'],
    ['A-004', 'Oat Milk 1L Tier 2', '$19.00', '12'],
    // Renamed SKU candidate
    ['A-005-NEW', 'Aged Balsamic Vinegar Modena 500ml Reserve', '$66.00', '6'],
  ];

  const oldMap = inferColumnMapping(oldRows[0], oldRows.slice(1));
  const newMap = inferColumnMapping(newRows[0], newRows.slice(1));

  const diff = computePriceDiff({
    oldRows,
    oldHeaderRowIndex: 0,
    oldMapping: oldMap,
    newRows,
    newHeaderRowIndex: 0,
    newMapping: newMap,
  });

  const shrink = diff.rows.find((r) => r.sku === 'A-001');
  assert.ok(shrink);
  assert.equal(shrink.status, 'shrinkflation');
  assert.equal(shrink.unitCostDeltaPct, 20);

  const drifted = diff.rows.find((r) => r.oldSku === 'A-002');
  assert.ok(drifted);
  assert.equal(drifted.matchMethod, 'normalized_sku');
  assert.equal(drifted.status, 'hike');
  assert.equal(drifted.unitCostDeltaPct, 10);

  const typo = diff.rows.find((r) => r.sku === 'A-003');
  assert.ok(typo);
  assert.equal(typo.extremeAnomaly, true);
  assert.ok(diff.summary.avgUnitChangePct < 30, 'Extreme typo anomaly should not distort average');

  assert.ok(diff.exceptions.some((e) => e.type === 'duplicate_sku'));
  const fuzzy = diff.exceptions.find((e) => e.type === 'fuzzy_candidate');
  assert.ok(fuzzy && fuzzy.oldItem && fuzzy.newItem);

  // Confirming fuzzy match merges the renamed SKU into the live diff
  const resolved = computePriceDiff({
    oldRows,
    oldHeaderRowIndex: 0,
    oldMapping: oldMap,
    newRows,
    newHeaderRowIndex: 0,
    newMapping: newMap,
    confirmedFuzzyMatches: { [fuzzy.oldItem.rowId]: fuzzy.newItem.rowId },
  });
  const merged = resolved.rows.find((r) => r.newSku === 'A-005-NEW');
  assert.ok(merged);
  assert.equal(merged.matchMethod, 'fuzzy_confirmed');
  assert.equal(merged.status, 'hike');
  assert.equal(merged.unitCostDeltaPct, 10);
});

test('computePriceDiff detects currency mismatch between USD and EUR catalogs', () => {
  const oldRows = [
    ['SKU', 'Name', 'Price'],
    ['X1', 'Item One', '$10.00'],
  ];
  const newRows = [
    ['SKU', 'Name', 'Price'],
    ['X1', 'Item One', '€10,00'],
  ];
  const diff = computePriceDiff({
    oldRows,
    oldHeaderRowIndex: 0,
    oldMapping: inferColumnMapping(oldRows[0], oldRows.slice(1)),
    newRows,
    newHeaderRowIndex: 0,
    newMapping: inferColumnMapping(newRows[0], newRows.slice(1)),
  });
  assert.equal(diff.summary.currencyMismatch, true);
  assert.ok(diff.exceptions.some((e) => e.type === 'currency_mismatch'));
});

test('CSV export and pushback email generation produce clean output', () => {
  const oldRows = [
    ['SKU', 'Name', 'Price', 'Pack'],
    ['S-1', 'Coffee, Organic "Dark"', '$20.00', '10'],
  ];
  const newRows = [
    ['SKU', 'Name', 'Price', 'Pack'],
    ['S-1', 'Coffee, Organic "Dark"', '$20.00', '8'],
  ];
  const diff = computePriceDiff({
    oldRows,
    oldHeaderRowIndex: 0,
    oldMapping: inferColumnMapping(oldRows[0], oldRows.slice(1)),
    newRows,
    newHeaderRowIndex: 0,
    newMapping: inferColumnMapping(newRows[0], newRows.slice(1)),
  });

  const csv = generateDiffCsv(diff.rows, 'hikes_only');
  assert.ok(csv.includes('SHRINKFLATION'));
  assert.ok(csv.includes('"Coffee, Organic ""Dark"""'));

  const email = generatePushbackEmail(diff.rows, 'NorthStar', 'USD');
  assert.ok(email.body.includes('+25.0%'));
  assert.ok(email.body.includes('pack size reduced from 10 to 8'));
  assert.ok(computeNameSimilarity('Aged Balsamic Modena', 'Aged Balsamic Modena Reserve') > 0.7);
});

test('weight and volume shrinkflation (1kg -> 800g, 12x500ml -> 12x400ml) is flagged accurately', () => {
  const oldRows = [
    ['SKU', 'Name', 'Price', 'Currency'],
    ['ESP-1', 'Espresso Beans 1kg Bag', '$24.00', '1'],
    ['WAT-1', 'Sparkling Water 12x500ml Case', '$18.00', 'USD'],
  ];
  const newRows = [
    ['SKU', 'Name', 'Price', 'Currency'],
    ['ESP-1', 'Espresso Beans 800g Bag', '$24.00', '1'],
    ['WAT-1', 'Sparkling Water 12x400ml Case', '$18.00', 'USD'],
    ['SHIFT-1', 'Extra Unquoted Comma Row', '$10.00', 'USD', 'extra-cell', 'another-cell'],
  ];
  const diff = computePriceDiff({
    oldRows,
    oldHeaderRowIndex: 0,
    oldMapping: inferColumnMapping(oldRows[0], oldRows.slice(1)),
    newRows,
    newHeaderRowIndex: 0,
    newMapping: inferColumnMapping(newRows[0], newRows.slice(1)),
  });

  // Numeric currency "1" must be ignored in favor of "$" -> USD
  assert.equal(diff.summary.currencyMismatch, false);
  assert.equal(diff.summary.oldCurrency, 'USD');
  assert.ok(diff.exceptions.some((e) => e.type === 'unaligned_columns'));

  const beans = diff.rows.find((r) => r.sku === 'ESP-1');
  assert.ok(beans);
  assert.equal(beans.status, 'shrinkflation');
  assert.ok(beans.netContentShrinkNote);
  assert.ok((beans.unitCostDeltaPct ?? 0) > 24);

  const water = diff.rows.find((r) => r.sku === 'WAT-1');
  assert.ok(water);
  assert.equal(water.status, 'shrinkflation');
  assert.ok((water.unitCostDeltaPct ?? 0) > 24);
  assert.equal(beans.oldNormalizedRateLabel, '$24.00/kg');
  assert.equal(beans.newNormalizedRateLabel, '$30.00/kg');
});

test('reversed multipliers and European comma-decimal net content parse accurately', () => {
  assert.equal(extractPackInfo('', 'Olive Oil 500ml x 12', '').qty, 12);
  assert.equal(extractPackInfo('', 'Sparkling Juice 12x1,5L', '').qty, 12);
  assert.equal(extractPackInfo('1,5', 'Bulk Flour', 'kg').qty, 1.5);

  const diff = computePriceDiff({
    oldRows: [
      ['SKU', 'Name', 'Price'],
      ['OIL-1', 'Olive Oil 500ml x 12', '€48,00'],
    ],
    oldHeaderRowIndex: 0,
    oldMapping: inferColumnMapping(['SKU', 'Name', 'Price'], []),
    newRows: [
      ['SKU', 'Name', 'Price'],
      ['OIL-1', 'Olive Oil 400ml x 12', '€48,00'],
    ],
    newHeaderRowIndex: 0,
    newMapping: inferColumnMapping(['SKU', 'Name', 'Price'], []),
  });

  const oil = diff.rows.find((r) => r.sku === 'OIL-1');
  assert.ok(oil);
  assert.equal(oil.status, 'shrinkflation');
  assert.equal(oil.oldItem?.packQty, 12);
  assert.equal(oil.newItem?.packQty, 12);
  assert.equal(oil.unitCostDeltaPct, 25);
  assert.equal(oil.oldNormalizedRateLabel, '€8.00/L');
  assert.equal(oil.newNormalizedRateLabel, '€10.00/L');
});
