import {
  extractPackInfo,
  formatCurrencyValue,
  normalizeSku,
  parseLocalizedPrice,
} from './diffEngine';
import type { CatalogSnapshotRecord, SnapshotSkuItem } from './vendorHistory';

export interface InvoiceLineInput {
  id: string;
  sku: string;
  description: string;
  qtyBilled: number;
  billedLinePrice: number; // Price per case/line unit billed on invoice
  packQty: number;
  packUnit: string;
  isSurcharge?: boolean;
}

export type InvoiceLineStatus =
  | 'overcharge'
  | 'pack_mismatch'
  | 'unapproved_surcharge'
  | 'unlisted_sku'
  | 'undercharge'
  | 'matched';

export interface AuditedInvoiceLine {
  id: string;
  sku: string;
  normalizedSku: string;
  description: string;
  status: InvoiceLineStatus;
  qtyBilled: number;
  billedLinePrice: number;
  billedPackQty: number;
  billedUnitCost: number;
  agreedLinePrice: number | null;
  agreedPackQty: number | null;
  agreedUnitCost: number | null;
  billedExtendedTotal: number;
  agreedExtendedTotal: number | null;
  varianceTotal: number; // Positive = vendor overcharged buyer
  variancePct: number | null;
  currency: string;
  note: string;
}

export interface InvoiceAuditHistoryRecord {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  vendorId: string;
  vendorName: string;
  rateCardId: string;
  rateCardLabel: string;
  currency: string;
  totalBilled: number;
  totalAgreed: number;
  totalOvercharge: number;
  overchargeLineCount: number;
  surchargeLineCount: number;
  status: 'verified' | 'disputed' | 'credited' | 'on_hold';
  note: string;
  auditedAtIso: string;
  lines: InvoiceLineInput[];
}

export interface InvoiceAuditResult {
  invoiceNumber: string;
  invoiceDate: string;
  vendorName: string;
  rateCardLabel: string;
  rateCardDate: string;
  rateCardCurrency?: string;
  currency: string;
  fxRateUsed?: number;
  toleranceAmount?: number;
  tolerancePct?: number;
  statedSubtotal?: number | null;
  headerReconDelta?: number | null;
  lines: AuditedInvoiceLine[];
  totalBilled: number;
  totalAgreed: number;
  totalOvercharge: number;
  totalSurcharges: number;
  overchargeLineCount: number;
  surchargeLineCount: number;
  unlistedLineCount: number;
  cleanMatchCount: number;
}

export interface InboundAlertRules {
  minHikePct: number;
  minOverchargeDollars: number;
  alertOnShrinkflation: boolean;
  alertOnSurcharges: boolean;
}

