import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  fetchBillingStatus,
  openStripeCustomerPortal,
  startStripeCheckout,
  type BillingStatusResponse,
  type CheckoutSessionResult,
} from '../lib/billingClient';
import {
  evaluatePlanEntitlements,
  getAnnualSavingsUsd,
  getEffectiveMonthlyPrice,
  getPlanDefinition,
  RATEBOOK_PLANS,
  type BillingCadence,
  type PlanTierId,
} from '../lib/billingPlans';
import { estimateRoiCalculator } from '../lib/quickbooksBridge';
import {
  canPerformAction,
  ROLE_META,
  type OrganizationRecord,
  type OrgRole,
} from '../lib/teamGovernance';

interface BillingWorkspaceProps {
  organization: OrganizationRecord;
  activeRole: OrgRole;
  vendorCount: number;
  monthlyAiExtractions: number;
  seatCount: number;
  userEmail?: string;
  onChangeOrgPlan: (patch: {
    planTier: PlanTierId;
    billingCadence: BillingCadence;
    billingStatus: OrganizationRecord['billingStatus'];
    source: 'tier_preview' | 'stripe_checkout';
  }) => Promise<void>;
  onOpenDataSovereigntyModal: () => void;
  onOpenTeam: () => void;
  onOpenLegalModal?: (tab: 'privacy' | 'terms' | 'security') => void;
}

