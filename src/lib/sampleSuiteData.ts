import type { InvoiceLineInput } from './invoiceGuard';
import type { StoreProductRecord } from './marginAndErp';
import type { RfqBasketRequirement, RfqVendorQuote } from './rfqLeveling';

export interface DisputeRecord {
  id: string;
  ownerId: string;
  orgId?: string;
  vendorId: string;
  vendorName: string;
  type: 'price_hike' | 'shrinkflation' | 'invoice_overcharge';
  referenceLabel: string;
  currency: string;
  claimedAmount: number;
  recoveredAmount: number;
  status: 'draft' | 'sent' | 'countered' | 'resolved' | 'rejected';
  approvalStatus: 'pending' | 'approved' | 'rejected';
  counterOfferNote: string;
  emailSubject: string;
  emailBody: string;
  qboVendorCreditId?: string;
  updatedAtIso: string;
}

export type OutboundWebhookEventType =
  | 'price_hike_detected'
  | 'shrinkflation_detected'
  | 'invoice_overcharge'
  | 'dispute_logged'
  | 'dispute_resolved';

export const ALL_OUTBOUND_WEBHOOK_EVENTS: {
  id: OutboundWebhookEventType;
  label: string;
  description: string;
}[] = [
  {
    id: 'price_hike_detected',
    label: 'Price Hike Detected',
    description: 'Fires when a catalog diff finds unit cost increases above your alert threshold.',
  },
  {
    id: 'shrinkflation_detected',
    label: 'Pack Shrinkflation Caught',
    description: 'Fires when pack size drops while billed case price stays flat or rises.',
  },
  {
    id: 'invoice_overcharge',
    label: 'Invoice Overcharge Flagged',
    description: 'Fires when an audited supplier invoice exceeds approved rate-card prices.',
  },
  {
    id: 'dispute_logged',
    label: 'Dispute Claim Logged',
    description: 'Fires when a new credit memo or price rollback claim is added to the ledger.',
  },
  {
    id: 'dispute_resolved',
    label: 'Dispute Resolved / Recovered',
    description: 'Fires when a dispute is marked resolved and recovered savings are recorded.',
  },
];

export interface WorkspaceSettingsRecord {
  inboundAlias: string;
  inboundWebhookToken: string;
  alertMinHikePct: number;
  alertMinOvercharge: number;
  alertOnShrinkflation: boolean;
  alertOnSurcharges: boolean;
  slackWebhookUrl: string;
  notifyEmailEnabled: boolean;
  outboundWebhookUrl: string;
  outboundWebhookSecret: string;
  outboundWebhookEnabled: boolean;
  outboundWebhookEvents: OutboundWebhookEventType[];
  targetMarginFloorPct: number;
  baseCurrency: string;
  invoiceToleranceAmount: number;
  invoiceTolerancePct: number;
  monthlyAiExtractions: number;
  aiUsageMonth: string;
  benchmarkOptIn?: boolean;
  workspaceVertical?: 'foodservice' | 'wholesale_distribution' | 'retail_cpg' | 'manufacturing';
  workspaceRegion?: 'us_northeast' | 'us_midwest' | 'us_west' | 'us_south' | 'eu_uk' | 'global';
}

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettingsRecord = {
  inboundAlias: 'audit+buyer@inbound.ratebook.app',
  inboundWebhookToken: '',
  alertMinHikePct: 5,
  alertMinOvercharge: 50,
  alertOnShrinkflation: true,
  alertOnSurcharges: true,
  slackWebhookUrl: '',
  notifyEmailEnabled: true,
  outboundWebhookUrl: '',
  outboundWebhookSecret: '',
  outboundWebhookEnabled: false,
  outboundWebhookEvents: [
    'price_hike_detected',
    'shrinkflation_detected',
    'invoice_overcharge',
    'dispute_logged',
    'dispute_resolved',
  ],
  targetMarginFloorPct: 48,
  baseCurrency: 'USD',
  invoiceToleranceAmount: 0.05,
  invoiceTolerancePct: 0,
  monthlyAiExtractions: 0,
  aiUsageMonth: new Date().toISOString().slice(0, 7),
  benchmarkOptIn: false,
  workspaceVertical: 'wholesale_distribution',
  workspaceRegion: 'us_northeast',
};

