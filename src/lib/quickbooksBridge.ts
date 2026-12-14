import { auditInvoiceAgainstRateCard, type InvoiceLineInput } from './invoiceGuard';
import type { DisputeRecord } from './sampleSuiteData';
import type { CatalogSnapshotRecord, VendorRecord } from './vendorHistory';

export type SyncedBillSource = 'quickbooks' | 'gmail' | 'inbox_webhook' | 'manual';
export type SyncedBillAuditStatus =
  | 'pending'
  | 'overcharge_flagged'
  | 'clean'
  | 'disputed'
  | 'credit_posted';

export interface SyncedBillRecord {
  id: string;
  ownerId: string;
  orgId?: string;
  source: SyncedBillSource;
  externalBillId: string;
  vendorId: string;
  vendorName: string;
  invoiceNumber: string;
  billDate: string;
  currency: string;
  totalBilled: number;
  overchargeAmount: number;
  shrinkflationCount: number;
  auditStatus: SyncedBillAuditStatus;
  qboVendorCreditId?: string;
  lines: InvoiceLineInput[];
  createdAtIso: string;
  updatedAtIso: string;
}

export interface QboRawBillLine {
  Id?: string;
  Description?: string;
  Amount?: number;
  DetailType?: string;
  ItemBasedExpenseLineDetail?: {
    ItemRef?: { value?: string; name?: string };
    Qty?: number;
    UnitPrice?: number;
  };
  AccountBasedExpenseLineDetail?: {
    AccountRef?: { value?: string; name?: string };
  };
}

export interface QboRawBill {
  Id: string;
  DocNumber?: string;
  TxnDate?: string;
  TotalAmt?: number;
  CurrencyRef?: { value?: string };
  VendorRef?: { value?: string; name?: string };
  Line?: QboRawBillLine[];
}

export interface QboVendorCreditPayload {
  VendorRef: { value: string; name?: string };
  TxnDate: string;
  DocNumber: string;
  PrivateNote: string;
  Line: Array<{
    Amount: number;
    DetailType: 'AccountBasedExpenseLineDetail';
    Description: string;
    AccountBasedExpenseLineDetail: {
      AccountRef: { value: string; name?: string };
    };
  }>;
}

export interface RoiEstimateInput {
  monthlySupplierSpendUsd: number;
  monthlyInvoiceCount: number;
  estimatedLeakPct?: number;
}