export interface InboundAlertDigest {
  shouldTrigger: boolean;
  severity: 'critical' | 'warning' | 'info';
  headline: string;
  reasons: string[];
  slackBlocksPreview: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

const SURCHARGE_REGEX =
  /\b(fuel|freight|shipping|delivery|pallet|handling|tariff|admin|surcharge|fee|hazmat|liftgate|rush)\b/i;

const FEE_SKU_PREFIX_REGEX = /^(?:FEE|SUR|FRT|SHP|PAL|HAND|SURCHARGE)/i;
const PRODUCT_UNIT_NOUN_REGEX =
  /\b(bag|bags|box|boxes|pk|pack|packs|bottle|bottles|tin|tins|jar|jars|oz|lb|lbs|kg|kgs|g|gr|ml|l|case|cases|ct|can|cans|roll|rolls)\b/i;
const PACKAGED_COUNT_REGEX = /\b\d+\s*(?:pk|pack|ct|oz|lb|lbs|kg|g|ml|l)\b|\b\d+\s*[x×]\s*\d+/i;

function isFeeOrSurchargeLine(sku: string, description: string): boolean {
  if (!SURCHARGE_REGEX.test(description)) return false;
  const trimmedSku = sku.trim();
  if (!trimmedSku || FEE_SKU_PREFIX_REGEX.test(trimmedSku)) return true;
  if (PRODUCT_UNIT_NOUN_REGEX.test(description) || PACKAGED_COUNT_REGEX.test(description)) {
    return false;
  }
  return true;
}

export interface InvoiceColumnMapping {
  skuCol: number | null;
  descCol: number | null;
  qtyCol: number | null;
  priceCol: number | null;
  packCol: number | null;
  matchedHeaders: boolean;
}

export function inferInvoiceColumnMapping(headers: string[]): InvoiceColumnMapping {
  const norm = headers.map((h) => String(h ?? '').trim().toLowerCase());
  const findCol = (patterns: RegExp[]): number | null => {
    const idx = norm.findIndex((h) => patterns.some((p) => p.test(h)));
    return idx >= 0 ? idx : null;
  };

  const skuCol = findCol([/sku|item|code|article|part/]);
  const descCol = findCol([/desc|name|product|title|line/]);
  const qtyCol = findCol([/qty|quantity|ordered|billed|cases|units/]);
  const priceCol = findCol([/unit\s*price|case\s*price|rate|price|cost|amount/]);
  const packCol = findCol([/pack|case\s*qty|box\s*qty|uom/]);

  return {
    skuCol,
    descCol,
    qtyCol,
    priceCol,
    packCol,
    matchedHeaders: skuCol !== null && priceCol !== null,
  };
}

export function parseInvoiceRows(
  rows: string[][],
  defaultCurrency = 'USD',
  overrides?: Partial<InvoiceColumnMapping>
): { lines: InvoiceLineInput[]; currency: string } {
  if (rows.length < 2) return { lines: [], currency: defaultCurrency };

  const inferred = inferInvoiceColumnMapping(rows[0]);
  const skuCol = overrides?.skuCol !== undefined ? overrides.skuCol ?? 0 : inferred.skuCol ?? 0;
  const descCol = overrides?.descCol !== undefined ? overrides.descCol ?? 1 : inferred.descCol ?? 1;
  const qtyCol = overrides?.qtyCol !== undefined ? overrides.qtyCol ?? 2 : inferred.qtyCol ?? 2;
  const priceCol =
    overrides?.priceCol !== undefined ? overrides.priceCol ?? 3 : inferred.priceCol ?? 3;
  const packCol =
    overrides?.packCol !== undefined
      ? overrides.packCol ?? -1
      : inferred.packCol !== null
        ? inferred.packCol
        : -1;

  let detectedCurrency = defaultCurrency;
  const lines: InvoiceLineInput[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => !String(c ?? '').trim())) continue;

    const sku = String(row[skuCol] ?? '').trim();
    const description = String(row[descCol] ?? '').trim() || sku || `Line ${r}`;
    const rawQty = String(row[qtyCol] ?? '1').trim();
    const rawPrice = String(row[priceCol] ?? '').trim();
    const parsedPrice = parseLocalizedPrice(rawPrice);
    if (parsedPrice.value === null) continue;
    if (parsedPrice.currency) detectedCurrency = parsedPrice.currency;

    const parsedQty = parseLocalizedPrice(rawQty);
    const qty =
      parsedQty.value !== null && parsedQty.value > 0
        ? Math.max(0.01, parsedQty.value)
        : 1;
    const packRaw = packCol >= 0 ? String(row[packCol] ?? '').trim() : '';
    const packInfo = extractPackInfo(packRaw, description, '');
    const isSurcharge = isFeeOrSurchargeLine(sku, description);

    lines.push({
      id: `inv_line_${r}`,
      sku: sku || (isSurcharge ? 'SURCHARGE' : `LINE-${r}`),
      description,
      qtyBilled: qty,
      billedLinePrice: parsedPrice.value,
      packQty: packInfo.qty,
      packUnit: packInfo.unit || 'unit',
      isSurcharge,
    });
  }

  return { lines, currency: detectedCurrency };
}