export const SAMPLE_INVOICE_PAYLOAD = {
  invoiceNumber: 'INV-2026-8841',
  invoiceDate: '2026-10-14',
  vendorId: 'sample_vendor_northstar',
  vendorName: 'NorthStar Specialty Wholesale',
  currency: 'USD',
  lines: [
    {
      id: 'inv_1',
      sku: 'NSF-0014',
      description: 'Organic Cold-Brew Coffee Concentrate 32oz',
      qtyBilled: 18,
      billedLinePrice: 24.0,
      packQty: 10, // Shrinkflation vs Q3 agreed pack of 12!
      packUnit: 'bottle',
    },
    {
      id: 'inv_2',
      sku: 'NSF-0042',
      description: 'Single-Origin Matcha Tin 100g',
      qtyBilled: 8,
      billedLinePrice: 68.0, // Overcharged vs Q3 agreed $62.50
      packQty: 10,
      packUnit: 'tin',
    },
    {
      id: 'inv_3',
      sku: 'NSF-108',
      description: 'Extra Virgin Koroneiki Olive Oil 750ml',
      qtyBilled: 10,
      billedLinePrice: 135.0, // Overcharged vs Q3 agreed $118.00
      packQty: 12,
      packUnit: 'bottle',
    },
    {
      id: 'inv_4',
      sku: 'NSF-115',
      description: 'Raw Wildflower Honey Squeeze 12oz',
      qtyBilled: 12,
      billedLinePrice: 42.0, // Clean match
      packQty: 12,
      packUnit: 'bottle',
    },
    {
      id: 'inv_5',
      sku: 'NSF-204',
      description: 'Gluten-Free Rolled Oats Bulk Bag 5lb',
      qtyBilled: 10,
      billedLinePrice: 33.0, // Below agreed $36.00 (price drop)
      packQty: 6,
      packUnit: 'bag',
    },
    {
      id: 'inv_6',
      sku: 'FEE-FUEL',
      description: 'Q4 Diesel Fuel & Liftgate Surcharge',
      qtyBilled: 1,
      billedLinePrice: 68.5,
      packQty: 1,
      packUnit: 'fee',
      isSurcharge: true,
    },
  ] as InvoiceLineInput[],
};

export const SAMPLE_RFQ_BASKET: RfqBasketRequirement[] = [
  { sku: 'NSF-0014', normalizedSku: 'NSF14', name: 'Organic Cold-Brew Concentrate 32oz', orderQtyUnits: 240 },
  { sku: 'NSF-0042', normalizedSku: 'NSF42', name: 'Single-Origin Matcha Tin 100g', orderQtyUnits: 120 },
  { sku: 'NSF-108', normalizedSku: 'NSF108', name: 'Extra Virgin Koroneiki Olive Oil 750ml', orderQtyUnits: 144 },
  { sku: 'NSF-0029', normalizedSku: 'NSF29', name: 'Artisan Roasted Almond Butter 16oz', orderQtyUnits: 180 },
  { sku: 'NSF-709', normalizedSku: 'NSF709', name: 'Cardamom Chai Spice Concentrate 1L', orderQtyUnits: 96 },
];

