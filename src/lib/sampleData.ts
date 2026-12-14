import { detectHeaderRow } from './diffEngine';
import type { ParsedFile } from './types';

export interface SampleDataset {
  id: string;
  label: string;
  subtitle: string;
  oldFile: ParsedFile;
  newFile: ParsedFile;
}

const NORTHSTAR_Q3_ROWS: string[][] = [
  ['NORTHSTAR SPECIALTY WHOLESALE LLC', '', '', '', '', ''],
  ['Quarterly Wholesale Catalog — Effective July 1, 2026', '', '', '', '', ''],
  ['Terms: Net 30 | FOB Chicago Warehouse | All Prices in USD', '', '', '', '', ''],
  ['', '', '', '', '', ''],
  ['Item Code', 'Product Description', 'Case Price', 'Case Pack', 'Unit', 'Currency'],
  ['NSF-0014', 'Organic Cold-Brew Coffee Concentrate 32oz', '$24.00', '12', 'bottle', 'USD'],
  ['NSF-0029', 'Artisan Roasted Almond Butter 16oz', '$48.00', 'Case of 24', 'jar', 'USD'],
  ['NSF-0042', 'Single-Origin Matcha Tin 100g', '$62.50', '10', 'tin', 'USD'],
  ['NSF/108', 'Extra Virgin Koroneiki Olive Oil 750ml', '$118.00', '12', 'bottle', 'USD'],
  ['NSF-115', 'Raw Wildflower Honey Squeeze 12oz', '$42.00', '12', 'bottle', 'USD'],
  ['NSF-204', 'Gluten-Free Rolled Oats Bulk Bag 5lb', '$36.00', '6', 'bag', 'USD'],
  ['NSF-219', 'Sparkling Blood Orange Botanical 12oz', '$19.20', '24', 'can', 'USD'],
  ['NSF-244', 'Smoked Maldon Sea Salt Flakes 250g', '$14.50', '6', 'box', 'USD'],
  ['NSF-302', 'Dark Chocolate 72% Cacao Bar 85g', '$31.20', '12', 'bar', 'USD'],
  ['NSF-310', 'Barista Oat Milk Tetra Pak 1L (1–9 cases)', '$26.40', '12', 'carton', 'USD'],
  ['NSF-405', 'Tahini Stone-Ground Sesame Paste 500g', '$38.40', '12', 'jar', 'USD'],
  ['NSF-501', 'Aged Balsamic Vinegar Modena IGP 500ml', '$74.00', '6', 'bottle', 'USD'],
  ['NSF-612', 'Heirloom Popcorn Kernels 2lb Pouch', '$28.80', '12', 'pouch', 'USD'],
  ['NSF-709', 'Cardamom Chai Spice Concentrate 1L', '$34.00', '8', 'bottle', 'USD'],
];