export function auditInvoiceAgainstRateCard(input: {
  invoiceNumber: string;
  invoiceDate: string;
  vendorName: string;
  rateCard: CatalogSnapshotRecord;
  lines: InvoiceLineInput[];
  currency?: string;
  toleranceAmount?: number;
  tolerancePct?: number;
  fxRatesToUsd?: Record<string, number>;
  statedSubtotal?: number | null;
}): InvoiceAuditResult {
  const currency = (input.currency || input.rateCard.currency || 'USD').toUpperCase();
  const rateCardCurrency = (input.rateCard.currency || currency).toUpperCase();
  const safeToleranceAmt =
    typeof input.toleranceAmount === 'number' && Number.isFinite(input.toleranceAmount) && input.toleranceAmount >= 0
      ? input.toleranceAmount
      : 0.05;
  const safeTolerancePct =
    typeof input.tolerancePct === 'number' && Number.isFinite(input.tolerancePct) && input.tolerancePct >= 0
      ? input.tolerancePct
      : 0;

  let fxRateUsed: number | undefined;
  let fxMultiplier = 1;
  if (currency !== rateCardCurrency && input.fxRatesToUsd) {
    const cardToUsd = input.fxRatesToUsd[rateCardCurrency];
    const invToUsd = input.fxRatesToUsd[currency];
    if (
      typeof cardToUsd === 'number' &&
      cardToUsd > 0 &&
      typeof invToUsd === 'number' &&
      invToUsd > 0
    ) {
      fxMultiplier = cardToUsd / invToUsd;
      fxRateUsed = Number(fxMultiplier.toFixed(6));
    }
  }

  const rateCardByNorm = new Map<string, SnapshotSkuItem>();
  for (const item of input.rateCard.items) {
    const key = item.normalizedSku || normalizeSku(item.rawSku);
    if (key && !rateCardByNorm.has(key)) {
      rateCardByNorm.set(key, item);
    }
  }

  const auditedLines: AuditedInvoiceLine[] = [];
  let totalBilled = 0;
  let totalAgreed = 0;
  let totalOvercharge = 0;
  let totalSurcharges = 0;
  let overchargeLineCount = 0;
  let surchargeLineCount = 0;
  let unlistedLineCount = 0;
  let cleanMatchCount = 0;

  for (const line of input.lines) {
    const normSku = normalizeSku(line.sku);
    const billedPack = Math.max(1, line.packQty || 1);
    const qty = Math.max(0, line.qtyBilled || 0);
    const billedUnitCost = round4(line.billedLinePrice / billedPack);
    const billedExtended = round2(line.billedLinePrice * qty);
    totalBilled = round2(totalBilled + billedExtended);

    const matchedRate = normSku ? rateCardByNorm.get(normSku) : undefined;
    const looksLikeSurcharge =
      Boolean(line.isSurcharge) ||
      (!matchedRate && isFeeOrSurchargeLine(line.sku, line.description));

    if (looksLikeSurcharge) {
      surchargeLineCount++;
      totalSurcharges = round2(totalSurcharges + billedExtended);
      totalOvercharge = round2(totalOvercharge + billedExtended);
      auditedLines.push({
        id: line.id,
        sku: line.sku,
        normalizedSku: normSku || 'SURCHARGE',
        description: line.description,
        status: 'unapproved_surcharge',
        qtyBilled: qty,
        billedLinePrice: line.billedLinePrice,
        billedPackQty: billedPack,
        billedUnitCost,
        agreedLinePrice: 0,
        agreedPackQty: null,
        agreedUnitCost: 0,
        billedExtendedTotal: billedExtended,
        agreedExtendedTotal: 0,
        varianceTotal: billedExtended,
        variancePct: 100,
        currency,
        note: 'Unapproved fee or surcharge not listed on approved rate card.',
      });
      continue;
    }

    if (!matchedRate) {
      unlistedLineCount++;
      totalAgreed = round2(totalAgreed + billedExtended);
      auditedLines.push({
        id: line.id,
        sku: line.sku,
        normalizedSku: normSku || line.sku,
        description: line.description,
        status: 'unlisted_sku',
        qtyBilled: qty,
        billedLinePrice: line.billedLinePrice,
        billedPackQty: billedPack,
        billedUnitCost,
        agreedLinePrice: null,
        agreedPackQty: null,
        agreedUnitCost: null,
        billedExtendedTotal: billedExtended,
        agreedExtendedTotal: null,
        varianceTotal: 0,
        variancePct: null,
        currency,
        note: 'SKU not found in approved rate card — verify manual authorization.',
      });
      continue;
    }

    // Effective agreed total for the exact quantity of individual units delivered (FX-aligned when needed)
    const totalUnitsBilled = qty * billedPack;
    const agreedUnitCostEff = round4(matchedRate.unitCost * fxMultiplier);
    const agreedLinePriceEff = round2(matchedRate.price * fxMultiplier);
    const agreedExtendedForUnits = round2(agreedUnitCostEff * totalUnitsBilled);
    const varianceTotal = round2(billedExtended - agreedExtendedForUnits);
    const variancePct =
      agreedUnitCostEff > 0
        ? round2(((billedUnitCost - agreedUnitCostEff) / agreedUnitCostEff) * 100)
        : 0;
    const effectiveTolerance = Math.max(
      safeToleranceAmt,
      round2(Math.abs(agreedExtendedForUnits) * (safeTolerancePct / 100))
    );

    totalAgreed = round2(totalAgreed + agreedExtendedForUnits);

    let status: InvoiceLineStatus = 'matched';
    let note =
      fxRateUsed !== undefined
        ? `Matches approved rate card (converted from ${rateCardCurrency} @ ${fxRateUsed}).`
        : 'Matches approved rate card.';

    if (varianceTotal > effectiveTolerance) {
      overchargeLineCount++;
      totalOvercharge = round2(totalOvercharge + varianceTotal);
      if (billedPack < matchedRate.packQty) {
        status = 'pack_mismatch';
        note = `Billed pack of ${billedPack} instead of agreed ${matchedRate.packQty} (${formatCurrencyValue(billedUnitCost, currency)} vs ${formatCurrencyValue(agreedUnitCostEff, currency)}/${matchedRate.packUnit}).`;
      } else {
        status = 'overcharge';
        note = `Billed ${formatCurrencyValue(line.billedLinePrice, currency)} vs agreed ${formatCurrencyValue(agreedLinePriceEff, currency)} (+${variancePct.toFixed(1)}%).`;
      }
    } else if (varianceTotal < -effectiveTolerance) {
      status = 'undercharge';
      note = `Billed below agreed rate card (${variancePct.toFixed(1)}%).`;
    } else {
      cleanMatchCount++;
      if (Math.abs(varianceTotal) > 0.005) {
        note = `Matches approved rate card (within ±${formatCurrencyValue(effectiveTolerance, currency)} tolerance).`;
      }
    }

    auditedLines.push({
      id: line.id,
      sku: line.sku,
      normalizedSku: normSku,
      description: line.description || matchedRate.name,
      status,
      qtyBilled: qty,
      billedLinePrice: line.billedLinePrice,
      billedPackQty: billedPack,
      billedUnitCost,
      agreedLinePrice: agreedLinePriceEff,
      agreedPackQty: matchedRate.packQty,
      agreedUnitCost: agreedUnitCostEff,
      billedExtendedTotal: billedExtended,
      agreedExtendedTotal: agreedExtendedForUnits,
      varianceTotal,
      variancePct,
      currency,
      note,
    });
  }

  const headerReconDelta =
    typeof input.statedSubtotal === 'number' && Number.isFinite(input.statedSubtotal)
      ? round2(totalBilled - input.statedSubtotal)
      : null;

  return {
    invoiceNumber: input.invoiceNumber,
    invoiceDate: input.invoiceDate,
    vendorName: input.vendorName,
    rateCardLabel: input.rateCard.label,
    rateCardDate: input.rateCard.effectiveDate,
    rateCardCurrency,
    currency,
    fxRateUsed,
    toleranceAmount: safeToleranceAmt,
    tolerancePct: safeTolerancePct,
    statedSubtotal: input.statedSubtotal ?? null,
    headerReconDelta,
    lines: auditedLines,
    totalBilled,
    totalAgreed,
    totalOvercharge,
    totalSurcharges,
    overchargeLineCount,
    surchargeLineCount,
    unlistedLineCount,
    cleanMatchCount,
  };
}

