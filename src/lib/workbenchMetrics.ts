import { formatCurrencyValue } from './diffEngine';
import { computeDisputeKpisInBaseCurrency } from './pipelineAdapters';
import { DEFAULT_FX_TO_USD } from './rfqLeveling';
import type { DiffResult } from './types';
import type { DisputeRecord } from './sampleSuiteData';
import type { CatalogSnapshotRecord, VendorRecord } from './vendorHistory';

export type WorkbenchView =
  | 'overview'
  | 'compare'
  | 'vendors'
  | 'invoices'
  | 'rfq'
  | 'margins'
  | 'disputes'
  | 'team'
  | 'billing'
  | 'settings'
  | 'guides';

export type QueueSeverity = 'critical' | 'warning' | 'opportunity';

export interface ActionQueueItem {
  id: string;
  severity: QueueSeverity;
  stage: WorkbenchView;
  stageLabel: string;
  title: string;
  detail: string;
  impactLabel: string;
  ctaLabel: string;
  actionType:
    | 'open_invoices'
    | 'open_margins'
    | 'open_disputes'
    | 'open_rfq'
    | 'open_compare'
    | 'load_us_sample';
  targetDisputeId?: string;
}

export interface ExecutiveBreakdownSegment {
  id: 'recovered' | 'open_claims' | 'invoice' | 'rfq';
  label: string;
  amount: number;
}

export interface ExecutiveVerdictSummary {
  baseCurrency: string;
  totalProtectedAndRecoverableBase: number;
  invoiceOverchargeBase: number;
  rfqSavingsBase: number;
  disputesRecoveredBase: number;
  disputesOpenClaimedBase: number;
  annualMarginErosionBase: number;
  breachedSkuCount: number;
  totalStoreSkuCount: number;
  pendingApprovalCount: number;
  openDisputeCount: number;
  activeDiffLeakCount: number;
  breakdownSegments: ExecutiveBreakdownSegment[];
}

export interface WorkbenchMetricsInput {
  baseCurrency: string;
  fxToUsd?: Record<string, number>;
  diffResult: DiffResult | null;
  activeCompareLabel: string;
  invoiceOvercharge: number | null;
  invoiceCurrency: string;
  invoiceNumber: string;
  rfqSavings: number;
  rfqCurrency: string;
  marginBreachCount: number;
  marginTotalProducts: number;
  marginAnnualProfitErosion: number;
  marginCurrency: string;
  marginFloorPct: number;
  disputes: DisputeRecord[];
  vendors: VendorRecord[];
}

export function convertToBaseCurrency(
  amount: number,
  fromCurrency: string,
  baseCurrency: string,
  fxToUsd: Record<string, number> = DEFAULT_FX_TO_USD
): number {
  const from = (fromCurrency || 'USD').toUpperCase();
  const base = (baseCurrency || 'USD').toUpperCase();
  if (from === base) return amount;
  const fromRate = fxToUsd[from] ?? DEFAULT_FX_TO_USD[from] ?? 1;
  const baseRate = fxToUsd[base] ?? DEFAULT_FX_TO_USD[base] ?? 1;
  return (amount * fromRate) / baseRate;
}