const NORTHSTAR_Q4_ROWS: string[][] = [
  ['NORTHSTAR SPECIALTY WHOLESALE LLC', '', '', '', '', ''],
  ['Updated Price List — Effective October 1, 2026', '', '', '', '', ''],
  ['', '', '', '', '', ''],
  ['SKU', 'Description', 'Wholesale Price', 'Pack Qty', 'UOM', 'Currency'],
  // Shrinkflation #1: Same $24.00 case price, pack dropped 12 -> 10 (+20% true unit cost!)
  ['NSF-0014', 'Organic Cold-Brew Coffee Concentrate 32oz', '$24.00', '10', 'bottle', 'USD'],
  // Shrinkflation #2: Same $48.00 price, pack dropped 24 -> 20 (+20% true unit cost!)
  ['NSF-0029', 'Artisan Roasted Almond Butter 16oz', '$48.00', 'Case of 20', 'jar', 'USD'],
  // Normalized SKU drift (NSF 42 vs NSF-0042) + 8.8% quiet hike
  ['NSF 42', 'Single-Origin Matcha Tin 100g', '$68.00', '10', 'tin', 'USD'],
  // Normalized SKU drift (NSF-108 vs NSF/108) + 14.4% hike
  ['NSF-108', 'Extra Virgin Koroneiki Olive Oil 750ml', '$135.00', '12', 'bottle', 'USD'],
  // Quiet 6.7% price hike
  ['NSF-115', 'Raw Wildflower Honey Squeeze 12oz', '$44.80', '12', 'bottle', 'USD'],
  // Price drop (-8.3%)
  ['NSF-204', 'Gluten-Free Rolled Oats Bulk Bag 5lb', '$33.00', '6', 'bag', 'USD'],
  // Unchanged
  ['NSF-219', 'Sparkling Blood Orange Botanical 12oz', '$19.20', '24', 'can', 'USD'],
  // Extreme anomaly / likely vendor decimal typo ($14.50 -> $145.00!)
  ['NSF-244', 'Smoked Maldon Sea Salt Flakes 250g', '$145.00', '6', 'box', 'USD'],
  // Price drop (-5.8%)
  ['NSF-302', 'Dark Chocolate 72% Cacao Bar 85g', '$29.40', '12', 'bar', 'USD'],
  // Duplicate SKU tiered volume pricing (flagged in Exceptions!)
  ['NSF-310', 'Barista Oat Milk Tetra Pak 1L (1–9 cases)', '$28.80', '12', 'carton', 'USD'],
  ['NSF-310', 'Barista Oat Milk Tetra Pak 1L (10+ cases)', '$25.20', '12', 'carton', 'USD'],
  // Unchanged
  ['NSF-405', 'Tahini Stone-Ground Sesame Paste 500g', '$38.40', '12', 'jar', 'USD'],
  // Renamed SKU candidate (NSF-501 -> NSF-501R) for 1-click fuzzy resolution
  ['NSF-501R', 'Aged Balsamic Vinegar Modena IGP 500ml Reserve', '$82.00', '6', 'bottle', 'USD'],
  // NSF-612 removed (discontinued), NSF-709 hiked +11.8%
  ['NSF-709', 'Cardamom Chai Spice Concentrate 1L', '$38.00', '8', 'bottle', 'USD'],
  // Newly added SKUs
  ['NSF-810', 'Yuzu Ginger Craft Soda 12oz', '$21.60', '24', 'can', 'USD'],
  ['NSF-815', 'Ceremonial Hojicha Roasted Green Tea 100g', '$54.00', '10', 'tin', 'USD'],
];

const EUROTECH_OLD_ROWS: string[][] = [
  ['SKU', 'Product Title', 'Net Price', 'Pack', 'Currency'],
  ['ET-101', 'USB-C 100W GaN Charger Bulk (Pack of 10)', '€185,00', '10', 'EUR'],
  ['ET-104', 'Braided Thunderbolt 4 Cable 2m', '€142,50', '10', 'EUR'],
  ['ET-209', 'Aluminum Laptop Stand Foldable', '€310,00', '10', 'EUR'],
  ['ET-315', 'Mechanical Keycap Set PBT ISO-DE', '€1.240,50', '50', 'EUR'],
  ['ET-402', 'MagSafe Desk Qi2 Wireless Pad', '€216,00', '12', 'EUR'],
  ['ET-510', 'NVMe M.2 USB4 Enclosure', '€390,00', '10', 'EUR'],
];

const EUROTECH_NEW_ROWS: string[][] = [
  ['Article #', 'Description', 'List Price', 'Box Qty', 'CCY'],
  ['ET-101', 'USB-C 100W GaN Charger Bulk (Pack of 8)', '€185,00', '8', 'EUR'],
  ['ET-104', 'Braided Thunderbolt 4 Cable 2m', '€156,00', '10', 'EUR'],
  ['ET 209', 'Aluminum Laptop Stand Foldable', '€295,00', '10', 'EUR'],
  ['ET-315', 'Mechanical Keycap Set PBT ISO-DE', '€1.345,00', '50', 'EUR'],
  ['ET-402', 'MagSafe Desk Qi2 Wireless Pad', '€216,00', '12', 'EUR'],
  ['ET-601', 'Dual 4K HDMI Dock USB-C', '€520,00', '10', 'EUR'],
];