export function generateCreditMemoEmail(audit: InvoiceAuditResult): {
  subject: string;
  body: string;
} {
  const flagged = audit.lines.filter(
    (l) =>
      l.status === 'overcharge' ||
      l.status === 'pack_mismatch' ||
      l.status === 'unapproved_surcharge'
  );

  const subject = `Credit Memo Request — Invoice #${audit.invoiceNumber} (${formatCurrencyValue(audit.totalOvercharge, audit.currency)} Discrepancy)`;

  const bulletLines = flagged.map((l) => {
    if (l.status === 'unapproved_surcharge') {
      return `- [${l.sku}] ${l.description}: Billed ${formatCurrencyValue(l.billedExtendedTotal, audit.currency)} — unapproved surcharge not on our rate agreement. Credit requested: ${formatCurrencyValue(l.varianceTotal, audit.currency)}.`;
    }
    return `- [${l.sku}] ${l.description} (Qty ${l.qtyBilled}): Billed ${formatCurrencyValue(l.billedLinePrice, audit.currency)} (pack ${l.billedPackQty}) vs. agreed ${formatCurrencyValue(l.agreedLinePrice ?? 0, audit.currency)} (pack ${l.agreedPackQty ?? 1}). Credit requested: ${formatCurrencyValue(l.varianceTotal, audit.currency)}.`;
  });

  const body = `Hi ${audit.vendorName} Billing & Accounts Receivable Team,

We completed our rate-card verification on Invoice #${audit.invoiceNumber} (dated ${audit.invoiceDate}) against our approved ${audit.rateCardLabel} (effective ${audit.rateCardDate}) and identified ${flagged.length} billing discrepanc${flagged.length === 1 ? 'y' : 'ies'} totaling ${formatCurrencyValue(audit.totalOvercharge, audit.currency)}:

${bulletLines.join('\n')}

Summary:
- Invoice Total Billed: ${formatCurrencyValue(audit.totalBilled, audit.currency)}
- Approved Rate Card Total: ${formatCurrencyValue(audit.totalAgreed, audit.currency)}
- Credit Memo Requested: ${formatCurrencyValue(audit.totalOvercharge, audit.currency)}

Please issue a revised invoice or credit memo for ${formatCurrencyValue(audit.totalOvercharge, audit.currency)} so we can release payment promptly.

Best regards,
Accounts Payable & Purchasing`;

  return { subject, body };
}