export function BillingWorkspace({
  organization,
  activeRole,
  vendorCount,
  monthlyAiExtractions,
  seatCount,
  userEmail,
  onChangeOrgPlan,
  onOpenDataSovereigntyModal,
  onOpenTeam,
  onOpenLegalModal,
}: BillingWorkspaceProps) {
  const [cadence, setCadence] = useState<BillingCadence>(organization.billingCadence);
  const [billingStatus, setBillingStatus] = useState<BillingStatusResponse | null>(null);
  const [checkoutBusyTier, setCheckoutBusyTier] = useState<PlanTierId | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);
  const [setupResponse, setSetupResponse] = useState<{
    requestedTier: PlanTierId;
    result: CheckoutSessionResult;
  } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);

  // Interactive ROI Calculator state (Monthly Supplier Spend & Monthly Invoices)
  const [roiMonthlySpend, setRoiMonthlySpend] = useState<number>(180000);
  const [roiMonthlyInvoices, setRoiMonthlyInvoices] = useState<number>(220);
  const roiEstimate = useMemo(
    () =>
      estimateRoiCalculator({
        monthlySupplierSpendUsd: roiMonthlySpend,
        monthlyInvoiceCount: roiMonthlyInvoices,
      }),
    [roiMonthlySpend, roiMonthlyInvoices]
  );

  // Optional founding access email reservation (real /api/waitlist backend)
  const [reserveEmail, setReserveEmail] = useState(userEmail ?? '');
  const [reserving, setReserving] = useState(false);
  const [reserveSaved, setReserveSaved] = useState<string | null>(null);
  const [reserveError, setReserveError] = useState<string | null>(null);

  useEffect(() => {
    setCadence(organization.billingCadence);
  }, [organization.billingCadence]);

  useEffect(() => {
    let active = true;
    void fetchBillingStatus()
      .then((res) => {
        if (active) setBillingStatus(res);
      })
      .catch(() => {
        // Non-blocking: UI gracefully falls back to on-demand checkout status
      });
    return () => {
      active = false;
    };
  }, []);

  const canManageBilling = canPerformAction(activeRole, 'manage_billing');
  const activePlan = getPlanDefinition(organization.planTier);
  const entitlements = useMemo(
    () =>
      evaluatePlanEntitlements({
        tier: organization.planTier,
        vendorCount,
        monthlyAiExtractions,
        seatCount,
      }),
    [organization.planTier, vendorCount, monthlyAiExtractions, seatCount]
  );

  const handleSelectPlan = async (targetTier: PlanTierId) => {
    if (!canManageBilling) return;
    setPortalError(null);

    if (targetTier === 'free') {
      setCheckoutBusyTier('free');
      try {
        await onChangeOrgPlan({
          planTier: 'free',
          billingCadence: cadence,
          billingStatus: 'active',
          source: 'tier_preview',
        });
        setSetupResponse(null);
      } finally {
        setCheckoutBusyTier(null);
      }
      return;
    }

    setCheckoutBusyTier(targetTier);
    try {
      const res = await startStripeCheckout({
        tier: targetTier,
        cadence,
        workspaceId: organization.id,
        customerEmail: userEmail,
      });

      if (res.ok && (res.mode === 'stripe_live' || res.mode === 'mor_live') && res.url) {
        window.location.assign(res.url);
        return;
      }

      setSetupResponse({
        requestedTier: targetTier,
        result: res,
      });
      window.scrollTo({ top: 160, behavior: 'smooth' });
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : 'Unable to reach billing checkout endpoint.'
      );
    } finally {
      setCheckoutBusyTier(null);
    }
  };

  const handleApplyTierPreview = async (tier: PlanTierId) => {
    if (!canManageBilling) return;
    setPreviewBusy(true);
    try {
      await onChangeOrgPlan({
        planTier: tier,
        billingCadence: cadence,
        billingStatus: 'active',
        source: 'tier_preview',
      });
      setSetupResponse(null);
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleOpenPortal = async () => {
    if (!canManageBilling || !organization.stripeCustomerId) return;
    setPortalBusy(true);
    setPortalError(null);
    try {
      const res = await openStripeCustomerPortal({
        stripeCustomerId: organization.stripeCustomerId,
      });
      if (res.ok && res.url) {
        window.location.assign(res.url);
        return;
      }
      setPortalError(res.error || 'Billing Portal is not active for this customer yet.');
    } catch (err) {
      setPortalError(err instanceof Error ? err.message : 'Could not open billing portal.');
    } finally {
      setPortalBusy(false);
    }
  };

  const handleReserveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = reserveEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setReserveError('Enter a valid work email address.');
      return;
    }
    setReserveError(null);
    setReserving(true);
    try {
      const requestedName = setupResponse
        ? getPlanDefinition(setupResponse.requestedTier).name
        : activePlan.name;
      const resp = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleaned,
          role: 'Procurement Workspace Owner',
          topFeature: `${requestedName} (${cadence}) — Live Stripe Launch Notification`,
          monthlySuppliers: `${Math.max(vendorCount, 5)} suppliers`,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Could not save your reservation.');
      }
      setReserveSaved(cleaned);
    } catch (err) {
      setReserveError(err instanceof Error ? err.message : 'Could not save reservation.');
    } finally {
      setReserving(false);
    }
  };

  const activePriceUsd = getEffectiveMonthlyPrice(organization.planTier, organization.billingCadence);

  return (
    <section className="py-7 space-y-6 rb-fade-in">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E2E6EE]">
        <div>
          <div className="text-xs font-semibold text-[#0D6E66]">
            Subscription, Usage Entitlements &amp; Commercial Billing
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] mt-1">
            Billing &amp; Plans
          </h1>
          <p className="text-sm text-[#475569] mt-1.5 max-w-2xl">
            Clear limits with no hidden seat surcharges. Track saved vendors, monthly AI PDF
            extractions, and workspace seats in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenDataSovereigntyModal}
            className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#475569]" />
            Backup &amp; Data Sovereignty
          </button>
          {organization.stripeCustomerId && (
            <button
              type="button"
              disabled={!canManageBilling || portalBusy}
              onClick={() => void handleOpenPortal()}
              className="rb-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {portalBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ExternalLink className="w-3.5 h-3.5" />
              )}
              Manage Billing Portal
            </button>
          )}
        </div>
      </div>

      {/* RBAC Restriction Banner when not Owner */}
      {!canManageBilling && (
        <div
          data-testid="billing-rbac-banner"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-xs text-[#92400E]"
        >
          <span className="inline-flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0 text-[#B45309]" />
            <span>
              <strong>{ROLE_META[activeRole].label} access:</strong> Viewing current plan and usage
              meters in read-only mode. Only Workspace Owners can change plans or open Stripe
              checkout.
            </span>
          </span>
          <button
            type="button"
            onClick={onOpenTeam}
            className="text-xs font-medium underline hover:text-[#78350F] whitespace-nowrap cursor-pointer"
          >
            Switch Role
          </button>
        </div>
      )}

      {portalError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#BE123C]"
        >
          {portalError}
        </div>
      )}

      {/* Active Subscription Summary + 3 Live Usage Entitlement Meters */}
      <div className="rb-surface rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E6EE] bg-[#F8F9FB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="billing-active-plan-label"
                className="font-display text-base font-semibold text-[#111318]"
              >
                {activePlan.name} Plan
              </span>
              <span className="text-[#CBD2DE]">·</span>
              <span className="font-mono tabular-nums text-xs font-semibold text-[#0D6E66]">
                {activePriceUsd === 0
                  ? '$0 / mo'
                  : `$${activePriceUsd} / mo (${organization.billingCadence === 'annual' ? 'billed annually' : 'monthly'})`}
              </span>
            </div>
            <div className="text-xs text-[#475569] mt-0.5">
              {organization.name} ·{' '}
              {billingStatus?.morConfigured || billingStatus?.stripeConfigured
                ? 'Live card & invoice checkout active'
                : 'Direct card & invoice checkout options · interactive tier preview active'}
            </div>
          </div>

          {entitlements.hasLimitAlert && entitlements.recommendedUpgradeTier && (
            <button
              type="button"
              disabled={!canManageBilling}
              onClick={() => void handleSelectPlan(entitlements.recommendedUpgradeTier!)}
              className="rb-btn-ink inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              Upgrade to {getPlanDefinition(entitlements.recommendedUpgradeTier).name}
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 3-Column Live Meters */}
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E2E6EE]">
          {entitlements.meters.map((meter) => {
            const barColor =
              meter.status === 'exceeded'
                ? 'bg-[#BE123C]'
                : meter.status === 'approaching'
                  ? 'bg-[#D97706]'
                  : 'bg-[#0D6E66]';
            const valueTone =
              meter.status === 'exceeded'
                ? 'text-[#BE123C]'
                : meter.status === 'approaching'
                  ? 'text-[#B45309]'
                  : 'text-[#111318]';

            return (
              <div key={meter.id} className="bg-white p-5 space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-[#475569]">{meter.label}</span>
                  <span
                    data-testid={`billing-meter-${meter.id}`}
                    className={`font-mono tabular-nums text-sm font-semibold ${valueTone}`}
                  >
                    {meter.used}
                    <span className="text-xs font-normal text-[#64748B]">
                      {' '}
                      / {meter.limit === null ? 'Unlimited' : meter.limit.toLocaleString()}
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full bg-[#F1F4F8] rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full rb-meter-fill ${barColor}`}
                    style={{ width: `${Math.max(meter.used > 0 ? 6 : 0, meter.ratioPct)}%` }}
                  />
                </div>
                <div className="text-[11px] text-[#475569]">
                  {meter.limit === null
                    ? 'No hard cap on this tier'
                    : meter.status === 'exceeded'
                      ? 'Limit reached — upgrade to expand capacity'
                      : meter.status === 'approaching'
                        ? `${meter.ratioPct}% of monthly allocation used`
                        : `${Math.max(0, meter.limit - meter.used).toLocaleString()} remaining on ${activePlan.name}`}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Commercial Tier Preview & Priority Invoice Onboarding Drawer */}
      {setupResponse && setupResponse.result.mode === 'setup_required' && (
        <div
          data-testid="stripe-setup-panel"
          className="rb-surface rounded-xl border-[#99F6E4] overflow-hidden rb-fade-in"
        >
          <div className="px-5 py-4 bg-[#F0FDFA] border-b border-[#CCFBF1] flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-[#0D6E66]">
                Direct Checkout Finalizing
              </div>
              <h2 className="font-display text-base font-semibold text-[#111318]">
                Explore {getPlanDefinition(setupResponse.requestedTier).name} (
                {cadence === 'annual' ? 'Annual' : 'Monthly'})
              </h2>
              <p className="text-xs text-[#475569] max-w-2xl">
                No payment was collected. Switch this workspace&apos;s interactive tier preview now
                to evaluate higher supplier, seat, and approval workflow limits, or request a
                US/EU tax-compliant invoice onboarding link below.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={previewBusy || !canManageBilling}
                data-testid="billing-sandbox-preview-btn"
                onClick={() => void handleApplyTierPreview(setupResponse.requestedTier)}
                className="rb-btn-ink inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {previewBusy
                  ? 'Applying...'
                  : `Preview ${getPlanDefinition(setupResponse.requestedTier).name} Tier`}
              </button>
              <button
                type="button"
                onClick={() => setSetupResponse(null)}
                className="rb-btn-secondary px-3 py-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>

          <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 bg-white text-xs">
            <div className="lg:col-span-7 space-y-2.5">
              <div className="font-semibold text-[#111318]">
                1. Commercial US &amp; EU Billing Options
              </div>
              <p className="text-[#475569] leading-relaxed">
                Paid tiers support corporate cards, US ACH, and EU SEPA/VAT-compliant invoicing via
                our Merchant of Record billing desk. Every annual plan is backed by our
                Pays-for-Itself overcharge guarantee.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {onOpenLegalModal && (
                  <button
                    type="button"
                    onClick={() => onOpenLegalModal('security')}
                    className="font-semibold text-[#0D6E66] hover:underline cursor-pointer"
                  >
                    Review Security, GDPR &amp; Terms →
                  </button>
                )}
                <a
                  href="mailto:support@ratebook.app"
                  className="text-[#475569] hover:text-[#111318] underline"
                >
                  support@ratebook.app
                </a>
              </div>
            </div>

            <div className="lg:col-span-5 lg:border-l lg:border-[#E2E6EE] lg:pl-5 space-y-3">
              <div className="font-semibold text-[#111318]">
                2. Request Priority Invoice Onboarding
              </div>
              <p className="text-[#475569] leading-relaxed">
                Leave your work email to lock founding pricing or receive an invoice checkout link
                for your AP team.
              </p>
              {reserveSaved ? (
                <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg flex items-center gap-2 text-[#15803D] font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Request saved for {reserveSaved}</span>
                </div>
              ) : (
                <form onSubmit={(e) => void handleReserveSubmit(e)} className="space-y-2">
                  <input
                    type="email"
                    required
                    value={reserveEmail}
                    onChange={(e) => setReserveEmail(e.target.value)}
                    placeholder="buyer@company.com"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
                  />
                  {reserveError && <div className="text-[#BE123C]">{reserveError}</div>}
                  <button
                    type="submit"
                    disabled={reserving}
                    className="w-full rb-btn-secondary py-2 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    {reserving ? 'Saving...' : 'Request Onboarding Link'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Monthly Spend & Overcharge ROI Calculator */}
      <div
        data-testid="billing-roi-calculator"
        className="rb-surface rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-[#E2E6EE]"
      >
        <div className="lg:col-span-7 p-5 space-y-4 bg-white">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111318]">
                Overcharge Recovery ROI Calculator
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Model expected AP leakage caught at a conservative 1.8% silent price-hike &amp;
                overbilling rate.
              </p>
            </div>
            <span className="font-mono text-[11px] text-[#0D6E66] font-semibold whitespace-nowrap">
              Pays-for-Itself Guarantee
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="roi-monthly-spend" className="font-medium text-[#111318]">
                  Monthly Supplier Spend
                </label>
                <span className="font-mono tabular-nums font-semibold text-[#0D6E66]">
                  ${roiMonthlySpend.toLocaleString()} / mo
                </span>
              </div>
              <input
                id="roi-monthly-spend"
                data-testid="roi-spend-slider"
                type="range"
                min={25000}
                max={1000000}
                step={25000}
                value={roiMonthlySpend}
                onChange={(e) => setRoiMonthlySpend(Number(e.target.value))}
                className="w-full accent-[#0D6E66] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#64748B]">
                <span>$25k</span>
                <span>$250k</span>
                <span>$500k</span>
                <span>$1M+</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="roi-monthly-invoices" className="font-medium text-[#111318]">
                  Supplier Invoices / Month
                </label>
                <span className="font-mono tabular-nums font-semibold text-[#111318]">
                  {roiMonthlyInvoices.toLocaleString()} bills
                </span>
              </div>
              <input
                id="roi-monthly-invoices"
                data-testid="roi-invoices-slider"
                type="range"
                min={20}
                max={1200}
                step={20}
                value={roiMonthlyInvoices}
                onChange={(e) => setRoiMonthlyInvoices(Number(e.target.value))}
                className="w-full accent-[#0D6E66] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#64748B]">
                <span>20</span>
                <span>300</span>
                <span>600</span>
                <span>1,200+</span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-[#475569] leading-relaxed">
            If your initial 90-day QuickBooks Online bill audit doesn&apos;t uncover more in
            unapproved price hikes, pack shrinkflation, and surcharges than your annual Growth
            subscription, your first year is credited.
          </p>
        </div>

        <div className="lg:col-span-5 p-5 bg-[#F8F9FB] flex flex-col justify-between gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-[11px] text-[#475569]">Est. Annual Leakage Caught</div>
              <div
                data-testid="roi-annual-leakage"
                className="font-mono tabular-nums text-xl font-bold text-[#15803D] mt-0.5"
              >
                ${roiEstimate.estimatedAnnualLeakUsd.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#475569]">Projected ROI Multiple</div>
              <div
                data-testid="roi-multiple"
                className="font-mono tabular-nums text-xl font-bold text-[#111318] mt-0.5"
              >
                {roiEstimate.roiMultiple}×
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#475569]">Est. Payback Window</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-[#111318] mt-0.5">
                ~{roiEstimate.paybackDays} days
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#475569]">Recommended Tier</div>
              <div
                data-testid="roi-recommended-plan"
                className="font-display text-sm font-semibold text-[#0D6E66] mt-0.5"
              >
                {roiEstimate.recommendedTierName} (${roiEstimate.recommendedMonthlyPriceUsd}/mo)
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={!canManageBilling}
            onClick={() => void handleSelectPlan(roiEstimate.recommendedTierId)}
            className="w-full rb-btn-ink inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer"
          >
            Select {roiEstimate.recommendedTierName} (${roiEstimate.recommendedMonthlyPriceUsd}/mo)
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Cadence Segmented Switch + Unified 4-Column Pricing Ledger */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#111318]">
              ROI-anchored AP Guard plans — free checker included forever
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Zero-login CSV/Excel price comparisons stay unlimited on Free Checker. Upgrade when
              you connect QuickBooks Online and automated bills inbox.
            </p>
          </div>

          <div
            role="group"
            aria-label="Billing cadence"
            className="inline-flex items-center gap-0.5 p-1 bg-[#F1F4F8] border border-[#E2E6EE] rounded-lg self-start sm:self-auto"
          >
            <button
              type="button"
              data-testid="billing-cadence-monthly"
              onClick={() => setCadence('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                cadence === 'monthly'
                  ? 'bg-white text-[#111318] shadow-xs ring-1 ring-[#E2E6EE]'
                  : 'text-[#475569] hover:text-[#111318]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              data-testid="billing-cadence-annual"
              onClick={() => setCadence('annual')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                cadence === 'annual'
                  ? 'bg-white text-[#111318] shadow-xs ring-1 ring-[#E2E6EE]'
                  : 'text-[#475569] hover:text-[#111318]'
              }`}
            >
              Annual <span className="text-[#0D6E66] font-semibold">· Save 20%</span>
            </button>
          </div>
        </div>

        <div className="rb-surface rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#E2E6EE]">
          {RATEBOOK_PLANS.map((plan) => {
            const isCurrent =
              organization.planTier === plan.id && organization.billingCadence === cadence;
            const isSameTierDiffCadence =
              organization.planTier === plan.id && organization.billingCadence !== cadence;
            const price = getEffectiveMonthlyPrice(plan.id, cadence);
            const annualSavings = getAnnualSavingsUsd(plan.id);
            const isBusy = checkoutBusyTier === plan.id;

            return (
              <div
                key={plan.id}
                data-testid={`plan-card-${plan.id}`}
                className={`p-5 flex flex-col justify-between bg-white ${
                  plan.recommended ? 'border-t-2 border-t-[#0D6E66]' : ''
                }`}
              >
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-[#111318]">
                        {plan.name}
                      </h3>
                      {plan.recommended ? (
                        <span className="text-[11px] font-semibold text-[#0D6E66]">
                          Recommended
                        </span>
                      ) : isCurrent ? (
                        <span className="text-[11px] font-semibold text-[#15803D]">
                          Current Plan
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-[#475569] mt-1 min-h-[32px]">{plan.audience}</p>
                  </div>

                  <div className="pb-4 border-b border-[#E2E6EE]">
                    <div className="flex items-baseline gap-1">
                      <span
                        data-testid={`plan-price-${plan.id}`}
                        className="font-mono tabular-nums text-3xl font-semibold text-[#111318]"
                      >
                        ${price}
                      </span>
                      <span className="text-xs text-[#475569]">/ mo</span>
                    </div>
                    <div className="text-[11px] text-[#475569] mt-1 min-h-[16px]">
                      {price === 0
                        ? 'Free forever · no card required'
                        : cadence === 'annual'
                          ? `Billed $${(price * 12).toLocaleString()}/yr · Save $${annualSavings.toLocaleString()}/yr`
                          : 'Billed monthly · cancel anytime'}
                    </div>
                  </div>

                  <ul className="space-y-2 text-xs text-[#111318]">
                    {plan.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-[#0D6E66] shrink-0 mt-0.5" />
                        <span className="leading-snug">{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-5 mt-5 border-t border-[#E2E6EE]">
                  <button
                    type="button"
                    disabled={isCurrent || isBusy || !canManageBilling}
                    data-testid={`plan-cta-${plan.id}`}
                    onClick={() => void handleSelectPlan(plan.id)}
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                      isCurrent
                        ? 'bg-[#F1F4F8] text-[#475569] border border-[#E2E6EE]'
                        : plan.recommended
                          ? 'rb-btn-ink'
                          : 'rb-btn-primary'
                    }`}
                  >
                    {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {isCurrent
                      ? 'Active Plan'
                      : isSameTierDiffCadence
                        ? `Switch to ${cadence === 'annual' ? 'Annual' : 'Monthly'}`
                        : plan.id === 'free'
                          ? 'Switch to Free'
                          : `Upgrade to ${plan.name}`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Exact Numeric Plan Comparison Matrix */}
      <div className="rb-surface rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E6EE] bg-[#F8F9FB] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0D6E66]" />
            <h2 className="font-display text-sm font-semibold text-[#111318]">
              Plan Limits &amp; Capabilities Breakdown
            </h2>
          </div>
          <span className="text-[11px] text-[#475569]">Exact numeric limits · USD</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E6EE] text-[11px] font-medium text-[#475569] bg-white">
                <th className="py-3 px-5">Capability</th>
                {RATEBOOK_PLANS.map((p) => (
                  <th key={p.id} className="py-3 px-4 font-semibold text-[#111318]">
                    {p.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E6EE] font-mono tabular-nums">
              <tr>
                <td className="py-2.5 px-5 font-sans font-medium text-[#111318]">
                  Saved Vendor Workspaces
                </td>
                {RATEBOOK_PLANS.map((p) => (
                  <td key={p.id} className="py-2.5 px-4 text-[#475569]">
                    {p.limits.maxVendors === null ? 'Unlimited' : p.limits.maxVendors}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans font-medium text-[#111318]">
                  AI PDF Extractions / Month
                </td>
                {RATEBOOK_PLANS.map((p) => (
                  <td key={p.id} className="py-2.5 px-4 text-[#475569]">
                    {p.limits.monthlyAiExtractions.toLocaleString()}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans font-medium text-[#111318]">
                  Included Team Seats
                </td>
                {RATEBOOK_PLANS.map((p) => (
                  <td key={p.id} className="py-2.5 px-4 text-[#475569]">
                    {p.limits.maxSeats}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans font-medium text-[#111318]">
                  Approval Threshold &amp; RBAC
                </td>
                {RATEBOOK_PLANS.map((p) => (
                  <td key={p.id} className="py-2.5 px-4 font-sans text-[#475569]">
                    {p.limits.approvalWorkflows ? 'Included' : 'Owner only'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans font-medium text-[#111318]">
                  Immutable Audit Log Retention
                </td>
                {RATEBOOK_PLANS.map((p) => (
                  <td key={p.id} className="py-2.5 px-4 text-[#475569]">
                    {p.limits.auditTrailDays === null
                      ? 'Unlimited'
                      : `${p.limits.auditTrailDays} days`}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans font-medium text-[#111318]">
                  Gmail, Drive, Sheets &amp; Signed Webhooks
                </td>
                {RATEBOOK_PLANS.map((p) => (
                  <td key={p.id} className="py-2.5 px-4 font-sans text-[#475569]">
                    {p.limits.oauthIntegrations ? 'Included' : '—'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
