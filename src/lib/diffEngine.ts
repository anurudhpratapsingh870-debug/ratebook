import type {
  CatalogItem,
  ColumnMapping,
  DiffException,
  DiffResult,
  DiffRow,
  DiffStatus,
  MatchMethod,
} from './types';

const HEADER_KEYWORDS: Record<string, RegExp> = {
  sku: /\b(sku|supc|mpc|item\s*(#|no|num|number|code|id)?|part\s*(#|no|number)?|code|upc|ean|gtin|article|catalog\s*#?)\b/i,
  name: /\b(product|description|desc|item\s*name|title|name|article\s*name|commodity)\b/i,
  price: /\b(price|cost|rate|wholesale|unit\s*price|case\s*price|list\s*price|net|amount|ext\.?\s*price|usd|eur|gbp)\b/i,
  pack: /\b(pack|case\s*(size|qty|count|pack)?|qty|quantity|count|ct|units?\s*per|box|carton|inner|uom\s*qty)\b/i,
  unit: /\b(unit|uom|measure|size|weight|format|packaging)\b/i,
  currency: /\b(curr|currency|ccy)\b/i,
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '₹': 'INR',
  '¥': 'JPY',
};

const CURRENCY_CODES = /\b(USD|EUR|GBP|CAD|AUD|INR|CHF|JPY|NZD)\b/i;
const VALID_ISO_CURRENCIES = new Set([
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'CHF', 'JPY', 'NZD',
  'SEK', 'NOK', 'DKK', 'PLN', 'MXN', 'SGD', 'HKD', 'CNY',
]);

export function detectHeaderRow(rows: string[][]): number {
  const limit = Math.min(rows.length, 25);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < limit; i++) {
    const row = rows[i] ?? [];
    const nonEmpty = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (nonEmpty.length < 2) continue;

    let keywordHits = 0;
    const matchedGroups = new Set<string>();
    let numericCells = 0;

    for (const cell of nonEmpty) {
      if (/^[$€£₹]?\s*-?\d[\d.,\s]*%?$/.test(cell)) {
        numericCells++;
      }
      for (const [group, regex] of Object.entries(HEADER_KEYWORDS)) {
        if (regex.test(cell)) {
          keywordHits++;
          matchedGroups.add(group);
        }
      }
    }

    const numericRatio = numericCells / nonEmpty.length;
    const score = matchedGroups.size * 5 + keywordHits * 2 + Math.min(nonEmpty.length, 8) - numericRatio * 10;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

export function inferColumnMapping(headers: string[], sampleRows: string[][]): ColumnMapping {
  const mapping: ColumnMapping = {
    sku: null,
    name: null,
    price: null,
    packQty: null,
    unit: null,
    currency: null,
  };

  const used = new Set<number>();

  const findHeader = (patterns: RegExp[]): number | null => {
    for (const pattern of patterns) {
      const idx = headers.findIndex((h, i) => !used.has(i) && pattern.test(String(h ?? '').trim()));
      if (idx >= 0) {
        used.add(idx);
        return idx;
      }
    }
    return null;
  };

  mapping.sku = findHeader([
    /^(sku|supc|mpc|item\s*code|item\s*#|item\s*no\.?|part\s*#|part\s*no\.?|product\s*code|vendor\s*code|article\s*#?)$/i,
    /\b(sku|supc|mpc|item\s*#|item\s*code|part\s*#|code|upc|ean|gtin|article)\b/i,
  ]);

  mapping.price = findHeader([
    /^(wholesale\s*price|list\s*price|case\s*price|net\s*price|price|cost|rate|unit\s*price)$/i,
    /\b(wholesale|list\s*price|case\s*price|price|cost|rate|net)\b/i,
  ]);

  mapping.packQty = findHeader([
    /^(pack\s*size|pack\s*qty|case\s*pack|case\s*qty|case\s*count|pack|qty|units\s*per\s*case|count)$/i,
    /\b(pack|case\s*qty|case\s*size|case\s*count|qty|count|ct|carton|inner)\b/i,
  ]);

  mapping.name = findHeader([
    /^(product\s*name|item\s*name|description|product|title|name|item\s*description)$/i,
    /\b(description|product|title|name|desc|item)\b/i,
  ]);

  mapping.currency = findHeader([/^(currency|curr|ccy)$/i, /\b(currency|ccy)\b/i]);

  mapping.unit = findHeader([/^(unit|uom|unit\s*of\s*measure|packaging|format)$/i, /\b(unit|uom|measure|format)\b/i]);

  // Heuristic fallback for price if headers were missing or unusual
  if (mapping.price === null && sampleRows.length > 0) {
    let bestCol: number | null = null;
    let bestHits = 0;
    const colCount = Math.max(headers.length, ...sampleRows.slice(0, 10).map((r) => r.length));
    for (let c = 0; c < colCount; c++) {
      if (used.has(c)) continue;
      let hits = 0;
      for (const row of sampleRows.slice(0, 15)) {
        const parsed = parseLocalizedPrice(String(row[c] ?? ''));
        if (parsed.value !== null && parsed.value > 0) hits++;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestCol = c;
      }
    }
    if (bestCol !== null && bestHits >= 2) {
      mapping.price = bestCol;
      used.add(bestCol);
    }
  }

  return mapping;
}

export function normalizeSku(raw: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';

  // Purely numeric SKUs: strip leading zeros (e.g. 00412 -> 412)
  if (/^\d+$/.test(cleaned)) {
    return cleaned.replace(/^0+/, '') || '0';
  }

  // Prefix + digits SKUs (e.g. NSF0042 -> NSF42) so leading zero formatting doesn't break matches
  const prefixDigits = cleaned.match(/^([A-Z]+)(0+)(\d+)$/);
  if (prefixDigits) {
    return `${prefixDigits[1]}${prefixDigits[3]}`;
  }

  return cleaned;
}

export function parseLocalizedPrice(raw: string): { value: number | null; currency: string } {
  const text = String(raw ?? '').trim();
  if (!text) return { value: null, currency: '' };

  let currency = '';
  const codeMatch = text.match(CURRENCY_CODES);
  if (codeMatch) {
    currency = codeMatch[1].toUpperCase();
  } else {
    for (const [symbol, iso] of Object.entries(CURRENCY_SYMBOLS)) {
      if (text.includes(symbol)) {
        currency = iso;
        break;
      }
    }
  }

  // Extract numeric portion allowing commas, dots, spaces
  const numMatch = text.match(/-?\d[\d\s.,]*/);
  if (!numMatch) return { value: null, currency };

  let numStr = numMatch[0].replace(/\s+/g, '');
  const lastComma = numStr.lastIndexOf(',');
  const lastDot = numStr.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // European format: 1.240,50 -> 1240.50
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else {
      // US format: 1,240.50 -> 1240.50
      numStr = numStr.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const decimals = numStr.length - lastComma - 1;
    const commaCount = (numStr.match(/,/g) ?? []).length;
    if (commaCount === 1 && (decimals === 1 || decimals === 2)) {
      // EU decimal comma: 18,90 -> 18.90
      numStr = numStr.replace(',', '.');
    } else {
      // Thousands comma: 1,200 -> 1200
      numStr = numStr.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const dotCount = (numStr.match(/\./g) ?? []).length;
    if (dotCount > 1) {
      // Multiple dots as thousands separators: 1.200.000
      numStr = numStr.replace(/\./g, '');
    }
  }

  const parsed = Number.parseFloat(numStr);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { value: null, currency };
  }

  return { value: Math.round(parsed * 10000) / 10000, currency };
}

export function extractPackInfo(
  packRaw: string,
  nameRaw: string,
  unitRaw: string
): { qty: number; unit: string; source: 'column' | 'description' | 'default' } {
  const cleanPack = String(packRaw ?? '').trim();
  const cleanName = String(nameRaw ?? '').trim();
  const cleanUnit = String(unitRaw ?? '').trim();

  const extractFromText = (text: string): { qty: number; unit: string } | null => {
    if (!text) return null;

    // 1. Direct numeric cell (e.g. "12", "24", "1,5")
    if (/^\d+(?:[.,]\d+)?$/.test(text)) {
      const n = Number.parseFloat(text.replace(',', '.'));
      if (n > 0 && n <= 10000) return { qty: n, unit: cleanUnit || 'ea' };
    }

    // 2. Multiplier patterns: "12x500ml", "24 x 250g", "12x1,5L"
    const mult = text.match(
      /\b(\d{1,4})\s*[x×]\s*\d+(?:[.,]\d+)?\s*(ml|l|lt|liters?|litres?|g|gr|grams?|kg|kgs?|oz|lb|lbs|fl\s*oz|cl|ct|pcs)?\b/i
    );
    if (mult) {
      const n = Number.parseInt(mult[1], 10);
      if (n > 0 && n <= 10000) return { qty: n, unit: cleanUnit || 'unit' };
    }

    // 2b. Reversed multiplier patterns: "Olive Oil 500ml x 12", "1kg x 6"
    const revMult = text.match(
      /\b\d+(?:[.,]\d+)?\s*(?:ml|l|lt|liters?|litres?|g|gr|grams?|kg|kgs?|oz|lb|lbs|fl\s*oz|cl|ct|pcs)\s*[x×]\s*(\d{1,4})\b/i
    );
    if (revMult) {
      const n = Number.parseInt(revMult[1], 10);
      if (n > 0 && n <= 10000) return { qty: n, unit: cleanUnit || 'unit' };
    }

    // 3. Explicit case/pack phrases: "Case of 24", "Pack of 12", "Box of 6", "cs/24", "24/cs"
    const caseOf = text.match(/\b(?:case|pack|box|carton|tray|bundle|set)\s*(?:of\s*)?[:/]?\s*(\d{1,4})\b/i);
    if (caseOf) {
      const n = Number.parseInt(caseOf[1], 10);
      if (n > 0 && n <= 10000) return { qty: n, unit: cleanUnit || 'ea' };
    }

    const slashCase = text.match(/\b(\d{1,4})\s*\/\s*(?:cs|case|pk|pack|bx|box|ctn|carton)\b/i);
    if (slashCase) {
      const n = Number.parseInt(slashCase[1], 10);
      if (n > 0 && n <= 10000) return { qty: n, unit: cleanUnit || 'ea' };
    }

    const prefixCase = text.match(/\b(?:cs|pk|bx|ctn)\s*\/\s*(\d{1,4})\b/i);
    if (prefixCase) {
      const n = Number.parseInt(prefixCase[1], 10);
      if (n > 0 && n <= 10000) return { qty: n, unit: cleanUnit || 'ea' };
    }

    // 4. Suffix count patterns: "12 ct", "12-pk", "12pk", "12 pcs", "12 count", "24 units"
    const suffixCount = text.match(/\b(\d{1,4})\s*[-]?\s*(?:ct|count|pk|pack|pcs|pieces|units|ea|cans|bottles|jars|bags|rolls)\b/i);
    if (suffixCount) {
      const n = Number.parseInt(suffixCount[1], 10);
      if (n > 0 && n <= 10000) return { qty: n, unit: cleanUnit || 'ea' };
    }

    return null;
  };

  const fromCol = extractFromText(cleanPack);
  if (fromCol) {
    return { qty: fromCol.qty, unit: fromCol.unit, source: 'column' };
  }

  const fromName = extractFromText(cleanName);
  if (fromName) {
    return { qty: fromName.qty, unit: fromName.unit, source: 'description' };
  }

  return { qty: 1, unit: cleanUnit || 'ea', source: 'default' };
}

export function extractNetContentInfo(
  nameRaw: string,
  unitRaw: string,
  packQty: number
): { total: number | null; dimension: 'mass' | 'volume' | null; display: string } {
  const combined = `${String(nameRaw ?? '').trim()} ${String(unitRaw ?? '').trim()}`.trim();
  if (!combined) return { total: null, dimension: null, display: '' };

  const safePack = Math.max(1, packQty || 1);

  const parseUnitMeasure = (rawNum: string, rawUnit: string): { base: number; dimension: 'mass' | 'volume'; label: string } | null => {
    const num = Number.parseFloat(rawNum.replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0 || num > 100000) return null;
    const u = rawUnit.toLowerCase().replace(/\s+/g, '');
    if (u === 'floz') {
      return { base: num * 29.5735, dimension: 'volume', label: `${rawNum}fl oz` };
    }
    if (u === 'l' || u === 'lt' || u === 'liter' || u === 'liters' || u === 'litre' || u === 'litres') {
      return { base: num * 1000, dimension: 'volume', label: `${rawNum}L` };
    }
    if (u === 'cl') {
      return { base: num * 10, dimension: 'volume', label: `${rawNum}cl` };
    }
    if (u === 'ml') {
      return { base: num, dimension: 'volume', label: `${rawNum}ml` };
    }
    if (u === 'kg' || u === 'kgs') {
      return { base: num * 1000, dimension: 'mass', label: `${rawNum}kg` };
    }
    if (u === 'g' || u === 'gr' || u === 'gram' || u === 'grams') {
      return { base: num, dimension: 'mass', label: `${rawNum}g` };
    }
    if (u === 'lb' || u === 'lbs') {
      return { base: num * 453.592, dimension: 'mass', label: `${rawNum}lb` };
    }
    if (u === 'oz') {
      return { base: num * 28.3495, dimension: 'mass', label: `${rawNum}oz` };
    }
    return null;
  };

  // Priority 1: Multiplier patterns like "12x500ml", "24 x 250g", or "12x1,5L"
  const multMatch = combined.match(
    /\b(\d{1,4})\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(fl\s*oz|ml|cl|liters?|litres?|lt|l|kgs?|kg|gr|grams?|g|lbs?|oz)\b/i
  );
  if (multMatch) {
    const multCount = Number.parseInt(multMatch[1], 10);
    const parsed = parseUnitMeasure(multMatch[2], multMatch[3]);
    if (parsed && multCount > 0) {
      const effectivePack = multCount > 1 ? multCount : safePack;
      return {
        total: Math.round(parsed.base * effectivePack * 100) / 100,
        dimension: parsed.dimension,
        display: effectivePack > 1 ? `${effectivePack}×${parsed.label}` : parsed.label,
      };
    }
  }

  // Priority 1b: Reversed multiplier patterns like "500ml x 12" or "1,5L x 6"
  const revMultMatch = combined.match(
    /\b(\d+(?:[.,]\d+)?)\s*(fl\s*oz|ml|cl|liters?|litres?|lt|l|kgs?|kg|gr|grams?|g|lbs?|oz)\s*[x×]\s*(\d{1,4})\b/i
  );
  if (revMultMatch) {
    const multCount = Number.parseInt(revMultMatch[3], 10);
    const parsed = parseUnitMeasure(revMultMatch[1], revMultMatch[2]);
    if (parsed && multCount > 0) {
      const effectivePack = multCount > 1 ? multCount : safePack;
      return {
        total: Math.round(parsed.base * effectivePack * 100) / 100,
        dimension: parsed.dimension,
        display: effectivePack > 1 ? `${effectivePack}×${parsed.label}` : parsed.label,
      };
    }
  }

  // Priority 2: Single net weight/volume token (check "fl oz" before "oz")
  const singleMatch = combined.match(
    /\b(\d+(?:[.,]\d+)?)\s*(fl\s*oz|ml|cl|liters?|litres?|lt|l|kgs?|kg|gr|grams?|g|lbs?|oz)\b/i
  );
  if (singleMatch) {
    const parsed = parseUnitMeasure(singleMatch[1], singleMatch[2]);
    if (parsed) {
      return {
        total: Math.round(parsed.base * safePack * 100) / 100,
        dimension: parsed.dimension,
        display: safePack > 1 ? `${safePack}×${parsed.label}` : parsed.label,
      };
    }
  }

  return { total: null, dimension: null, display: '' };
}

const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'per', 'case', 'pack', 'box', 'of', 'new', 'ct', 'pk']);

export function tokenizeName(name: string): Set<string> {
  const tokens = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

export function computeNameSimilarity(a: string, b: string): number {
  const setA = tokenizeName(a);
  const setB = tokenizeName(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let overlap = 0;
  for (const token of setA) {
    if (setB.has(token)) overlap++;
  }
  return (2 * overlap) / (setA.size + setB.size);
}

export function buildCatalogItems(
  rows: string[][],
  headerRowIndex: number,
  mapping: ColumnMapping,
  side: 'old' | 'new',
  fallbackCurrency: string
): { items: CatalogItem[]; exceptions: DiffException[]; primaryCurrency: string; duplicateNormalizedSkus: Set<string> } {
  const items: CatalogItem[] = [];
  const exceptions: DiffException[] = [];
  const skuOccurrences = new Map<string, number[]>();
  const currencyCounts = new Map<string, number>();
  const unalignedRows: number[] = [];

  const headerRow = rows[headerRowIndex] ?? [];
  let headerColCount = headerRow.length;
  while (headerColCount > 0 && !String(headerRow[headerColCount - 1] ?? '').trim()) {
    headerColCount--;
  }

  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const hasContent = row.some((c) => String(c ?? '').trim().length > 0);
    if (!hasContent) continue;

    // Detect extra trailing non-empty cells caused by unquoted commas inside CSV rows
    let effectiveRowLen = row.length;
    while (effectiveRowLen > 0 && !String(row[effectiveRowLen - 1] ?? '').trim()) {
      effectiveRowLen--;
    }
    if (headerColCount >= 2 && effectiveRowLen > headerColCount) {
      unalignedRows.push(i + 1);
    }

    const rawSku = mapping.sku !== null ? String(row[mapping.sku] ?? '').trim() : '';
    const name = mapping.name !== null ? String(row[mapping.name] ?? '').trim() : '';
    const rawPrice = mapping.price !== null ? String(row[mapping.price] ?? '').trim() : '';
    const packRaw = mapping.packQty !== null ? String(row[mapping.packQty] ?? '').trim() : '';
    const unitRaw = mapping.unit !== null ? String(row[mapping.unit] ?? '').trim() : '';
    const currRawCandidate = mapping.currency !== null ? String(row[mapping.currency] ?? '').trim().toUpperCase() : '';
    const currRaw = VALID_ISO_CURRENCIES.has(currRawCandidate) ? currRawCandidate : '';

    // Skip footer/note rows that have no price and no SKU
    if (!rawSku && !rawPrice) continue;
    // Skip summary/total rows
    if (/^(total|subtotal|grand\s*total|notes?|terms)/i.test(rawSku || name)) continue;

    const parsedPrice = parseLocalizedPrice(rawPrice);
    if (parsedPrice.value === null) {
      if (rawSku || name) {
        exceptions.push({
          id: `unparseable_${side}_${i}`,
          type: 'unparseable_price',
          side,
          title: `Unreadable price on row ${i + 1}`,
          detail: `${rawSku || name} has price "${rawPrice || '(blank)'}" which could not be parsed as a number.`,
          rowNumbers: [i + 1],
        });
      }
      continue;
    }

    const currency = currRaw || parsedPrice.currency || (VALID_ISO_CURRENCIES.has(fallbackCurrency.toUpperCase()) ? fallbackCurrency.toUpperCase() : 'USD');
    currencyCounts.set(currency, (currencyCounts.get(currency) ?? 0) + 1);

    const normalizedSku = normalizeSku(rawSku);
    const packInfo = extractPackInfo(packRaw, name, unitRaw);
    const netContent = extractNetContentInfo(name, unitRaw, packInfo.qty);
    const unitCost = Math.round((parsedPrice.value / packInfo.qty) * 10000) / 10000;

    if (normalizedSku) {
      const list = skuOccurrences.get(normalizedSku) ?? [];
      list.push(i + 1);
      skuOccurrences.set(normalizedSku, list);
    }

    items.push({
      rowId: `${side}_${i}`,
      sourceRowNumber: i + 1,
      rawSku,
      normalizedSku,
      name: name || rawSku || `Row ${i + 1}`,
      rawPrice,
      price: parsedPrice.value,
      currency,
      packQty: packInfo.qty,
      packUnit: packInfo.unit,
      packSource: packInfo.source,
      unitCost,
      netContentTotal: netContent.total,
      netContentDimension: netContent.dimension,
      netContentDisplay: netContent.display,
    });
  }

  if (unalignedRows.length > 0) {
    exceptions.unshift({
      id: `unaligned_${side}`,
      type: 'unaligned_columns',
      side,
      title: `Column shift / unquoted comma detected (${unalignedRows.length} row${unalignedRows.length === 1 ? '' : 's'})`,
      detail: `${side === 'old' ? 'Baseline' : 'Updated'} rows ${unalignedRows.slice(0, 6).join(', ')}${unalignedRows.length > 6 ? '…' : ''} have more cells than the header row—often caused by unquoted commas inside numbers or product descriptions. Review Column Mapping.`,
      rowNumbers: unalignedRows,
    });
  }

  const duplicateNormalizedSkus = new Set<string>();
  for (const [normSku, rowNumbers] of skuOccurrences.entries()) {
    if (rowNumbers.length > 1) {
      duplicateNormalizedSkus.add(normSku);
      const sampleItem = items.find((it) => it.normalizedSku === normSku);
      exceptions.push({
        id: `dup_${side}_${normSku}`,
        type: 'duplicate_sku',
        side,
        title: `Duplicate SKU "${sampleItem?.rawSku || normSku}" in ${side === 'old' ? 'Baseline' : 'Updated'} file`,
        detail: `Appears ${rowNumbers.length} times (rows ${rowNumbers.join(', ')}). Often indicates tiered volume pricing—first occurrence is used for diffing.`,
        rowNumbers,
      });
    }
  }

  let primaryCurrency = VALID_ISO_CURRENCIES.has(fallbackCurrency.toUpperCase()) ? fallbackCurrency.toUpperCase() : 'USD';
  let maxCurrCount = 0;
  for (const [curr, count] of currencyCounts.entries()) {
    if (count > maxCurrCount) {
      maxCurrCount = count;
      primaryCurrency = curr;
    }
  }

  return { items, exceptions, primaryCurrency, duplicateNormalizedSkus };
}

function convertAmountViaUsd(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  fxRatesToUsd?: Record<string, number>
): { value: number; rate: number } {
  const from = (fromCurrency || 'USD').toUpperCase();
  const to = (toCurrency || 'USD').toUpperCase();
  if (from === to || !fxRatesToUsd) return { value: amount, rate: 1 };
  const fromRate = fxRatesToUsd[from];
  const toRate = fxRatesToUsd[to];
  if (
    typeof fromRate !== 'number' ||
    !Number.isFinite(fromRate) ||
    fromRate <= 0 ||
    typeof toRate !== 'number' ||
    !Number.isFinite(toRate) ||
    toRate <= 0
  ) {
    return { value: amount, rate: 1 };
  }
  const rate = fromRate / toRate;
  return { value: amount * rate, rate };
}

function classifyMatchedPair(
  oldItem: CatalogItem,
  newItem: CatalogItem,
  matchMethod: MatchMethod,
  duplicateInSource = false,
  fxConfig?: { targetCurrency: string; fxRatesToUsd: Record<string, number> } | null
): DiffRow {
  const oldCurr = oldItem.currency || 'USD';
  const newCurr = newItem.currency || oldCurr;
  const targetCurrency = fxConfig?.targetCurrency ? fxConfig.targetCurrency.toUpperCase() : '';

  const oldPriceConv = targetCurrency
    ? convertAmountViaUsd(oldItem.price, oldCurr, targetCurrency, fxConfig?.fxRatesToUsd)
    : { value: oldItem.price, rate: 1 };
  const newPriceConv = targetCurrency
    ? convertAmountViaUsd(newItem.price, newCurr, targetCurrency, fxConfig?.fxRatesToUsd)
    : { value: newItem.price, rate: 1 };

  const oldUnitCostEff = targetCurrency ? oldItem.unitCost * oldPriceConv.rate : oldItem.unitCost;
  const newUnitCostEff = targetCurrency ? newItem.unitCost * newPriceConv.rate : newItem.unitCost;
  const displayCurrency = targetCurrency || newCurr || oldCurr || 'USD';

  const priceDelta = Math.round((newPriceConv.value - oldPriceConv.value) * 10000) / 10000;
  const priceDeltaPct =
    oldPriceConv.value > 0
      ? Math.round(((newPriceConv.value - oldPriceConv.value) / oldPriceConv.value) * 10000) / 100
      : 0;

  let unitCostDelta = Math.round((newUnitCostEff - oldUnitCostEff) * 10000) / 10000;
  let unitCostDeltaPct =
    oldUnitCostEff > 0
      ? Math.round(((newUnitCostEff - oldUnitCostEff) / oldUnitCostEff) * 10000) / 100
      : 0;

  // Detect comparable net weight/volume shrinkflation (e.g. 1kg -> 800g, 1L -> 750ml, 12x500ml -> 12x400ml)
  const comparableNetContent = Boolean(
    oldItem.netContentDimension &&
      newItem.netContentDimension &&
      oldItem.netContentDimension === newItem.netContentDimension &&
      oldItem.netContentTotal &&
      newItem.netContentTotal &&
      oldItem.netContentTotal > 0 &&
      newItem.netContentTotal > 0
  );

  const netContentShrank = Boolean(
    comparableNetContent &&
      newItem.netContentTotal! < oldItem.netContentTotal! * 0.995
  );

  let netContentShrinkNote: string | undefined;
  let oldNormalizedRateLabel: string | undefined;
  let newNormalizedRateLabel: string | undefined;
  let contentDrivenIncreasePct: number | null = null;

  if (comparableNetContent && netContentShrank) {
    const oldPerBase = oldPriceConv.value / oldItem.netContentTotal!;
    const newPerBase = newPriceConv.value / newItem.netContentTotal!;
    if (oldPerBase > 0 && newPerBase > oldPerBase * 1.0005) {
      contentDrivenIncreasePct = Math.round(((newPerBase - oldPerBase) / oldPerBase) * 10000) / 100;
      netContentShrinkNote = `Net content ${oldItem.netContentDisplay || ''} → ${newItem.netContentDisplay || ''}`.trim();
      const baseUnitLabel = oldItem.netContentDimension === 'mass' ? 'kg' : 'L';
      oldNormalizedRateLabel = `${formatCurrencyValue(oldPerBase * 1000, displayCurrency)}/${baseUnitLabel}`;
      newNormalizedRateLabel = `${formatCurrencyValue(newPerBase * 1000, displayCurrency)}/${baseUnitLabel}`;
      // When pack count didn't change (e.g. 1kg -> 800g or 12x500ml -> 12x400ml), reflect true unit-content inflation
      if (newItem.packQty >= oldItem.packQty && contentDrivenIncreasePct > unitCostDeltaPct) {
        unitCostDeltaPct = contentDrivenIncreasePct;
        unitCostDelta = Math.round((oldUnitCostEff * (contentDrivenIncreasePct / 100)) * 10000) / 10000;
      }
    }
  }

  const packChanged = newItem.packQty !== oldItem.packQty || Boolean(netContentShrinkNote);

  let status: DiffStatus = 'unchanged';
  if (
    (newItem.packQty < oldItem.packQty && unitCostDeltaPct > 0.05 && priceDeltaPct <= unitCostDeltaPct - 1) ||
    (netContentShrank && contentDrivenIncreasePct !== null && contentDrivenIncreasePct > 0.05)
  ) {
    status = 'shrinkflation';
  } else if (unitCostDeltaPct > 0.05) {
    status = 'hike';
  } else if (unitCostDeltaPct < -0.05) {
    status = 'drop';
  } else if (packChanged) {
    status = 'pack_only';
  }

  const extremeAnomaly = Math.abs(unitCostDeltaPct) >= 50;

  return {
    id: `${oldItem.rowId}__${newItem.rowId}`,
    status,
    matchMethod,
    sku: newItem.rawSku || oldItem.rawSku || '—',
    oldSku: oldItem.rawSku || null,
    newSku: newItem.rawSku || null,
    name: newItem.name || oldItem.name,
    oldItem,
    newItem,
    priceDelta,
    priceDeltaPct,
    unitCostDelta,
    unitCostDeltaPct,
    packChanged,
    extremeAnomaly,
    currency: displayCurrency,
    fxConvertedCurrency: targetCurrency || undefined,
    fxRateOldToTarget: targetCurrency ? Number(oldPriceConv.rate.toFixed(6)) : undefined,
    fxRateNewToTarget: targetCurrency ? Number(newPriceConv.rate.toFixed(6)) : undefined,
    netContentShrinkNote,
    oldNormalizedRateLabel,
    newNormalizedRateLabel,
    duplicateInSource,
  };
}

export function computePriceDiff(params: {
  oldRows: string[][];
  oldHeaderRowIndex: number;
  oldMapping: ColumnMapping;
  oldCurrencyHint?: string;
  newRows: string[][];
  newHeaderRowIndex: number;
  newMapping: ColumnMapping;
  newCurrencyHint?: string;
  confirmedFuzzyMatches?: Record<string, string>; // oldRowId -> newRowId
  dismissedFuzzyPairs?: string[]; // `${oldRowId}::${newRowId}`
  normalizeToCurrency?: string;
  fxRatesToUsd?: Record<string, number>;
}): DiffResult {
  const oldBuilt = buildCatalogItems(
    params.oldRows,
    params.oldHeaderRowIndex,
    params.oldMapping,
    'old',
    params.oldCurrencyHint || ''
  );
  const newBuilt = buildCatalogItems(
    params.newRows,
    params.newHeaderRowIndex,
    params.newMapping,
    'new',
    params.newCurrencyHint || ''
  );

  const exceptions: DiffException[] = [...oldBuilt.exceptions, ...newBuilt.exceptions];
  const currencyMismatch = Boolean(
    oldBuilt.primaryCurrency &&
      newBuilt.primaryCurrency &&
      oldBuilt.primaryCurrency !== newBuilt.primaryCurrency
  );

  const fxConfig =
    params.normalizeToCurrency && params.fxRatesToUsd
      ? {
          targetCurrency: params.normalizeToCurrency.toUpperCase(),
          fxRatesToUsd: params.fxRatesToUsd,
        }
      : null;

  if (currencyMismatch && !fxConfig) {
    exceptions.unshift({
      id: 'currency_mismatch_global',
      type: 'currency_mismatch',
      side: 'both',
      title: `Currency mismatch: ${oldBuilt.primaryCurrency} vs ${newBuilt.primaryCurrency}`,
      detail: `Baseline file uses ${oldBuilt.primaryCurrency} while Updated file uses ${newBuilt.primaryCurrency}. Enable FX-Normalized Diff or verify exchange rates before approving percentage deltas.`,
    });
  }

  // Deduplicate keeping first occurrence per normalized SKU (duplicates already flagged in exceptions)
  const dedupe = (items: CatalogItem[]): CatalogItem[] => {
    const seen = new Set<string>();
    const out: CatalogItem[] = [];
    for (const item of items) {
      if (item.normalizedSku) {
        if (seen.has(item.normalizedSku)) continue;
        seen.add(item.normalizedSku);
      }
      out.push(item);
    }
    return out;
  };

  const oldItems = dedupe(oldBuilt.items);
  const newItems = dedupe(newBuilt.items);

  const matchedOldIds = new Set<string>();
  const matchedNewIds = new Set<string>();
  const diffRows: DiffRow[] = [];

  const confirmedMap = params.confirmedFuzzyMatches ?? {};
  const dismissedSet = new Set(params.dismissedFuzzyPairs ?? []);

  const allDuplicateSkus = new Set<string>([
    ...oldBuilt.duplicateNormalizedSkus,
    ...newBuilt.duplicateNormalizedSkus,
  ]);
  const isDuplicateItem = (it: CatalogItem | null | undefined) =>
    Boolean(it?.normalizedSku && allDuplicateSkus.has(it.normalizedSku));

  // Pass 1: User-confirmed fuzzy matches
  for (const [oldId, newId] of Object.entries(confirmedMap)) {
    const oldItem = oldItems.find((i) => i.rowId === oldId);
    const newItem = newItems.find((i) => i.rowId === newId);
    if (oldItem && newItem && !matchedOldIds.has(oldId) && !matchedNewIds.has(newId)) {
      matchedOldIds.add(oldId);
      matchedNewIds.add(newId);
      diffRows.push(
        classifyMatchedPair(
          oldItem,
          newItem,
          'fuzzy_confirmed',
          isDuplicateItem(oldItem) || isDuplicateItem(newItem),
          fxConfig
        )
      );
    }
  }

  // Pass 2: Exact SKU match (case-insensitive trimmed)
  const newByExactSku = new Map<string, CatalogItem>();
  for (const item of newItems) {
    if (!matchedNewIds.has(item.rowId) && item.rawSku) {
      const key = item.rawSku.trim().toUpperCase();
      if (!newByExactSku.has(key)) newByExactSku.set(key, item);
    }
  }

  for (const oldItem of oldItems) {
    if (matchedOldIds.has(oldItem.rowId) || !oldItem.rawSku) continue;
    const key = oldItem.rawSku.trim().toUpperCase();
    const match = newByExactSku.get(key);
    if (match && !matchedNewIds.has(match.rowId)) {
      matchedOldIds.add(oldItem.rowId);
      matchedNewIds.add(match.rowId);
      diffRows.push(
        classifyMatchedPair(
          oldItem,
          match,
          'exact_sku',
          isDuplicateItem(oldItem) || isDuplicateItem(match),
          fxConfig
        )
      );
    }
  }

  // Pass 3: Normalized SKU match (catches punctuation/space/leading-zero drift)
  const newByNormSku = new Map<string, CatalogItem>();
  for (const item of newItems) {
    if (!matchedNewIds.has(item.rowId) && item.normalizedSku) {
      if (!newByNormSku.has(item.normalizedSku)) newByNormSku.set(item.normalizedSku, item);
    }
  }

  for (const oldItem of oldItems) {
    if (matchedOldIds.has(oldItem.rowId) || !oldItem.normalizedSku) continue;
    const match = newByNormSku.get(oldItem.normalizedSku);
    if (match && !matchedNewIds.has(match.rowId)) {
      matchedOldIds.add(oldItem.rowId);
      matchedNewIds.add(match.rowId);
      diffRows.push(
        classifyMatchedPair(
          oldItem,
          match,
          'normalized_sku',
          isDuplicateItem(oldItem) || isDuplicateItem(match),
          fxConfig
        )
      );
    }
  }

  // Pass 4: Exact normalized product name match (for SKU-less PDF catalogs)
  const newByName = new Map<string, CatalogItem>();
  for (const item of newItems) {
    if (!matchedNewIds.has(item.rowId) && !item.normalizedSku) {
      const key = item.name.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!newByName.has(key)) newByName.set(key, item);
    }
  }

  for (const oldItem of oldItems) {
    if (matchedOldIds.has(oldItem.rowId) || oldItem.normalizedSku) continue;
    const key = oldItem.name.trim().toLowerCase().replace(/\s+/g, ' ');
    const match = newByName.get(key);
    if (match && !matchedNewIds.has(match.rowId)) {
      matchedOldIds.add(oldItem.rowId);
      matchedNewIds.add(match.rowId);
      diffRows.push(
        classifyMatchedPair(
          oldItem,
          match,
          'name_only',
          isDuplicateItem(oldItem) || isDuplicateItem(match),
          fxConfig
        )
      );
    }
  }

  const unmatchedOld = oldItems.filter((i) => !matchedOldIds.has(i.rowId));
  const unmatchedNew = newItems.filter((i) => !matchedNewIds.has(i.rowId));

  for (const item of unmatchedOld) {
    diffRows.push({
      id: `removed_${item.rowId}`,
      status: 'removed',
      matchMethod: 'unmatched',
      sku: item.rawSku || '—',
      oldSku: item.rawSku || null,
      newSku: null,
      name: item.name,
      oldItem: item,
      newItem: null,
      priceDelta: null,
      priceDeltaPct: null,
      unitCostDelta: null,
      unitCostDeltaPct: null,
      packChanged: false,
      extremeAnomaly: false,
      currency: item.currency,
      duplicateInSource: isDuplicateItem(item),
    });
  }

  for (const item of unmatchedNew) {
    diffRows.push({
      id: `added_${item.rowId}`,
      status: 'added',
      matchMethod: 'unmatched',
      sku: item.rawSku || '—',
      oldSku: null,
      newSku: item.rawSku || null,
      name: item.name,
      oldItem: null,
      newItem: item,
      priceDelta: null,
      priceDeltaPct: null,
      unitCostDelta: null,
      unitCostDeltaPct: null,
      packChanged: false,
      extremeAnomaly: false,
      currency: item.currency,
      duplicateInSource: isDuplicateItem(item),
    });
  }

  // Fuzzy match candidate detection for unmatched pairs (e.g. supplier renamed SKU)
  const usedNewFuzzy = new Set<string>();
  const fuzzyCandidates: DiffException[] = [];

  for (const oldItem of unmatchedOld) {
    let bestMatch: CatalogItem | null = null;
    let bestScore = 0;

    for (const newItem of unmatchedNew) {
      if (usedNewFuzzy.has(newItem.rowId)) continue;
      const pairKey = `${oldItem.rowId}::${newItem.rowId}`;
      if (dismissedSet.has(pairKey)) continue;

      const sim = computeNameSimilarity(oldItem.name, newItem.name);
      if (sim > bestScore) {
        bestScore = sim;
        bestMatch = newItem;
      }
    }

    if (bestMatch && bestScore >= 0.45) {
      usedNewFuzzy.add(bestMatch.rowId);
      const pct = Math.round(bestScore * 100);
      fuzzyCandidates.push({
        id: `fuzzy_${oldItem.rowId}__${bestMatch.rowId}`,
        type: 'fuzzy_candidate',
        side: 'both',
        title: `Possible renamed SKU (${pct}% name match)`,
        detail: `"${oldItem.rawSku || 'No SKU'}" (${oldItem.name}) may have been renamed to "${bestMatch.rawSku || 'No SKU'}" (${bestMatch.name}).`,
        oldItem,
        newItem: bestMatch,
        similarity: pct,
      });
    }
  }

  fuzzyCandidates.sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0));
  exceptions.push(...fuzzyCandidates);

  // Summary metrics
  const matched = diffRows.filter((r) => r.oldItem && r.newItem);
  const hikeCount = diffRows.filter((r) => r.status === 'hike').length;
  const shrinkflationCount = diffRows.filter((r) => r.status === 'shrinkflation').length;
  const dropCount = diffRows.filter((r) => r.status === 'drop').length;
  const packOnlyCount = diffRows.filter((r) => r.status === 'pack_only').length;
  const addedCount = diffRows.filter((r) => r.status === 'added').length;
  const removedCount = diffRows.filter((r) => r.status === 'removed').length;
  const unchangedCount = diffRows.filter((r) => r.status === 'unchanged').length;
  const extremeAnomalyCount = diffRows.filter((r) => r.extremeAnomaly).length;

  const nonAnomalyMatched = matched.filter((r) => !r.extremeAnomaly);
  const avgPool = nonAnomalyMatched.length > 0 ? nonAnomalyMatched : matched;
  const avgUnitChangePct =
    avgPool.length > 0
      ? Math.round(
          (avgPool.reduce((acc, r) => acc + (r.unitCostDeltaPct ?? 0), 0) / avgPool.length) * 100
        ) / 100
      : 0;

  const maxUnitHikePct = matched.reduce(
    (max, r) => ((r.unitCostDeltaPct ?? 0) > max ? r.unitCostDeltaPct ?? 0 : max),
    0
  );

  // Default order: shrinkflation & hikes (biggest jump first), then drops, pack_only, removed, added, unchanged
  const statusWeight: Record<DiffStatus, number> = {
    shrinkflation: 0,
    hike: 1,
    drop: 2,
    pack_only: 3,
    removed: 4,
    added: 5,
    unchanged: 6,
  };

  diffRows.sort((a, b) => {
    const sw = statusWeight[a.status] - statusWeight[b.status];
    if (sw !== 0) return sw;
    return (b.unitCostDeltaPct ?? -9999) - (a.unitCostDeltaPct ?? -9999);
  });

  return {
    rows: diffRows,
    exceptions,
    summary: {
      totalCompared: diffRows.length,
      matchedCount: matched.length,
      hikeCount,
      shrinkflationCount,
      dropCount,
      packOnlyCount,
      addedCount,
      removedCount,
      unchangedCount,
      exceptionCount: exceptions.length,
      extremeAnomalyCount,
      avgUnitChangePct,
      maxUnitHikePct,
      primaryCurrency: fxConfig?.targetCurrency || newBuilt.primaryCurrency || oldBuilt.primaryCurrency || 'USD',
      oldCurrency: oldBuilt.primaryCurrency,
      newCurrency: newBuilt.primaryCurrency,
      currencyMismatch,
      fxNormalizedToCurrency: fxConfig?.targetCurrency || undefined,
    },
  };
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const trimmed = raw.trim();
  const isPureSignedNumber = /^-\d+(?:\.\d+)?%?$/.test(trimmed);
  const needsFormulaGuard =
    /^[=+\t\r@]/.test(raw) ||
    /^[=+\t\r@]/.test(trimmed) ||
    ((raw.startsWith('-') || trimmed.startsWith('-')) && !isPureSignedNumber);
  const safe = needsFormulaGuard ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateDiffCsv(rows: DiffRow[], mode: 'full' | 'hikes_only'): string {
  const targetRows =
    mode === 'hikes_only'
      ? rows.filter(
          (r) =>
            r.status === 'hike' ||
            r.status === 'shrinkflation' ||
            r.status === 'removed' ||
            r.extremeAnomaly
        )
      : rows;

  const headers = [
    'Status',
    'Match Method',
    'SKU',
    'Old SKU',
    'Product Name',
    'Currency',
    'Old Line Price',
    'New Line Price',
    'Old Pack Qty',
    'New Pack Qty',
    'Old Unit Cost',
    'New Unit Cost',
    'Unit Cost Delta',
    'Unit Cost Delta %',
    'Extreme Anomaly',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const r of targetRows) {
    lines.push(
      [
        r.status.toUpperCase(),
        r.matchMethod,
        r.sku,
        r.oldSku ?? '',
        r.name,
        r.currency,
        r.oldItem ? r.oldItem.price.toFixed(2) : '',
        r.newItem ? r.newItem.price.toFixed(2) : '',
        r.oldItem ? r.oldItem.packQty : '',
        r.newItem ? r.newItem.packQty : '',
        r.oldItem ? r.oldItem.unitCost.toFixed(4) : '',
        r.newItem ? r.newItem.unitCost.toFixed(4) : '',
        r.unitCostDelta !== null ? r.unitCostDelta.toFixed(4) : '',
        r.unitCostDeltaPct !== null ? `${r.unitCostDeltaPct.toFixed(2)}%` : '',
        r.extremeAnomaly ? 'YES' : 'NO',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}

export function formatCurrencyValue(value: number | null, currency: string): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const symbolMap: Record<string, string> = {
    USD: '$',
    EUR: '€',
    GBP: '£',
    CAD: 'C$',
    AUD: 'A$',
    INR: '₹',
  };
  const sym = symbolMap[currency] ?? `${currency} `;
  const absFormatted = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: value < 1 && value > -1 && value !== 0 ? 4 : 2,
  });
  return value < 0 ? `-${sym}${absFormatted}` : `${sym}${absFormatted}`;
}

export function generatePushbackEmail(
  rows: DiffRow[],
  supplierLabel: string,
  currency: string
): { subject: string; body: string } {
  const flagged = rows
    .filter((r) => r.status === 'shrinkflation' || r.status === 'hike')
    .sort((a, b) => (b.unitCostDeltaPct ?? 0) - (a.unitCostDeltaPct ?? 0))
    .slice(0, 10);

  const subject = `Price List Review — Questions on ${flagged.length} Unit Cost Increases (${supplierLabel || 'Updated Catalog'})`;

  if (flagged.length === 0) {
    return {
      subject,
      body: `Hi Team,\n\nWe reviewed your updated price list and did not flag any unit-cost increases. Please confirm the effective date so we can update our catalog.\n\nBest regards,`,
    };
  }

  const bulletLines = flagged.map((r) => {
    const oldUnit = formatCurrencyValue(r.oldItem?.unitCost ?? null, currency);
    const newUnit = formatCurrencyValue(r.newItem?.unitCost ?? null, currency);
    const pct = r.unitCostDeltaPct !== null ? `+${r.unitCostDeltaPct.toFixed(1)}%` : '';
    const packNote =
      r.status === 'shrinkflation' && r.oldItem && r.newItem
        ? r.netContentShrinkNote
          ? ` (${r.netContentShrinkNote})`
          : ` (pack size reduced from ${r.oldItem.packQty} to ${r.newItem.packQty})`
        : '';
    const typoNote = r.extremeAnomaly ? ' — please confirm this is not a typo' : '';
    return `- ${r.sku} | ${r.name}: ${oldUnit} -> ${newUnit}/unit (${pct})${packNote}${typoNote}`;
  });

  const body = `Hi Team,

We just audited your updated price list against our previous rate sheet and noticed significant unit-cost increases on the items below:

${bulletLines.join('\n')}

Before we adjust our retail pricing or evaluate alternative suppliers for these SKUs, could you please:
1. Confirm there are no pricing or pack-size typos on the flagged lines.
2. Let us know if we can hold our prior rates for the next 60 days or qualify for volume tier pricing on our core SKUs.

Thanks in advance,
Purchasing Team`;

  return { subject, body };
}