export function computeExecutiveVerdict(input: WorkbenchMetricsInput): ExecutiveVerdictSummary {
  const baseCurrency = (input.baseCurrency || 'USD').toUpperCase();
  const fx = input.fxToUsd ?? DEFAULT_FX_TO_USD;
  const disputeKpis = computeDisputeKpisInBaseCurrency(input.disputes, baseCurrency, fx);

  const round2 = (v: number) => Math.round(v * 100) / 100;

  const invoiceOverchargeBase = round2(
    input.invoiceOvercharge && input.invoiceOvercharge > 0
      ? convertToBaseCurrency(input.invoiceOvercharge, input.invoiceCurrency, baseCurrency, fx)
      : 0
  );

  const rfqSavingsBase = round2(
    input.rfqSavings > 0
      ? convertToBaseCurrency(input.rfqSavings, input.rfqCurrency, baseCurrency, fx)
      : 0
  );

  const annualMarginErosionBase = round2(
    input.marginAnnualProfitErosion < 0
      ? convertToBaseCurrency(
          Math.abs(input.marginAnnualProfitErosion),
          input.marginCurrency,
          baseCurrency,
          fx
        )
      : 0
  );

  const breakdownSegments: ExecutiveBreakdownSegment[] = [
    { id: 'recovered', label: 'Recovered Claims', amount: round2(disputeKpis.totalRecovered) },
    { id: 'open_claims', label: 'Open Disputes', amount: round2(disputeKpis.totalClaimedOpen) },
    { id: 'invoice', label: 'Invoice Overbill', amount: invoiceOverchargeBase },
    { id: 'rfq', label: 'RFQ Savings', amount: rfqSavingsBase },
  ];

  const totalProtectedAndRecoverableBase = round2(
    breakdownSegments.reduce((acc, seg) => acc + seg.amount, 0)
  );

  const activeDiffLeakCount = input.diffResult
    ? input.diffResult.summary.hikeCount + input.diffResult.summary.shrinkflationCount
    : 0;

  return {
    baseCurrency,
    totalProtectedAndRecoverableBase,
    invoiceOverchargeBase,
    rfqSavingsBase,
    disputesRecoveredBase: disputeKpis.totalRecovered,
    disputesOpenClaimedBase: disputeKpis.totalClaimedOpen,
    annualMarginErosionBase,
    breachedSkuCount: input.marginBreachCount,
    totalStoreSkuCount: input.marginTotalProducts,
    pendingApprovalCount: disputeKpis.pendingApprovals,
    openDisputeCount: disputeKpis.activeCount,
    activeDiffLeakCount,
    breakdownSegments,
  };
}

export function buildActionQueue(input: WorkbenchMetricsInput): ActionQueueItem[] {
  const items: ActionQueueItem[] = [];

  // 1. Critical: Active invoice overcharges caught
  if (input.invoiceOvercharge !== null && input.invoiceOvercharge > 0.01) {
    items.push({
      id: 'queue-invoice-overcharge',
      severity: 'critical',
      stage: 'invoices',
      stageLabel: 'Invoice Guard',
      title: `Invoice #${input.invoiceNumber} overbilled against rate card`,
      detail: 'Price hikes or unapproved surcharges detected before payment release.',
      impactLabel: `+${formatCurrencyValue(input.invoiceOvercharge, input.invoiceCurrency)} overbill`,
      ctaLabel: 'Audit & Claim',
      actionType: 'open_invoices',
    });
  }

  // 2. Critical: Retail margin floor breaches
  if (input.marginBreachCount > 0) {
    const erosion = Math.abs(input.marginAnnualProfitErosion);
    items.push({
      id: 'queue-margin-breach',
      severity: 'critical',
      stage: 'margins',
      stageLabel: 'Margin Guard',
      title: `${input.marginBreachCount} retail ${input.marginBreachCount === 1 ? 'SKU breached' : 'SKUs breached'} ${input.marginFloorPct}% gross margin floor`,
      detail: 'Apply suggested retail price adjustments or push back on supplier unit cost.',
      impactLabel:
        erosion > 0
          ? `-${formatCurrencyValue(erosion, input.marginCurrency)}/yr`
          : `${input.marginBreachCount} at risk`,
      ctaLabel: 'Restore Margins',
      actionType: 'open_margins',
    });
  }

  // 3. Warning: Active Compare diff leaks ready to push downstream
  if (input.diffResult) {
    const leaks = input.diffResult.summary.hikeCount + input.diffResult.summary.shrinkflationCount;
    if (leaks > 0) {
      items.push({
        id: 'queue-compare-leaks',
        severity: 'warning',
        stage: 'compare',
        stageLabel: 'Price Compare',
        title: `${leaks} price hikes & shrinkflation traps in ${input.activeCompareLabel}`,
        detail: `${input.diffResult.summary.shrinkflationCount} pack-size shrinkflation · max +${input.diffResult.summary.maxUnitHikePct.toFixed(1)}% unit hike.`,
        impactLabel: `${leaks} flagged SKUs`,
        ctaLabel: 'Inspect Diff',
        actionType: 'open_compare',
      });
    }
  } else {
    items.push({
      id: 'queue-start-compare',
      severity: 'opportunity',
      stage: 'compare',
      stageLabel: 'Price Compare',
      title: 'Run a live supplier price-list audit',
      detail: 'Load the US Wholesale sample catalog or drop your own PDF/Excel price sheets.',
      impactLabel: 'Instant diff',
      ctaLabel: 'Load Sample Audit',
      actionType: 'load_us_sample',
    });
  }

  // 4. Warning: Pending buyer sign-off in Disputes
  const pendingDispute = input.disputes.find((d) => d.approvalStatus === 'pending');
  if (pendingDispute) {
    const pendingCount = input.disputes.filter((d) => d.approvalStatus === 'pending').length;
    items.push({
      id: `queue-dispute-approval-${pendingDispute.id}`,
      severity: 'warning',
      stage: 'disputes',
      stageLabel: 'Disputes',
      title: `${pendingCount} supplier ${pendingCount === 1 ? 'dispute awaiting' : 'disputes awaiting'} buyer sign-off`,
      detail: `${pendingDispute.vendorName} — ${pendingDispute.referenceLabel}`,
      impactLabel: `${formatCurrencyValue(pendingDispute.claimedAmount, pendingDispute.currency)} claim`,
      ctaLabel: 'Review Claim',
      actionType: 'open_disputes',
      targetDisputeId: pendingDispute.id,
    });
  }

  // 5. Opportunity: Multi-vendor RFQ split-order savings
  if (input.rfqSavings > 0) {
    items.push({
      id: 'queue-rfq-savings',
      severity: 'opportunity',
      stage: 'rfq',
      stageLabel: 'RFQ Matrix',
      title: 'Split-order RFQ allocation beats best single supplier',
      detail: 'Export split purchase order CSVs to lock in lowest landed unit cost.',
      impactLabel: `Save ${formatCurrencyValue(input.rfqSavings, input.rfqCurrency)}`,
      ctaLabel: 'Open Matrix',
      actionType: 'open_rfq',
    });
  }

  const order: Record<QueueSeverity, number> = { critical: 0, warning: 1, opportunity: 2 };
  return items.sort((a, b) => order[a.severity] - order[b.severity]);
}

