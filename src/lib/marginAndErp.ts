import { escapeCsvCell, normalizeSku } from './diffEngine';

export interface BomIngredient {
  supplierSku: string;
  unitsPerRetailItem: number; // e.g. 2 bottles per retail gift bundle, or 0.25 bottle per menu drink
}

export interface SkuCrosswalkEntry {
  storeSku: string;
  supplierSku: string;
  note?: string;
  updatedAtIso: string;
}

export interface StoreProductRecord {
  id: string;
  storeSku: string;
  title: string;
  channel: 'Shopify' | 'WooCommerce' | 'Menu / Bundle';
  retailPrice: number;
  monthlyUnitsSold: number;
  currency: string;
  components: BomIngredient[];
  contextKey?: string;
}

export function applySkuCrosswalk(
  products: StoreProductRecord[],
  crosswalk: SkuCrosswalkEntry[]
): StoreProductRecord[] {
  if (crosswalk.length === 0) return products;
  const map = new Map<string, string>();
  for (const entry of crosswalk) {
    const key = normalizeSku(entry.storeSku);
    if (key && entry.supplierSku.trim()) {
      map.set(key, entry.supplierSku.trim());
    }
  }
  return products.map((prod) => {
    const mappedSupplier = map.get(normalizeSku(prod.storeSku));
    if (!mappedSupplier) return prod;
    if (prod.components.length === 0) {
      return { ...prod, components: [{ supplierSku: mappedSupplier, unitsPerRetailItem: 1 }] };
    }
    if (prod.components.length === 1 && normalizeSku(prod.components[0].supplierSku) === normalizeSku(prod.storeSku)) {
      return {
        ...prod,
        components: [{ supplierSku: mappedSupplier, unitsPerRetailItem: prod.components[0].unitsPerRetailItem }],
      };
    }
    return prod;
  });
}

export interface SupplierUnitCostLookup {
  oldUnitCost: number;
  newUnitCost: number;
  currency: string;
}

export interface EvaluatedStoreProduct {
  id: string;
  storeSku: string;
  title: string;
  channel: StoreProductRecord['channel'];
  isBundle: boolean;
  components: BomIngredient[];
  retailPrice: number;
  monthlyUnitsSold: number;
  currency: string;
  oldCogs: number;
  newCogs: number;
  cogsDelta: number;
  oldMarginPct: number;
  newMarginPct: number;
  marginErosionPts: number;
  breachesFloor: boolean;
  suggestedRetailPrice: number;
  monthlyProfitImpact: number;
}

export interface StoreMarginSummary {
  targetMarginFloorPct: number;
  totalProducts: number;
  breachedCount: number;
  avgMarginBeforePct: number;
  avgMarginAfterPct: number;
  monthlyProfitErosion: number;
  annualProfitErosion: number;
  products: EvaluatedStoreProduct[];
}

export type ErpExportFormat =
  | 'shopify_cogs'
  | 'quickbooks_bills'
  | 'xero_bills'
  | 'cin7_costs'
  | 'netsuite_items';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function evaluateStoreMargins(
  products: StoreProductRecord[],
  costByNormalizedSku: Record<string, SupplierUnitCostLookup>,
  targetMarginFloorPct: number
): StoreMarginSummary {
  const safeFloor = Math.max(5, Math.min(90, targetMarginFloorPct));
  const evaluated: EvaluatedStoreProduct[] = [];

  for (const prod of products) {
    let oldCogs = 0;
    let newCogs = 0;

    for (const comp of prod.components) {
      const key = normalizeSku(comp.supplierSku);
      const cost = costByNormalizedSku[key];
      if (!cost) continue;
      oldCogs += cost.oldUnitCost * comp.unitsPerRetailItem;
      newCogs += cost.newUnitCost * comp.unitsPerRetailItem;
    }

    oldCogs = round4(oldCogs);
    newCogs = round4(newCogs);
    const cogsDelta = round4(newCogs - oldCogs);
    const oldMarginPct =
      prod.retailPrice > 0 ? round2(((prod.retailPrice - oldCogs) / prod.retailPrice) * 100) : 0;
    const newMarginPct =
      prod.retailPrice > 0 ? round2(((prod.retailPrice - newCogs) / prod.retailPrice) * 100) : 0;
    const marginErosionPts = round2(newMarginPct - oldMarginPct);
    const breachesFloor = newMarginPct < safeFloor;

    // Retail price required to restore targetMarginFloorPct: newCogs / (1 - floor/100)
    const rawSuggested = newCogs > 0 ? newCogs / (1 - safeFloor / 100) : prod.retailPrice;
    // Round up cleanly to .99 or nearest 0.50 if above retailPrice
    const suggestedRetailPrice = breachesFloor
      ? Math.max(prod.retailPrice, round2(Math.ceil(rawSuggested * 2) / 2 - 0.01))
      : prod.retailPrice;

    const monthlyProfitImpact = round2(-cogsDelta * prod.monthlyUnitsSold);

    evaluated.push({
      id: prod.id,
      storeSku: prod.storeSku,
      title: prod.title,
      channel: prod.channel,
      isBundle: prod.components.length > 1 || prod.channel === 'Menu / Bundle',
      components: prod.components,
      retailPrice: prod.retailPrice,
      monthlyUnitsSold: prod.monthlyUnitsSold,
      currency: prod.currency,
      oldCogs,
      newCogs,
      cogsDelta,
      oldMarginPct,
      newMarginPct,
      marginErosionPts,
      breachesFloor,
      suggestedRetailPrice,
      monthlyProfitImpact,
    });
  }

  evaluated.sort((a, b) => Number(b.breachesFloor) - Number(a.breachesFloor) || a.newMarginPct - b.newMarginPct);

  const count = evaluated.length;
  const breachedCount = evaluated.filter((p) => p.breachesFloor).length;
  const avgMarginBeforePct =
    count > 0 ? round2(evaluated.reduce((acc, p) => acc + p.oldMarginPct, 0) / count) : 0;
  const avgMarginAfterPct =
    count > 0 ? round2(evaluated.reduce((acc, p) => acc + p.newMarginPct, 0) / count) : 0;
  const monthlyProfitErosion = round2(
    evaluated.reduce((acc, p) => acc + p.monthlyProfitImpact, 0)
  );
  const annualProfitErosion = round2(monthlyProfitErosion * 12);

  return {
    targetMarginFloorPct: safeFloor,
    totalProducts: count,
    breachedCount,
    avgMarginBeforePct,
    avgMarginAfterPct,
    monthlyProfitErosion,
    annualProfitErosion,
    products: evaluated,
  };
}