export const SAMPLE_RFQ_QUOTES: RfqVendorQuote[] = [
  {
    id: 'rfq_northstar',
    vendorName: 'NorthStar Wholesale (US)',
    currency: 'USD',
    shippingPct: 2.0,
    vatOrDutyPct: 0,
    paymentTerms: 'Net 30',
    lines: [
      { sku: 'NSF-0014', name: 'Organic Cold-Brew Concentrate 32oz', linePrice: 24.0, packQty: 10, packUnit: 'bottle', moqUnits: 100, leadTimeDays: 4 },
      { sku: 'NSF-0042', name: 'Single-Origin Matcha Tin 100g', linePrice: 68.0, packQty: 10, packUnit: 'tin', moqUnits: 50, leadTimeDays: 4 },
      { sku: 'NSF-108', name: 'Extra Virgin Koroneiki Olive Oil 750ml', linePrice: 135.0, packQty: 12, packUnit: 'bottle', moqUnits: 60, leadTimeDays: 4 },
      { sku: 'NSF-0029', name: 'Artisan Roasted Almond Butter 16oz', linePrice: 48.0, packQty: 20, packUnit: 'jar', moqUnits: 100, leadTimeDays: 4 },
      { sku: 'NSF-709', name: 'Cardamom Chai Spice Concentrate 1L', linePrice: 38.0, packQty: 8, packUnit: 'bottle', moqUnits: 48, leadTimeDays: 4 },
    ],
  },
  {
    id: 'rfq_alpine',
    vendorName: 'Alpine BioTrade GmbH (EU)',
    currency: 'EUR',
    shippingPct: 5.5,
    vatOrDutyPct: 3.5,
    paymentTerms: 'Net 45',
    lines: [
      { sku: 'NSF-0014', name: 'Organic Cold-Brew Concentrate 32oz', linePrice: 21.6, packQty: 12, packUnit: 'bottle', moqUnits: 120, leadTimeDays: 11 },
      { sku: 'NSF-0042', name: 'Single-Origin Matcha Tin 100g', linePrice: 54.0, packQty: 10, packUnit: 'tin', moqUnits: 100, leadTimeDays: 11 },
      { sku: 'NSF-108', name: 'Extra Virgin Koroneiki Olive Oil 750ml', linePrice: 92.0, packQty: 12, packUnit: 'bottle', moqUnits: 120, leadTimeDays: 11 },
      { sku: 'NSF-0029', name: 'Artisan Roasted Almond Butter 16oz', linePrice: 52.0, packQty: 24, packUnit: 'jar', moqUnits: 120, leadTimeDays: 11 },
      { sku: 'NSF-709', name: 'Cardamom Chai Spice Concentrate 1L', linePrice: 34.0, packQty: 8, packUnit: 'bottle', moqUnits: 64, leadTimeDays: 11 },
    ],
  },
  {
    id: 'rfq_pacific',
    vendorName: 'Pacific Pantry Co-Op (UK/GBP)',
    currency: 'GBP',
    shippingPct: 4.0,
    vatOrDutyPct: 2.0,
    paymentTerms: 'Net 15',
    lines: [
      { sku: 'NSF-0014', name: 'Organic Cold-Brew Concentrate 32oz', linePrice: 17.5, packQty: 12, packUnit: 'bottle', moqUnits: 200, leadTimeDays: 8 },
      { sku: 'NSF-0042', name: 'Single-Origin Matcha Tin 100g', linePrice: 49.0, packQty: 10, packUnit: 'tin', moqUnits: 50, leadTimeDays: 8 },
      { sku: 'NSF-108', name: 'Extra Virgin Koroneiki Olive Oil 750ml', linePrice: 98.0, packQty: 12, packUnit: 'bottle', moqUnits: 72, leadTimeDays: 8 },
      { sku: 'NSF-0029', name: 'Artisan Roasted Almond Butter 16oz', linePrice: 31.2, packQty: 24, packUnit: 'jar', moqUnits: 144, leadTimeDays: 8 },
      { sku: 'NSF-709', name: 'Cardamom Chai Spice Concentrate 1L', linePrice: 24.5, packQty: 8, packUnit: 'bottle', moqUnits: 48, leadTimeDays: 8 },
    ],
  },
];