export interface RoiEstimateResult {
  monthlySupplierSpendUsd: number;
  annualSupplierSpendUsd: number;
  estimatedAnnualLeakUsd: number;
  estimatedMonthlyLeakUsd: number;
  recommendedTierId: 'pro' | 'growth' | 'team';
  recommendedTierName: 'Growth' | 'Scale' | 'Enterprise';
  recommendedMonthlyPriceUsd: number;
  netAnnualSavingsUsd: number;
  roiMultiple: number;
  paybackDays: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function extractSkuAndPack(description: string, fallbackRef?: string): {
  sku: string;
  packQty: number;
  packUnit: string;
  isSurcharge: boolean;
} {
  const desc = (description || '').trim();
  const isSurcharge = /fuel|surcharge|liftgate|freight|delivery fee|pallet fee|handling/i.test(desc);

  // Match explicit SKU tokens like "NSF-0014", "SYS-8821", "SKU: ABC-123"
  const explicitSku =
    desc.match(/\b([A-Z]{2,5}[-_][A-Z0-9]{2,8})\b/)?.[1] ||
    (fallbackRef ? fallbackRef.trim().toUpperCase().slice(0, 32) : '');

  // Match pack notation like "12x32oz", "10pk", "6/cs", "Pack of 10"
  const packMatch =
    desc.match(/\b(\d{1,3})\s*(?:pk|pack|cs|case|ct|x\s*\d)/i) ||
    desc.match(/pack\s+of\s+(\d{1,3})/i);
  const packQty = packMatch ? Math.max(1, Number.parseInt(packMatch[1], 10) || 1) : 1;

  const unitMatch = desc.match(/\b(bottle|tin|jar|bag|box|case|lb|kg|oz|ml|unit|fee)\b/i);
  const packUnit = isSurcharge
    ? 'fee'
    : unitMatch
      ? unitMatch[1].toLowerCase()
      : 'unit';

  return {
    sku: explicitSku || (isSurcharge ? 'FEE-SURCHARGE' : 'QBO-ITEM'),
    packQty,
    packUnit,
    isSurcharge,
  };
}

export function normalizeQboBillToLines(bill: QboRawBill): InvoiceLineInput[] {
  const rawLines = Array.isArray(bill.Line) ? bill.Line : [];
  const out: InvoiceLineInput[] = [];

  rawLines.forEach((line, idx) => {
    const amount = Number(line.Amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) return;

    const itemDetail = line.ItemBasedExpenseLineDetail;
    const desc =
      (line.Description || itemDetail?.ItemRef?.name || line.AccountBasedExpenseLineDetail?.AccountRef?.name || `Bill Line ${idx + 1}`).trim();
    const qty = Math.max(1, Number(itemDetail?.Qty ?? 1) || 1);
    const unitOrLinePrice =
      itemDetail?.UnitPrice && Number.isFinite(itemDetail.UnitPrice) && itemDetail.UnitPrice > 0
        ? Number(itemDetail.UnitPrice)
        : round2(amount / qty);

    const parsed = extractSkuAndPack(desc, itemDetail?.ItemRef?.name);

    out.push({
      id: `qbo_${bill.Id}_${line.Id ?? idx + 1}`,
      sku: parsed.sku,
      description: desc.slice(0, 160),
      qtyBilled: qty,
      billedLinePrice: round2(unitOrLinePrice),
      packQty: parsed.packQty,
      packUnit: parsed.packUnit,
      isSurcharge: parsed.isSurcharge,
    });
  });

  return out;
}

export function matchVendorForBillName(
  vendorName: string,
  vendors: VendorRecord[]
): VendorRecord | null {
  const target = vendorName.trim().toLowerCase();
  if (!target) return null;

  const exact = vendors.find((v) => v.name.trim().toLowerCase() === target);
  if (exact) return exact;

  const targetTokens = target.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
  if (targetTokens.length === 0) return null;

  let best: { vendor: VendorRecord; score: number } | null = null;
  for (const v of vendors) {
    const hay = v.name.toLowerCase();
    const hits = targetTokens.filter((tok) => hay.includes(tok)).length;
    if (hits > 0 && (!best || hits > best.score)) {
      best = { vendor: v, score: hits };
    }
  }
  return best?.vendor ?? null;
}

export function normalizeQboBillsToSyncedQueue(params: {
  ownerId: string;
  rawBills: QboRawBill[];
  vendors: VendorRecord[];
  snapshotsByVendor: Record<string, CatalogSnapshotRecord[]>;
  toleranceAmount?: number;
  tolerancePct?: number;
  fxRatesToUsd?: Record<string, number>;
}): SyncedBillRecord[] {
  const nowIso = new Date().toISOString().slice(0, 10);

  return params.rawBills.map((bill) => {
    const vendorName = (bill.VendorRef?.name || 'QuickBooks Vendor').trim();
    const matchedVendor = matchVendorForBillName(vendorName, params.vendors);
    const snaps = matchedVendor ? params.snapshotsByVendor[matchedVendor.id] ?? [] : [];
    const latestRateCard = snaps.length > 0 ? snaps[snaps.length - 1] : null;
    const lines = normalizeQboBillToLines(bill);
    const currency = (bill.CurrencyRef?.value || matchedVendor?.currency || 'USD')
      .toUpperCase()
      .slice(0, 3);

    const computedTotal = round2(
      lines.reduce((acc, l) => acc + l.qtyBilled * l.billedLinePrice, 0)
    );
    const totalBilled =
      typeof bill.TotalAmt === 'number' && bill.TotalAmt > 0 ? round2(bill.TotalAmt) : computedTotal;

    let overchargeAmount = 0;
    let shrinkflationCount = 0;
    let auditStatus: SyncedBillAuditStatus = 'pending';

    if (latestRateCard && lines.length > 0) {
      const audit = auditInvoiceAgainstRateCard({
        invoiceNumber: bill.DocNumber || `QBO-${bill.Id}`,
        invoiceDate: bill.TxnDate || nowIso,
        vendorName,
        rateCard: latestRateCard,
        lines,
        toleranceAmount: params.toleranceAmount ?? 0.05,
        tolerancePct: params.tolerancePct ?? 0,
        currency,
        fxRatesToUsd: params.fxRatesToUsd,
      });
      overchargeAmount = round2(Math.max(0, audit.totalOvercharge));
      shrinkflationCount = audit.lines.filter((l) => l.status === 'pack_mismatch').length;
      auditStatus =
        overchargeAmount > 0.01 || shrinkflationCount > 0 || audit.totalSurcharges > 0.01
          ? 'overcharge_flagged'
          : 'clean';
    } else if (lines.some((l) => l.isSurcharge)) {
      overchargeAmount = round2(
        lines
          .filter((l) => l.isSurcharge)
          .reduce((acc, l) => acc + l.qtyBilled * l.billedLinePrice, 0)
      );
      auditStatus = overchargeAmount > 0 ? 'overcharge_flagged' : 'pending';
    }

    return {
      id: `qbo_bill_${bill.Id.replace(/[^a-zA-Z0-9_-]/g, '')}`,
      ownerId: params.ownerId,
      source: 'quickbooks',
      externalBillId: String(bill.Id),
      vendorId: matchedVendor?.id ?? (bill.VendorRef?.value ? `qbo_vendor_${bill.VendorRef.value}` : 'unmatched'),
      vendorName,
      invoiceNumber: (bill.DocNumber || `QBO-${bill.Id}`).slice(0, 80),
      billDate: (bill.TxnDate || nowIso).slice(0, 10),
      currency,
      totalBilled,
      overchargeAmount,
      shrinkflationCount,
      auditStatus,
      lines,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
  });
}

export function buildQboVendorCreditPayload(params: {
  dispute: Pick<
    DisputeRecord,
    'id' | 'vendorName' | 'referenceLabel' | 'claimedAmount' | 'recoveredAmount' | 'type'
  >;
  qboVendorRefId: string;
  expenseAccountRefId?: string;
  txnDateIso?: string;
}): QboVendorCreditPayload {
  const creditAmount = round2(
    params.dispute.recoveredAmount > 0
      ? params.dispute.recoveredAmount
      : params.dispute.claimedAmount
  );
  if (!Number.isFinite(creditAmount) || creditAmount <= 0) {
    throw new Error('Vendor credit amount must be greater than zero.');
  }
  const vendorRef = params.qboVendorRefId.trim();
  if (!vendorRef) {
    throw new Error('QuickBooks VendorRef ID is required to post a VendorCredit.');
  }

  const txnDate = (params.txnDateIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const safeDocSuffix = params.dispute.id.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase() || 'CLAIM';

  return {
    VendorRef: {
      value: vendorRef,
      name: params.dispute.vendorName.slice(0, 100),
    },
    TxnDate: txnDate,
    DocNumber: `RB-CR-${safeDocSuffix}`.slice(0, 21),
    PrivateNote: `RateBook AP Audit Credit (${params.dispute.type}): ${params.dispute.referenceLabel}`.slice(
      0,
      4000
    ),
    Line: [
      {
        Amount: creditAmount,
        DetailType: 'AccountBasedExpenseLineDetail',
        Description: `Overcharge / shrinkflation recovery — ${params.dispute.referenceLabel}`.slice(
          0,
          400
        ),
        AccountBasedExpenseLineDetail: {
          AccountRef: {
            value: (params.expenseAccountRefId || '7').trim(),
            name: 'Cost of Goods Sold',
          },
        },
      },
    ],
  };
}

export function buildGuidedQbo90DayAuditSample(params: {
  ownerId: string;
  vendors: VendorRecord[];
  snapshotsByVendor: Record<string, CatalogSnapshotRecord[]>;
}): SyncedBillRecord[] {
  const northstar =
    params.vendors.find((v) => /northstar/i.test(v.name)) ?? params.vendors[0] ?? null;
  const eurotech =
    params.vendors.find((v) => /eurotech/i.test(v.name)) ?? params.vendors[1] ?? northstar;

  const rawBills: QboRawBill[] = [
    {
      Id: '90142',
      DocNumber: 'QBO-NS-8841',
      TxnDate: '2026-10-14',
      CurrencyRef: { value: 'USD' },
      VendorRef: { value: '42', name: northstar?.name || 'NorthStar Specialty Wholesale' },
      Line: [
        {
          Id: '1',
          Description: 'NSF-0014 Organic Cold-Brew Coffee Concentrate 32oz (10pk bottle)',
          Amount: 477.0,
          ItemBasedExpenseLineDetail: { Qty: 18, UnitPrice: 26.5, ItemRef: { name: 'NSF-0014' } },
        },
        {
          Id: '2',
          Description: 'NSF-0042 Single-Origin Matcha Tin 100g (8pk tin)',
          Amount: 544.0,
          ItemBasedExpenseLineDetail: { Qty: 8, UnitPrice: 68.0, ItemRef: { name: 'NSF-0042' } },
        },
        {
          Id: '3',
          Description: 'NSF-108 Extra Virgin Koroneiki Olive Oil 750ml (12pk bottle)',
          Amount: 1350.0,
          ItemBasedExpenseLineDetail: { Qty: 10, UnitPrice: 135.0, ItemRef: { name: 'NSF-108' } },
        },
        {
          Id: '4',
          Description: 'Q4 Diesel Fuel & Liftgate Surcharge',
          Amount: 68.5,
          AccountBasedExpenseLineDetail: { AccountRef: { name: 'Freight & Surcharges' } },
        },
      ],
    },
    {
      Id: '90118',
      DocNumber: 'QBO-NS-8719',
      TxnDate: '2026-09-26',
      CurrencyRef: { value: 'USD' },
      VendorRef: { value: '42', name: northstar?.name || 'NorthStar Specialty Wholesale' },
      Line: [
        {
          Id: '1',
          Description: 'NSF-0029 Artisan Roasted Almond Butter 16oz (20pk jar)',
          Amount: 576.0,
          ItemBasedExpenseLineDetail: { Qty: 12, UnitPrice: 48.0, ItemRef: { name: 'NSF-0029' } },
        },
        {
          Id: '2',
          Description: 'NSF-115 Raw Wildflower Honey Squeeze 12oz (12pk bottle)',
          Amount: 504.0,
          ItemBasedExpenseLineDetail: { Qty: 12, UnitPrice: 42.0, ItemRef: { name: 'NSF-115' } },
        },
      ],
    },
    {
      Id: '90089',
      DocNumber: 'QBO-ET-4410',
      TxnDate: '2026-09-09',
      CurrencyRef: { value: eurotech?.currency || 'EUR' },
      VendorRef: { value: '58', name: eurotech?.name || 'EuroTech Components GmbH' },
      Line: [
        {
          Id: '1',
          Description: 'EU-4410 USB-C 100W GaN Charger Module (10pk unit)',
          Amount: 1960.0,
          ItemBasedExpenseLineDetail: { Qty: 10, UnitPrice: 196.0, ItemRef: { name: 'EU-4410' } },
        },
        {
          Id: '2',
          Description: 'Express Pallet Fuel Surcharge',
          Amount: 95.0,
          AccountBasedExpenseLineDetail: { AccountRef: { name: 'Freight' } },
        },
      ],
    },
  ];

  return normalizeQboBillsToSyncedQueue({
    ownerId: params.ownerId,
    rawBills,
    vendors: params.vendors,
    snapshotsByVendor: params.snapshotsByVendor,
  });
}

export function estimateRoiCalculator(input: RoiEstimateInput): RoiEstimateResult {
  const monthlySpend = Math.max(5_000, Math.min(20_000_000, Number(input.monthlySupplierSpendUsd) || 50_000));
  const monthlyInvoices = Math.max(5, Math.min(10_000, Math.round(Number(input.monthlyInvoiceCount) || 60)));
  // Conservative 1.8% silent overcharge + shrinkflation recovery benchmark (clamped 0.5% - 6%)
  const leakPct = Math.max(0.5, Math.min(6, Number(input.estimatedLeakPct ?? 1.8) || 1.8));

  const annualSpend = round2(monthlySpend * 12);
  const estimatedAnnualLeakUsd = round2(annualSpend * (leakPct / 100));
  const estimatedMonthlyLeakUsd = round2(estimatedAnnualLeakUsd / 12);

  let recommendedTierId: 'pro' | 'growth' | 'team' = 'pro';
  let recommendedTierName: 'Growth' | 'Scale' | 'Enterprise' = 'Growth';
  let recommendedMonthlyPriceUsd = 249;

  if (monthlyInvoices > 400 || monthlySpend >= 500_000) {
    recommendedTierId = 'team';
    recommendedTierName = 'Enterprise';
    recommendedMonthlyPriceUsd = 799;
  } else if (monthlyInvoices > 150 || monthlySpend >= 150_000) {
    recommendedTierId = 'growth';
    recommendedTierName = 'Scale';
    recommendedMonthlyPriceUsd = 499;
  }

  const annualFee = recommendedMonthlyPriceUsd * 12;
  const netAnnualSavingsUsd = round2(estimatedAnnualLeakUsd - annualFee);
  const roiMultiple = annualFee > 0 ? Math.round((estimatedAnnualLeakUsd / annualFee) * 10) / 10 : 0;
  const paybackDays =
    estimatedAnnualLeakUsd > 0
      ? Math.max(1, Math.min(365, Math.round((annualFee / estimatedAnnualLeakUsd) * 365)))
      : 365;

  return {
    monthlySupplierSpendUsd: monthlySpend,
    annualSupplierSpendUsd: annualSpend,
    estimatedAnnualLeakUsd,
    estimatedMonthlyLeakUsd,
    recommendedTierId,
    recommendedTierName,
    recommendedMonthlyPriceUsd,
    netAnnualSavingsUsd,
    roiMultiple,
    paybackDays,
  };
}