export function generateErpExportCsv(input: {
  format: ErpExportFormat;
  vendorName: string;
  products: EvaluatedStoreProduct[];
  billDate?: string;
}): { filename: string; csv: string } {
  const billDate = input.billDate || new Date().toISOString().slice(0, 10);
  const slug = input.vendorName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'vendor';

  if (input.format === 'shopify_cogs') {
    const header = [
      'Variant SKU',
      'Title',
      'Variant Price',
      'Cost per item',
      'Suggested Price (Margin Floor)',
    ].map(escapeCsvCell);
    const rows = input.products.map((p) =>
      [p.storeSku, p.title, p.retailPrice.toFixed(2), p.newCogs.toFixed(2), p.suggestedRetailPrice.toFixed(2)]
        .map(escapeCsvCell)
        .join(',')
    );
    return { filename: `shopify-cogs-${slug}.csv`, csv: [header.join(','), ...rows].join('\n') };
  }

  if (input.format === 'quickbooks_bills') {
    const header = [
      'BillNo',
      'Supplier',
      'BillDate',
      'DueDate',
      'ItemSKU',
      'Description',
      'Qty',
      'Rate',
      'Amount',
    ].map(escapeCsvCell);
    const rows = input.products.map((p) =>
      [
        `RB-${billDate}`,
        input.vendorName,
        billDate,
        billDate,
        p.storeSku,
        p.title,
        p.monthlyUnitsSold,
        p.newCogs.toFixed(4),
        (p.newCogs * p.monthlyUnitsSold).toFixed(2),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    return { filename: `quickbooks-bills-${slug}.csv`, csv: [header.join(','), ...rows].join('\n') };
  }

  if (input.format === 'xero_bills') {
    const header = [
      '*ContactName',
      '*InvoiceNumber',
      '*InvoiceDate',
      '*DueDate',
      'InventoryItemCode',
      '*Description',
      '*Quantity',
      '*UnitAmount',
      '*AccountCode',
      '*TaxType',
    ].map(escapeCsvCell);
    const rows = input.products.map((p) =>
      [
        input.vendorName,
        `RB-${billDate}`,
        billDate,
        billDate,
        p.storeSku,
        p.title,
        p.monthlyUnitsSold,
        p.newCogs.toFixed(4),
        '310',
        'Tax Exempt',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    return { filename: `xero-bills-${slug}.csv`, csv: [header.join(','), ...rows].join('\n') };
  }

  if (input.format === 'cin7_costs') {
    const header = ['SKU', 'ProductName', 'SupplierName', 'UnitCost', 'RetailPrice', 'Currency'].map(
      escapeCsvCell
    );
    const rows = input.products.map((p) =>
      [p.storeSku, p.title, input.vendorName, p.newCogs.toFixed(4), p.suggestedRetailPrice.toFixed(2), p.currency]
        .map(escapeCsvCell)
        .join(',')
    );
    return { filename: `cin7-cost-update-${slug}.csv`, csv: [header.join(','), ...rows].join('\n') };
  }

  // netsuite_items
  const header = ['External ID', 'Item Name/Number', 'Preferred Vendor', 'Purchase Price', 'Base Price', 'Currency'].map(
    escapeCsvCell
  );
  const rows = input.products.map((p) =>
    [p.storeSku, p.title, input.vendorName, p.newCogs.toFixed(4), p.suggestedRetailPrice.toFixed(2), p.currency]
      .map(escapeCsvCell)
      .join(',')
  );
  return { filename: `netsuite-items-${slug}.csv`, csv: [header.join(','), ...rows].join('\n') };
}