export interface CommandPaletteEntry {
  id: string;
  group: 'Navigation' | 'Actions' | 'Suppliers' | 'SKUs';
  title: string;
  subtitle: string;
  shortcut?: string;
  keywords: string;
  payload:
    | { kind: 'navigate'; view: WorkbenchView }
    | { kind: 'load_sample'; sampleId: string }
    | { kind: 'select_vendor'; vendorId: string }
    | { kind: 'inspect_diff_row'; rowId: string }
    | { kind: 'inspect_vendor_sku'; vendorId: string; normalizedSku: string }
    | { kind: 'open_pushback' }
    | { kind: 'open_new_vendor' }
    | { kind: 'export_csv'; mode: 'full' | 'hikes_only' }
    | { kind: 'handoff_invoices' }
    | { kind: 'handoff_margins' }
    | { kind: 'handoff_rfq' };
}

export function buildCommandPaletteEntries(params: {
  vendors: VendorRecord[];
  snapshotsByVendor: Record<string, CatalogSnapshotRecord[]>;
  diffResult: DiffResult | null;
}): CommandPaletteEntry[] {
  const entries: CommandPaletteEntry[] = [
    {
      id: 'nav-overview',
      group: 'Navigation',
      title: 'Go to Overview Command Center',
      subtitle: 'Executive verdict, financial exposure & live work queue',
      shortcut: 'G O',
      keywords: 'overview home dashboard summary verdict queue',
      payload: { kind: 'navigate', view: 'overview' },
    },
    {
      id: 'nav-compare',
      group: 'Navigation',
      title: 'Go to Free Price Checker',
      subtitle: 'Upload PDF, Excel, or CSV catalogs to detect hikes & shrinkflation',
      shortcut: 'G 1',
      keywords: 'compare diff upload price list shrinkflation checker',
      payload: { kind: 'navigate', view: 'compare' },
    },
    {
      id: 'nav-invoices',
      group: 'Navigation',
      title: 'Go to Invoice Guard & QBO 90-Day Audit',
      subtitle: 'QuickBooks Online bills sync, 3-way rate card audit & credit memos',
      shortcut: 'G 3',
      keywords: 'invoices overcharge audit credit memo surcharge quickbooks qbo bills',
      payload: { kind: 'navigate', view: 'invoices' },
    },
    {
      id: 'nav-vendors',
      group: 'Navigation',
      title: 'Go to Vendors & Peer Benchmarks',
      subtitle: '12-month catalog timelines, sparklines & opt-in anonymized price index',
      shortcut: 'G 2',
      keywords: 'vendors suppliers history timeline sparkline benchmark peer index',
      payload: { kind: 'navigate', view: 'vendors' },
    },
    {
      id: 'nav-disputes',
      group: 'Navigation',
      title: 'Go to Disputes & QBO Credits',
      subtitle: 'Negotiation pipeline, counter-offers & QuickBooks VendorCredit write-back',
      shortcut: 'G 6',
      keywords: 'disputes claims negotiation recovery approvals quickbooks credit',
      payload: { kind: 'navigate', view: 'disputes' },
    },
    {
      id: 'nav-margins',
      group: 'Navigation',
      title: 'Labs · Margins & Shopify Cost Bridge',
      subtitle: 'BOM bundle margin breaches, live Shopify unit-cost push & ERP exports',
      shortcut: 'G 5',
      keywords: 'labs margins retail shopify erp bom profit cogs',
      payload: { kind: 'navigate', view: 'margins' },
    },
    {
      id: 'nav-rfq',
      group: 'Navigation',
      title: 'Labs · Multi-Vendor RFQ Leveler',
      subtitle: 'FX, freight, duty & MOQ landed-cost comparison matrix',
      shortcut: 'G 4',
      keywords: 'labs rfq bids quotes leveling landed cost po',
      payload: { kind: 'navigate', view: 'rfq' },
    },
    {
      id: 'nav-team',
      group: 'Navigation',
      title: 'Go to Team & Approvals',
      subtitle: 'Members, RBAC roles, claim approval thresholds & audit trail',
      shortcut: 'G T',
      keywords: 'team members roles rbac approvals governance audit log compliance',
      payload: { kind: 'navigate', view: 'team' },
    },
    {
      id: 'nav-billing',
      group: 'Navigation',
      title: 'Go to Billing & Plans',
      subtitle: 'ROI calculator, $249–$799 tiers, Stripe checkout & usage meters',
      shortcut: 'G B',
      keywords: 'billing plans pricing stripe upgrade growth scale enterprise roi subscription',
      payload: { kind: 'navigate', view: 'billing' },
    },
    {
      id: 'nav-settings',
      group: 'Navigation',
      title: 'Go to Integrations & Inbox Hub',
      subtitle: 'Connect QuickBooks Online, Gmail, Drive, Sheets, Shopify, Xero & Webhooks',
      shortcut: 'G S',
      keywords: 'settings integrations gmail drive sheets shopify quickbooks xero slack webhooks zapier',
      payload: { kind: 'navigate', view: 'settings' },
    },
    {
      id: 'nav-guides',
      group: 'Navigation',
      title: 'Open Procurement Playbooks & Guides',
      subtitle: 'Reference guides for shrinkflation, EU formatting & audits',
      keywords: 'guides playbooks docs help faq',
      payload: { kind: 'navigate', view: 'guides' },
    },
    {
      id: 'act-sample-us',
      group: 'Actions',
      title: 'Load Sample Audit: US Wholesale Catalog (USD)',
      subtitle: '12 SKUs with hidden pack shrinkflation, SKU drift & typo anomaly',
      keywords: 'sample demo us wholesale usd northstar load audit',
      payload: { kind: 'load_sample', sampleId: 'northstar-wholesale' },
    },
    {
      id: 'act-sample-eu',
      group: 'Actions',
      title: 'Load Sample Audit: EU Electronics Catalog (EUR)',
      subtitle: 'Comma-decimal European catalog with pack shrink & price hikes',
      keywords: 'sample demo eu eurotech eur electronics load audit',
      payload: { kind: 'load_sample', sampleId: 'eurotech-eu' },
    },
    {
      id: 'act-sample-sysco',
      group: 'Actions',
      title: 'Load Sample Audit: Sysco Foodservice Distribution (USD)',
      subtitle: '13 foodservice SKUs · Cream & Sourdough pack shrink · SKU slash drift · typo',
      keywords: 'sample demo sysco foodservice restaurant usd load audit',
      payload: { kind: 'load_sample', sampleId: 'sysco-foodservice' },
    },
    {
      id: 'act-new-vendor',
      group: 'Actions',
      title: 'Create New Vendor Workspace',
      subtitle: 'Add a supplier profile to track quarterly price memory',
      keywords: 'create new vendor add supplier',
      payload: { kind: 'open_new_vendor' },
    },
  ];

  if (params.diffResult) {
    entries.push(
      {
        id: 'act-handoff-inv',
        group: 'Actions',
        title: 'Push Active Compare Catalog → Invoice Audit',
        subtitle: 'Load baseline as approved rate card and test billed overcharges',
        keywords: 'handoff push audit invoice compare',
        payload: { kind: 'handoff_invoices' },
      },
      {
        id: 'act-handoff-margins',
        group: 'Actions',
        title: 'Push Active Compare Catalog → Retail Margin Guard',
        subtitle: 'Simulate retail gross margin breaches from live diff',
        keywords: 'handoff push margins retail compare',
        payload: { kind: 'handoff_margins' },
      },
      {
        id: 'act-handoff-rfq',
        group: 'Actions',
        title: 'Push Hiked SKUs → Multi-Vendor RFQ Matrix',
        subtitle: 'Benchmark top price increases against alternative suppliers',
        keywords: 'handoff push rfq benchmark compare',
        payload: { kind: 'handoff_rfq' },
      },
      {
        id: 'act-pushback',
        group: 'Actions',
        title: 'Draft Supplier Pushback Email',
        subtitle: 'Generate itemized rollback email for flagged hikes & shrinkflation',
        keywords: 'email pushback dispute supplier negotiate',
        payload: { kind: 'open_pushback' },
      },
      {
        id: 'act-export-csv',
        group: 'Actions',
        title: 'Export Full Price Diff CSV',
        subtitle: 'Download complete line-by-line audit spreadsheet',
        keywords: 'export download csv spreadsheet',
        payload: { kind: 'export_csv', mode: 'full' },
      }
    );

    for (const row of params.diffResult.rows.slice(0, 20)) {
      const deltaStr =
        row.unitCostDeltaPct !== null
          ? `${row.unitCostDeltaPct > 0 ? '+' : ''}${row.unitCostDeltaPct.toFixed(1)}%`
          : row.status;
      entries.push({
        id: `diff-sku-${row.id}`,
        group: 'SKUs',
        title: `${row.sku} — ${row.name}`,
        subtitle: `Active Compare Diff · ${deltaStr}`,
        keywords: `${row.sku} ${row.oldSku ?? ''} ${row.name} ${row.status}`.toLowerCase(),
        payload: { kind: 'inspect_diff_row', rowId: row.id },
      });
    }
  }

  for (const vendor of params.vendors) {
    entries.push({
      id: `vendor-${vendor.id}`,
      group: 'Suppliers',
      title: vendor.name,
      subtitle: `${vendor.currency} · ${vendor.category || 'Supplier Workspace'}`,
      keywords: `${vendor.name} ${vendor.category} ${vendor.currency}`.toLowerCase(),
      payload: { kind: 'select_vendor', vendorId: vendor.id },
    });

    const snaps = params.snapshotsByVendor[vendor.id] ?? [];
    const latest = snaps[snaps.length - 1];
    if (latest) {
      for (const item of latest.items.slice(0, 12)) {
        entries.push({
          id: `vsku-${vendor.id}-${item.normalizedSku}`,
          group: 'SKUs',
          title: `${item.rawSku} — ${item.name}`,
          subtitle: `${vendor.name} · ${formatCurrencyValue(item.unitCost, latest.currency)}/${item.packUnit}`,
          keywords: `${item.rawSku} ${item.normalizedSku} ${item.name} ${vendor.name}`.toLowerCase(),
          payload: {
            kind: 'inspect_vendor_sku',
            vendorId: vendor.id,
            normalizedSku: item.normalizedSku,
          },
        });
      }
    }
  }

  return entries;
}

export function filterCommandPaletteEntries(
  entries: CommandPaletteEntry[],
  query: string
): CommandPaletteEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    // Show curated default view: Navigation + Actions + Suppliers (hide huge SKU wall until searching)
    return entries.filter((e) => e.group !== 'SKUs').slice(0, 14);
  }
  const tokens = q.split(/\s+/).filter(Boolean);
  return entries
    .filter((entry) => {
      const hay = `${entry.title} ${entry.subtitle} ${entry.keywords}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    })
    .slice(0, 18);
}
