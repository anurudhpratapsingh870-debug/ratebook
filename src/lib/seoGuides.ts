import type { WorkbenchView } from './workbenchMetrics';

export interface GuideComparisonRow {
  criterion: string;
  manualOrLegacy: string;
  ratebook: string;
}

export interface GuideFaqItem {
  q: string;
  a: string;
}

export interface SeoGuidePage {
  slug: string;
  category: string;
  regionTag: string;
  title: string;
  shortTitle: string;
  metaTitle: string;
  metaDescription: string;
  heroSummary: string;
  painPoints: string[];
  workflowSteps: { title: string; detail: string }[];
  comparisonRows: GuideComparisonRow[];
  faqs: GuideFaqItem[];
  launchTarget: {
    view: WorkbenchView;
    label: string;
    sampleDatasetId?: 'us_wholesale' | 'eu_electronics';
  };
}

export const SEO_GUIDE_PAGES: SeoGuidePage[] = [
  {
    slug: 'compare-sysco-usfoods-price-lists',
    category: 'Wholesale & F&B Audits',
    regionTag: 'US · Foodservice & Distribution',
    title: 'Compare Sysco, US Foods & Wholesale Distributor Price Lists in Seconds',
    shortTitle: 'Compare Distributor Price Lists',
    metaTitle: 'Compare Sysco & Wholesale Price Lists | RateBook',
    metaDescription:
      'Compare weekly PDF and Excel wholesale foodservice price lists without VLOOKUP errors. Catch unit-cost hikes, pack changes, and typos automatically.',
    heroSummary:
      'Weekly distributor sheets from Sysco, US Foods, UNFI, and regional importers routinely mix multi-row address banners, changing SKU punctuation, and hidden case-count drops. RateBook parses them into a clean, auditable variance ledger.',
    painPoints: [
      'PDF price sheets require messy copy-paste before Excel formulas even run.',
      'Suppliers insert blank rows or promo banners above the SKU header every month.',
      'A $24.00 case dropping from 12 bottles to 10 bottles looks like 0% inflation in VLOOKUP.',
    ],
    workflowSteps: [
      {
        title: '1. Drop Baseline & New Distributor Files',
        detail:
          'Upload last quarter’s Excel/CSV/PDF rate card on the left and the new update on the right. Multi-tab workbooks and header rows are scored automatically.',
      },
      {
        title: '2. Isolate Hikes, Shrinkflation & Typo Spikes',
        detail:
          'RateBook normalizes SKUs (e.g. NSF-0042 = NSF 42), divides line price by pack size, and separates genuine 8–15% increases from 900% vendor decimal typos.',
      },
      {
        title: '3. Send Pre-Filled Pushback & Lock 12-Month History',
        detail:
          'Click Draft Pushback Email to generate a SKU-by-SKU dispute citing exact dollar exposure, then save the snapshot inside Vendors to catch creeping quarterly hikes.',
      },
    ],
    comparisonRows: [
      {
        criterion: 'PDF + multi-tab Excel ingestion',
        manualOrLegacy: 'Manual copy-paste or separate converter',
        ratebook: 'Local browser parse + Gemini AI fallback',
      },
      {
        criterion: 'Pack-size change detection',
        manualOrLegacy: 'Ignored by standard VLOOKUP',
        ratebook: 'Auto-calculated effective unit cost',
      },
      {
        criterion: 'Supplier pushback draft',
        manualOrLegacy: '20–40 min written manually',
        ratebook: '1-click email citing exact SKUs & deltas',
      },
    ],
    faqs: [
      {
        q: 'Do my confidential distributor contracts leave my browser?',
        a: 'No for Excel, CSV, and text PDFs—they run 100% locally in your browser. Scanned PDFs sent through AI table extraction are processed statelessly and never stored.',
      },
      {
        q: 'Can I compare new invoices against an approved distributor price list?',
        a: 'Yes. Switch to the Invoices tab to verify billed invoice line prices, case counts, and fuel surcharges against any saved catalog baseline.',
      },
    ],
    launchTarget: {
      view: 'compare',
      label: 'Run Wholesale Food & Retail Audit (USD)',
      sampleDatasetId: 'us_wholesale',
    },
  },
  {
    slug: 'detect-supplier-shrinkflation-excel',
    category: 'Margin Protection',
    regionTag: 'US & EU · E-Commerce & Retail',
    title: 'How to Detect Hidden Supplier Shrinkflation in Excel Price Lists',
    shortTitle: 'Detect Pack-Size Shrinkflation',
    metaTitle: 'Detect Supplier Shrinkflation in Excel | RateBook',
    metaDescription:
      'Stop missing silent pack-size reductions when wholesale case prices stay flat. See how RateBook computes effective unit cost across columns and inline titles.',
    heroSummary:
      'Suppliers often keep the headline case price identical ($24.00 → $24.00) while quietly trimming case count from 12 to 10 or jar weight from 500g to 400g. Standard spreadsheet price diffs report $0.00 change—costing your store 20% margin.',
    painPoints: [
      'Excel =VLOOKUP() checks column D (Case Price) and reports 0.0% change.',
      'Pack size is frequently buried inside the product title ("Organic Cold-Brew 12x32oz" → "10x32oz").',
      'Without unit-cost math, retail prices stay unchanged while gross margin quietly collapses.',
    ],
    workflowSteps: [
      {
        title: '1. Parse Dedicated Pack Columns & Inline Titles',
        detail:
          'RateBook extracts pack quantities from numeric Pack/Case columns AND inline patterns like "12x500ml", "Case of 24", or "Pack/10".',
      },
      {
        title: '2. Compute True Per-Unit Cost Delta',
        detail:
          'Baseline $24.00 ÷ 12 = $2.00/unit. Updated $24.00 ÷ 10 = $2.40/unit. RateBook isolates the +20.0% hike under the Shrinkflation filter tab.',
      },
      {
        title: '3. Roll Impact Into Store Retail Margins',
        detail:
          'Open the Margins workspace to check which Shopify SKUs or multi-ingredient bundles breach your gross margin floor and export updated COGS CSVs.',
      },
    ],
    comparisonRows: [
      {
        criterion: 'Inline title pack parsing ("12x500ml")',
        manualOrLegacy: 'Fragile regex / manual split columns',
        ratebook: 'Automatic column + title extraction',
      },
      {
        criterion: 'Flat-price shrinkflation alert',
        manualOrLegacy: 'Reported as $0.00 Unchanged',
        ratebook: 'Flagged in dedicated Shrinkflation tab',
      },
      {
        criterion: 'Store bundle BOM margin check',
        manualOrLegacy: 'Separate cost-of-goods spreadsheet',
        ratebook: 'Built-in Shopify & bundle margin guard',
      },
    ],
    faqs: [
      {
        q: 'What if pack sizes live in the description instead of a separate column?',
        a: 'RateBook scans both dedicated Pack Qty columns and inline phrasing such as "12x", "Case of 24", or "Pk 6" inside product titles.',
      },
      {
        q: 'Does it work if a vendor increases both price AND shrinks pack size?',
        a: 'Yes—both effects compound inside Effective Unit Cost so you see the full percentage impact accurately.',
      },
    ],
    launchTarget: {
      view: 'margins',
      label: 'Open Retail Margin Floor Guard',
    },
  },
  {
    slug: 'invoice-vs-rate-card-audit',
    category: 'Accounts Payable Guard',
    regionTag: 'US & EU · SMB Finance & AP',
    title: 'Invoice vs. Price List Audit: Catch Vendor Overbilling Before You Pay',
    shortTitle: 'Invoice vs. Rate Card Audit',
    metaTitle: 'Invoice vs Price List Overcharge Audit | RateBook',
    metaDescription:
      'Audit supplier PDF and Excel invoices line-by-line against approved rate cards. Catch overbilled cents, pack mismatches, and unapproved surcharges instantly.',
    heroSummary:
      'Even after you negotiate a clean annual rate card, warehouse invoices regularly drift—billed $2 to $15 higher per case, packed 10 instead of 12, or padded with unapproved diesel and liftgate surcharges.',
    painPoints: [
      'Manual 3-way invoice checking takes 15–30 minutes per multi-page PDF invoice.',
      'Enterprise AP suites like Precoro or Procurify cost $499–$999+/month with annual lock-in.',
      'Small $40–$350 invoice discrepancies slip past busy bookkeepers every week.',
    ],
    workflowSteps: [
      {
        title: '1. Select Your Approved Vendor Rate Card',
        detail:
          'Anchor your check to any saved supplier catalog snapshot inside RateBook—or POST parsed invoices directly to your workspace webhook endpoint.',
      },
      {
        title: '2. Upload Invoice PDF, Excel, or CSV',
        detail:
          'Verify every billed SKU against contracted case price and pack count, while automatically surfacing unapproved fuel, freight, or pallet fees.',
      },
      {
        title: '3. Generate Credit Memo & Track Dollars Recovered',
        detail:
          'Draft a ready-to-send Credit Memo request citing Invoice # and exact discrepancy dollars, then log the claim in Disputes to track ROI.',
      },
    ],
    comparisonRows: [
      {
        criterion: 'Line-by-line rate card match',
        manualOrLegacy: 'Manual eyeball check or $500+/mo ERP',
        ratebook: 'Included in Growth ($249/mo) & higher',
      },
      {
        criterion: 'Unapproved surcharge isolation',
        manualOrLegacy: 'Hidden inside freight totals',
        ratebook: 'Flagged automatically as Unapproved Fee',
      },
      {
        criterion: 'Credit memo + recovery ROI log',
        manualOrLegacy: 'Untracked email threads',
        ratebook: '1-click draft + Disputes ROI ledger',
      },
    ],
    faqs: [
      {
        q: 'Can RateBook read scanned PDF invoices from wholesale suppliers?',
        a: 'Yes. Upload any PDF invoice in the Invoices tab and RateBook extracts invoice number, date, SKUs, quantities, pack counts, and surcharges into the audit ledger.',
      },
      {
        q: 'Can I automate alerts via Slack or webhook?',
        a: 'Yes. Configure your price-hike %, invoice dollar threshold, and Slack/Discord/Teams webhook URL inside the Webhook Receiver section on the Invoices tab.',
      },
    ],
    launchTarget: {
      view: 'invoices',
      label: 'Test Live Invoice Overcharge Audit',
    },
  },
  {
    slug: 'ratebook-vs-excel-vlookup-supplydiff',
    category: 'Tool Comparison',
    regionTag: 'Global · Procurement Teams',
    title: 'RateBook vs. Excel VLOOKUP, SupplyDiff, SupplierDelta & Precoro',
    shortTitle: 'RateBook vs. Alternatives',
    metaTitle: 'RateBook vs Excel VLOOKUP & SupplyDiff | Comparison',
    metaDescription:
      'Compare RateBook against Excel VLOOKUP, CSV-only diff tools, and enterprise P2P suites. See why hybrid PDF + shrinkflation + invoice auditing wins.',
    heroSummary:
      'Buyers today are stuck between brittle $0 spreadsheet macros, one-off CSV utilities that ignore PDFs and pack sizes, and $500–$1,000/mo enterprise procurement suites. RateBook bridges the exact gap for growing US and EU buyers.',
    painPoints: [
      'Generic AI chatbots hallucinate sums or truncate rows on 1,000+ SKU wholesale sheets.',
      'CSV-only diff tools fail as soon as a vendor sends a PDF catalog or EU comma decimals.',
      'Enterprise P2P tools demand onboarding calls, IT implementation, and $6,000+/yr minimums.',
    ],
    workflowSteps: [
      {
        title: 'Deterministic Math Without Spreadsheet Fragility',
        detail:
          'Every price diff, FX conversion, and margin calculation runs in deterministic code—never trusting an LLM to add up your accounts payable.',
      },
      {
        title: 'Full Procurement Loop Under One Roof',
        detail:
          'Move seamlessly from Catalog Diff → 12-Month Vendor History → Invoice Audit → Multi-Vendor RFQ Leveling → Store Margin Guard → Dispute Recovery.',
      },
      {
        title: 'Transparent Self-Serve Pricing ($0 to $799/mo)',
        detail:
          'Use browser CSV/Excel diffing free forever without signup, and upgrade self-serve on Growth ($249/mo), Scale ($499/mo), or Enterprise ($799/mo) with USD/EUR billing.',
      },
    ],
    comparisonRows: [
      {
        criterion: 'PDF + Excel + CSV ingestion',
        manualOrLegacy: 'Excel manual / CSV tools skip PDF',
        ratebook: 'Built-in local + Gemini PDF fallback',
      },
      {
        criterion: 'Invoice check + RFQ leveling + Margin guard',
        manualOrLegacy: '$500–$1,000/mo enterprise suites only',
        ratebook: 'Included in Growth ($249/mo) – Enterprise ($799/mo)',
      },
      {
        criterion: 'EU (€1.240,50) & multi-currency FX',
        manualOrLegacy: 'Frequent locale formula breakage',
        ratebook: 'Native US/EU decimals + FX leveling',
      },
    ],
    faqs: [
      {
        q: 'Why not just paste two CSVs into ChatGPT?',
        a: 'General AI chats frequently skip rows on large catalogs, misread European comma decimals, and miss silent pack shrinkflation. RateBook uses strict deterministic math.',
      },
      {
        q: 'Can European companies pay in EUR with VAT invoicing?',
        a: 'Yes. Growth, Scale, and Enterprise tiers support USD and EUR card, ACH/SEPA, and VAT-compliant invoicing.',
      },
    ],
    launchTarget: {
      view: 'compare',
      label: 'Try Side-by-Side Diff Free',
      sampleDatasetId: 'us_wholesale',
    },
  },
  {
    slug: 'eu-supplier-price-diff-rfq-leveling',
    category: 'International & Multi-Currency',
    regionTag: 'EU & UK · Importers & Distributors',
    title: 'EU Comma-Decimal (€1.240,50) Price Diff & Multi-Currency RFQ Leveling',
    shortTitle: 'EU Formats & RFQ Leveling',
    metaTitle: 'EU Price List Diff & Multi-Currency RFQ Matrix | RateBook',
    metaDescription:
      'Compare European comma-decimal price lists accurately and level competing US, EU, and UK supplier quotes with FX, freight, duty, VAT, and MOQ math.',
    heroSummary:
      'Cross-border buyers comparing quotes from German (EUR), UK (GBP), and US (USD) suppliers face constant formatting corruption in Excel—turning €1.240,50 into text or missing import duties and case-pack differences.',
    painPoints: [
      'Excel US locale settings silently corrupt European "1.240,50" decimals or misread thousands separators.',
      'A cheaper unit price in EUR often loses once 5.5% freight, 3.5% import duty, and higher MOQs are added.',
      'Splitting a purchase order across 2–3 winning vendors manually takes hours of spreadsheet cleanup.',
    ],
    workflowSteps: [
      {
        title: '1. Automatic US & EU Number Detection',
        detail:
          'RateBook detects whether a column uses US dot-decimals ($1,240.50) or EU comma-decimals (€1.240,50) and warns immediately if files mix currencies.',
      },
      {
        title: '2. Level Competing Quotes by True Landed Cost',
        detail:
          'In the RFQ tab, pick your base currency (USD, EUR, GBP, CAD, AUD), adjust freight % and import duty/VAT %, and enforce MOQ thresholds.',
      },
      {
        title: '3. Export Split-Order Purchase Orders',
        detail:
          'See exact Split-Order Savings vs. the cheapest single supplier and download clean per-vendor PO CSV files in one click.',
      },
    ],
    comparisonRows: [
      {
        criterion: 'EU comma-decimal (€1.240,50) parsing',
        manualOrLegacy: 'Breaks Excel NUMBERVALUE / locale',
        ratebook: 'Handled natively per row & file',
      },
      {
        criterion: 'FX + freight + duty + MOQ leveling',
        manualOrLegacy: 'Complex manual multi-tab workbooks',
        ratebook: 'Instant interactive matrix in RFQ tab',
      },
      {
        criterion: 'Split-vendor PO CSV exports',
        manualOrLegacy: 'Manual filtering & copy-paste',
        ratebook: '1-click winning SKU CSV per vendor',
      },
    ],
    faqs: [
      {
        q: 'Which currencies are supported in RFQ Bid Leveling?',
        a: 'Base normalization supports USD, EUR, GBP, CAD, and AUD, while uploaded quote lines can also parse INR and CNY symbols cleanly.',
      },
      {
        q: 'Does RateBook load a realistic European supplier test dataset?',
        a: 'Yes—click Launch EU Electronics Audit below to inspect a EUR comma-decimal price list with VAT/currency checks immediately.',
      },
    ],
    launchTarget: {
      view: 'rfq',
      label: 'Open Multi-Currency RFQ Matrix',
      sampleDatasetId: 'eu_electronics',
    },
  },
];

export function findSeoGuideBySlug(slug: string | null | undefined): SeoGuidePage {
  if (!slug) return SEO_GUIDE_PAGES[0];
  return SEO_GUIDE_PAGES.find((g) => g.slug === slug) ?? SEO_GUIDE_PAGES[0];
}