export const SAMPLE_STORE_PRODUCTS: StoreProductRecord[] = [
  {
    id: 'store_1',
    storeSku: 'SHP-COLDBREW-32',
    title: 'Organic Cold-Brew Concentrate (32oz Retail Bottle)',
    channel: 'Shopify',
    retailPrice: 4.95,
    monthlyUnitsSold: 180,
    currency: 'USD',
    components: [{ supplierSku: 'NSF-0014', unitsPerRetailItem: 1 }],
  },
  {
    id: 'store_2',
    storeSku: 'SHP-ALMOND-16',
    title: 'Artisan Roasted Almond Butter 16oz Jar',
    channel: 'Shopify',
    retailPrice: 4.49,
    monthlyUnitsSold: 120,
    currency: 'USD',
    components: [{ supplierSku: 'NSF-0029', unitsPerRetailItem: 1 }],
  },
  {
    id: 'store_3',
    storeSku: 'SHP-MATCHA-100',
    title: 'Single-Origin Ceremonial Matcha Tin 100g',
    channel: 'WooCommerce',
    retailPrice: 14.5,
    monthlyUnitsSold: 60,
    currency: 'USD',
    components: [{ supplierSku: 'NSF-0042', unitsPerRetailItem: 1 }],
  },
  {
    id: 'store_4',
    storeSku: 'SHP-OLIVE-750',
    title: 'Koroneiki Extra Virgin Olive Oil 750ml',
    channel: 'Shopify',
    retailPrice: 21.0,
    monthlyUnitsSold: 90,
    currency: 'USD',
    components: [{ supplierSku: 'NSF-108', unitsPerRetailItem: 1 }],
  },
  {
    id: 'store_5',
    storeSku: 'BND-CAFE-MORNING',
    title: 'Morning Barista Starter Bundle (2x Cold-Brew + 1x Almond Butter + 1x Chai)',
    channel: 'Menu / Bundle',
    retailPrice: 21.5,
    monthlyUnitsSold: 65,
    currency: 'USD',
    components: [
      { supplierSku: 'NSF-0014', unitsPerRetailItem: 2 },
      { supplierSku: 'NSF-0029', unitsPerRetailItem: 1 },
      { supplierSku: 'NSF-709', unitsPerRetailItem: 1 },
    ],
  },
  {
    id: 'store_6',
    storeSku: 'SHP-OATS-5LB',
    title: 'Gluten-Free Rolled Oats Bulk 5lb Bag',
    channel: 'Shopify',
    retailPrice: 12.99,
    monthlyUnitsSold: 80,
    currency: 'USD',
    components: [{ supplierSku: 'NSF-204', unitsPerRetailItem: 1 }],
  },
];

export const SAMPLE_DISPUTES: DisputeRecord[] = [
  {
    id: 'disp_seed_1',
    ownerId: 'demo',
    vendorId: 'sample_vendor_northstar',
    vendorName: 'NorthStar Specialty Wholesale',
    type: 'shrinkflation',
    referenceLabel: 'Q4 Cold-Brew & Almond Butter Pack Shrink (12→10 & 24→20)',
    currency: 'USD',
    claimedAmount: 1908.0,
    recoveredAmount: 1420.0,
    status: 'resolved',
    approvalStatus: 'approved',
    counterOfferNote: 'Vendor agreed to hold Q3 case packs through March 2027 after seeing 12-month audit chart.',
    emailSubject: 'Price List Review — Q4 Pack Shrinkflation on NSF-0014 & NSF-0029',
    emailBody: 'Disputed hidden +20% unit cost jump caused by pack reductions.',
    updatedAtIso: '2026-10-08',
  },
  {
    id: 'disp_seed_2',
    ownerId: 'demo',
    vendorId: 'sample_vendor_eurotech',
    vendorName: 'EuroTech Components GmbH',
    type: 'price_hike',
    referenceLabel: 'Sep 2026 GaN Charger & Keycap +14% Increase',
    currency: 'EUR',
    claimedAmount: 2640.0,
    recoveredAmount: 0,
    status: 'countered',
    approvalStatus: 'pending',
    counterOfferNote: 'Rep offered 5% volume rebate on 100+ unit orders; awaiting buyer / owner sign-off.',
    emailSubject: 'Counter-Proposal — EuroTech Autumn Catalog Revision',
    emailBody: 'Requested tiered pricing lock anchored to May 2026 rates.',
    updatedAtIso: '2026-10-11',
  },
];
