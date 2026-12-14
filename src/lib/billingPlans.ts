export type PlanTierId = 'free' | 'pro' | 'growth' | 'team';
export type BillingCadence = 'monthly' | 'annual';
export type SubscriptionStatus = 'active' | 'trialing' | 'past_due' | 'canceled';

export interface PlanDefinition {
  id: PlanTierId;
  name: string;
  audience: string;
  monthlyPriceUsd: number;
  annualMonthlyUsd: number;
  recommended?: boolean;
  limits: {
    maxVendors: number | null; // null = unlimited
    monthlyAiExtractions: number;
    maxSeats: number;
    approvalWorkflows: boolean;
    auditTrailDays: number | null; // null = unlimited
    oauthIntegrations: boolean;
    signedWebhooks: boolean;
  };
  highlights: string[];
}

export const RATEBOOK_PLANS: PlanDefinition[] = [
  {
    id: 'free',
    name: 'Free Checker',
    audience: 'Zero-login price-hike & shrinkflation wedge',
    monthlyPriceUsd: 0,
    annualMonthlyUsd: 0,
    limits: {
      maxVendors: 3,
      monthlyAiExtractions: 5,
      maxSeats: 1,
      approvalWorkflows: false,
      auditTrailDays: 30,
      oauthIntegrations: false,
      signedWebhooks: false,
    },
    highlights: [
      'Unlimited local CSV & Excel price-list diffs',
      'Deterministic pack-size shrinkflation math',
      'Up to 3 saved vendor workspaces & 5 AI PDFs/mo',
    ],
  },
  {
    id: 'pro',
    name: 'Growth',
    audience: 'For wholesale & multi-unit AP teams (up to 150 bills/mo)',
    monthlyPriceUsd: 249,
    annualMonthlyUsd: 199,
    recommended: true,
    limits: {
      maxVendors: 25,
      monthlyAiExtractions: 150,
      maxSeats: 3,
      approvalWorkflows: true,
      auditTrailDays: 365,
      oauthIntegrations: true,
      signedWebhooks: true,
    },
    highlights: [
      'QuickBooks Online 2-way sync + 90-day bill audit',
      'Automated Bills Inbox (forwarding + Gmail watcher)',
      '1-click VendorCredit write-back & opt-in peer benchmarks',
    ],
  },
  {
    id: 'growth',
    name: 'Scale',
    audience: 'For regional distributors & 5–20 unit operators (400 bills/mo)',
    monthlyPriceUsd: 499,
    annualMonthlyUsd: 399,
    limits: {
      maxVendors: null,
      monthlyAiExtractions: 400,
      maxSeats: 8,
      approvalWorkflows: true,
      auditTrailDays: 730,
      oauthIntegrations: true,
      signedWebhooks: true,
    },
    highlights: [
      'Unlimited suppliers, 400 audited bills/mo & 8 seats',
      'Approval thresholds, Slack alerts & Shopify cost bridge',
      'Distributor-level peer price benchmarks & priority OCR',
    ],
  },
  {
    id: 'team',
    name: 'Enterprise',
    audience: 'For high-volume finance & multi-entity AP desks (1,500+ bills/mo)',
    monthlyPriceUsd: 799,
    annualMonthlyUsd: 639,
    limits: {
      maxVendors: null,
      monthlyAiExtractions: 1500,
      maxSeats: 20,
      approvalWorkflows: true,
      auditTrailDays: null,
      oauthIntegrations: true,
      signedWebhooks: true,
    },
    highlights: [
      '20 seats with Owner, Approver, Buyer & Viewer RBAC',
      '1,500 AI bill extractions/mo & signed ERP webhooks',
      'Immutable compliance audit log + Pays-for-Itself SLA',
    ],
  },
];

export function getPlanDefinition(tier: PlanTierId): PlanDefinition {
  return RATEBOOK_PLANS.find((p) => p.id === tier) ?? RATEBOOK_PLANS[0];
}

export function getEffectiveMonthlyPrice(tier: PlanTierId, cadence: BillingCadence): number {
  const plan = getPlanDefinition(tier);
  return cadence === 'annual' ? plan.annualMonthlyUsd : plan.monthlyPriceUsd;
}

export function getAnnualSavingsUsd(tier: PlanTierId): number {
  const plan = getPlanDefinition(tier);
  if (plan.monthlyPriceUsd === 0) return 0;
  return (plan.monthlyPriceUsd - plan.annualMonthlyUsd) * 12;
}

export interface UsageMeterItem {
  id: 'vendors' | 'ai_extractions' | 'seats';
  label: string;
  used: number;
  limit: number | null;
  ratioPct: number;
  status: 'nominal' | 'approaching' | 'exceeded';
}

export interface PlanEntitlementSummary {
  plan: PlanDefinition;
  meters: UsageMeterItem[];
  recommendedUpgradeTier: PlanTierId | null;
  hasLimitAlert: boolean;
}

export function evaluatePlanEntitlements(params: {
  tier: PlanTierId;
  vendorCount: number;
  monthlyAiExtractions: number;
  seatCount: number;
}): PlanEntitlementSummary {
  const plan = getPlanDefinition(params.tier);

  const buildMeter = (
    id: UsageMeterItem['id'],
    label: string,
    used: number,
    limit: number | null
  ): UsageMeterItem => {
    if (limit === null) {
      return {
        id,
        label,
        used,
        limit: null,
        ratioPct: Math.min(100, used > 0 ? 18 : 0),
        status: 'nominal',
      };
    }
    const ratio = limit > 0 ? Math.round((used / limit) * 100) : 100;
    const status: UsageMeterItem['status'] =
      used >= limit ? 'exceeded' : ratio >= 80 ? 'approaching' : 'nominal';
    return {
      id,
      label,
      used,
      limit,
      ratioPct: Math.min(100, ratio),
      status,
    };
  };

  const meters: UsageMeterItem[] = [
    buildMeter('vendors', 'Saved Vendors', Math.max(0, params.vendorCount), plan.limits.maxVendors),
    buildMeter(
      'ai_extractions',
      'AI PDF Extractions (Mo)',
      Math.max(0, params.monthlyAiExtractions),
      plan.limits.monthlyAiExtractions
    ),
    buildMeter('seats', 'Workspace Seats', Math.max(1, params.seatCount), plan.limits.maxSeats),
  ];

  const hasLimitAlert = meters.some((m) => m.status !== 'nominal');
  const tierOrder: PlanTierId[] = ['free', 'pro', 'growth', 'team'];
  const currentIdx = tierOrder.indexOf(plan.id);
  const recommendedUpgradeTier =
    hasLimitAlert && currentIdx >= 0 && currentIdx < tierOrder.length - 1
      ? tierOrder[currentIdx + 1]
      : null;

  return {
    plan,
    meters,
    recommendedUpgradeTier,
    hasLimitAlert,
  };
}