export function evaluateInboundAlertRules(
  payload: {
    vendorName: string;
    documentType: 'price_list' | 'invoice';
    currency: string;
    maxHikePct?: number;
    hikeCount?: number;
    shrinkflationCount?: number;
    overchargeDollars?: number;
    surchargeCount?: number;
    annualizedImpact?: number;
  },
  rules: InboundAlertRules
): InboundAlertDigest {
  const reasons: string[] = [];

  if (payload.documentType === 'invoice') {
    if ((payload.overchargeDollars ?? 0) >= rules.minOverchargeDollars) {
      reasons.push(
        `Invoice overcharge of ${formatCurrencyValue(payload.overchargeDollars ?? 0, payload.currency)} exceeds your ${formatCurrencyValue(rules.minOverchargeDollars, payload.currency)} alert threshold.`
      );
    }
    if (rules.alertOnSurcharges && (payload.surchargeCount ?? 0) > 0) {
      reasons.push(
        `${payload.surchargeCount} unapproved surcharge/fee line(s) detected on invoice.`
      );
    }
  } else {
    if ((payload.maxHikePct ?? 0) >= rules.minHikePct) {
      reasons.push(
        `${payload.hikeCount ?? 1} SKU hike(s) detected (peak +${(payload.maxHikePct ?? 0).toFixed(1)}% ≥ ${rules.minHikePct}% rule).`
      );
    }
    if (rules.alertOnShrinkflation && (payload.shrinkflationCount ?? 0) > 0) {
      reasons.push(
        `${payload.shrinkflationCount} hidden pack-size shrinkflation item(s) flagged.`
      );
    }
  }

  const shouldTrigger = reasons.length > 0;
  const severity: InboundAlertDigest['severity'] =
    (payload.overchargeDollars ?? 0) >= rules.minOverchargeDollars ||
    (payload.shrinkflationCount ?? 0) > 0
      ? 'critical'
      : shouldTrigger
        ? 'warning'
        : 'info';

  const headline =
    payload.documentType === 'invoice'
      ? `RateBook Overcharge Alert: ${payload.vendorName} billed ${formatCurrencyValue(payload.overchargeDollars ?? 0, payload.currency)} above agreed rate card`
      : `RateBook Price Hike Digest: ${payload.vendorName} updated catalog (${payload.hikeCount ?? 0} hikes, ${payload.shrinkflationCount ?? 0} shrinkflation)`;

  const slackBlocksPreview = [
    `[${severity.toUpperCase()}] ${headline}`,
    ...reasons.map((r) => `• ${r}`),
    payload.annualizedImpact
      ? `• Est. Annualized Impact: +${formatCurrencyValue(payload.annualizedImpact, payload.currency)}/yr`
      : null,
    `→ Review & send pushback inside RateBook.`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    shouldTrigger,
    severity,
    headline,
    reasons,
    slackBlocksPreview,
  };
}