export const SAMPLE_DATASETS: SampleDataset[] = [
  {
    id: 'northstar-wholesale',
    label: 'Wholesale Food & Retail (USD)',
    subtitle: '18 SKUs · 2 shrinkflation leaks · SKU drift · typo anomaly · renamed SKU',
    oldFile: {
      id: 'sample_ns_old',
      fileName: 'NorthStar_Wholesale_Q3_2026.xlsx',
      fileSize: 18420,
      sourceType: 'sample',
      sheets: [{ name: 'Q3 Price List', rows: NORTHSTAR_Q3_ROWS, score: 100 }],
      activeSheetIndex: 0,
      headerRowIndex: detectHeaderRow(NORTHSTAR_Q3_ROWS),
      detectedCurrency: 'USD',
    },
    newFile: {
      id: 'sample_ns_new',
      fileName: 'NorthStar_Wholesale_Q4_2026.pdf',
      fileSize: 24910,
      sourceType: 'sample',
      sheets: [{ name: 'Q4 Updated Catalog', rows: NORTHSTAR_Q4_ROWS, score: 100 }],
      activeSheetIndex: 0,
      headerRowIndex: detectHeaderRow(NORTHSTAR_Q4_ROWS),
      detectedCurrency: 'USD',
      aiNote: 'Sample PDF catalog pre-extracted for instant demo',
    },
  },
  {
    id: 'eurotech-eu',
    label: 'EU E-Commerce Distributor (EUR)',
    subtitle: '6 SKUs · European comma decimals (€1.240,50) · pack shrinkflation',
    oldFile: {
      id: 'sample_eu_old',
      fileName: 'EuroTech_H1_Catalog_EUR.csv',
      fileSize: 4120,
      sourceType: 'sample',
      sheets: [{ name: 'EUR Pricing', rows: EUROTECH_OLD_ROWS, score: 80 }],
      activeSheetIndex: 0,
      headerRowIndex: 0,
      detectedCurrency: 'EUR',
    },
    newFile: {
      id: 'sample_eu_new',
      fileName: 'EuroTech_H2_Catalog_EUR.csv',
      fileSize: 4380,
      sourceType: 'sample',
      sheets: [{ name: 'EUR Pricing', rows: EUROTECH_NEW_ROWS, score: 80 }],
      activeSheetIndex: 0,
      headerRowIndex: 0,
      detectedCurrency: 'EUR',
    },
  },
  {
    id: 'sysco-foodservice',
    label: 'Sysco Foodservice Distribution (USD)',
    subtitle: '13 SKUs · Heavy Cream & Sourdough pack shrink · SKU slash drift · #10 Can typo',
    oldFile: {
      id: 'sample_sys_old',
      fileName: 'Sysco_Midwest_Q3_2026.csv',
      fileSize: 1180,
      sourceType: 'sample',
      sheets: [
        {
          name: 'Q3 Contract Sheet',
          score: 100,
          rows: [
            ['SYSCO MIDWEST FOODSERVICE DISTRIBUTION LLC', '', '', '', '', ''],
            ['Quarterly Contract Price Sheet — Effective July 1 2026', '', '', '', '', ''],
            ['Account #448910 | Terms: Net 21 | Delivery: Chicago Metro | Currency: USD', '', '', '', '', ''],
            ['', '', '', '', '', ''],
            ['SUPC', 'Item Description', 'Pack Size', 'Unit', 'Case Price', 'Currency'],
            ['SYS-10428', 'Heavy Whipping Cream 40% Ultra-Pasteurized', '12', 'quart', '$57.60', 'USD'],
            ['SYS-10915', 'Avocado Hass Grade-A Fresh 48ct Case', '48', 'each', '$64.80', 'USD'],
            ['SYS-20310', 'USDA Prime Boneless Ribeye Lip-On 14lb Avg', '14', 'lb', '$231.00', 'USD'],
            ['SYS-21884', 'Extra Virgin Olive Oil Cold-Pressed 1 Gallon', '4', 'gallon', '$116.00', 'USD'],
            ['SYS-30412', 'Artisan Sourdough Country Boule Par-Baked', '16', 'loaf', '$44.80', 'USD'],
            ['SYS-31090', 'Organic Baby Spinach Triple-Washed Clamshell', '6', 'lb', '$25.50', 'USD'],
            ['SYS-40221', 'Parmigiano Reggiano 24-Month Aged Wedge', '8', 'lb', '$112.00', 'USD'],
            ['SYS-41805', 'San Marzano DOP Whole Peeled Tomatoes #10 Can', '6', 'can', '$36.00', 'USD'],
            ['SYS-50112', 'Wild Alaskan King Salmon Fillet Skin-On', '10', 'lb', '$195.00', 'USD'],
            ['SYS-60440', 'Single-Origin Espresso Whole Bean Dark Roast', '6', 'lb', '$54.00', 'USD'],
            ['SYS-70218', 'Unsalted European Style Butter 83% Fat 1lb', '36', 'lb', '$144.00', 'USD'],
            ['SYS-80901', 'Compostable Kraft Takeout Container 32oz', '200', 'each', '$48.00', 'USD'],
          ],
        },
      ],
      activeSheetIndex: 0,
      headerRowIndex: 4,
      detectedCurrency: 'USD',
    },
    newFile: {
      id: 'sample_sys_new',
      fileName: 'Sysco_Midwest_Q4_2026.csv',
      fileSize: 1265,
      sourceType: 'sample',
      sheets: [
        {
          name: 'Q4 Contract Sheet',
          score: 100,
          rows: [
            ['SYSCO MIDWEST FOODSERVICE DISTRIBUTION LLC', '', '', '', '', ''],
            ['Quarterly Contract Price Sheet — Effective October 1 2026', '', '', '', '', ''],
            ['Account #448910 | Terms: Net 21 | Delivery: Chicago Metro | Currency: USD', '', '', '', '', ''],
            ['', '', '', '', '', ''],
            ['SUPC', 'Item Description', 'Pack Size', 'Unit', 'Case Price', 'Currency'],
            ['SYS-10428', 'Heavy Whipping Cream 40% Ultra-Pasteurized', '10', 'quart', '$57.60', 'USD'],
            ['SYS-10915', 'Avocado Hass Grade-A Fresh 48ct Case', '48', 'each', '$72.00', 'USD'],
            ['SYS/20310', 'USDA Prime Boneless Ribeye Lip-On 14lb Avg', '14', 'lb', '$245.00', 'USD'],
            ['SYS-21884', 'Extra Virgin Olive Oil Cold-Pressed 1 Gallon', '4', 'gallon', '$129.60', 'USD'],
            ['SYS-30412', 'Artisan Sourdough Country Boule Par-Baked', '14', 'loaf', '$44.80', 'USD'],
            ['SYS-31090', 'Organic Baby Spinach Triple-Washed Clamshell', '6', 'lb', '$25.50', 'USD'],
            ['SYS-40221', 'Parmigiano Reggiano 24-Month Aged Wedge', '8', 'lb', '$118.40', 'USD'],
            ['SYS-41805', 'San Marzano DOP Whole Peeled Tomatoes #10 Can', '6', 'can', '$360.00', 'USD'],
            ['SYS-50112', 'Wild Alaskan King Salmon Fillet Skin-On', '10', 'lb', '$185.00', 'USD'],
            ['SYS-60440', 'Single-Origin Espresso Whole Bean Dark Roast', '6', 'lb', '$54.00', 'USD'],
            ['SYS-70218', 'Unsalted European Style Butter 83% Fat 1lb', '36', 'lb', '$154.80', 'USD'],
            ['SYS-80901', 'Compostable Kraft Takeout Container 32oz', '200', 'each', '$44.00', 'USD'],
            ['SYS-90450', 'Oat Barista Blend Shelf-Stable 32oz Carton', '12', 'carton', '$37.20', 'USD'],
          ],
        },
      ],
      activeSheetIndex: 0,
      headerRowIndex: 4,
      detectedCurrency: 'USD',
    },
  },
];

export const DOWNLOADABLE_SAMPLE_FILES = {
  compareOld: '/samples/Sysco_Midwest_Q3_2026.csv',
  compareNew: '/samples/Sysco_Midwest_Q4_2026.csv',
  invoiceCsv: '/samples/NorthStar_INV-2026-8841_Invoice.csv',
  rfqQuoteEurCsv: '/samples/RFQ_Quote_Alpine_EUR.csv',
  shopifyProductsCsv: '/samples/Shopify_Products_Export_Sample.csv',
} as const;

