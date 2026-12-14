import type { SVGProps } from 'react';
import {
  BookOpen,
  Building2,
  CreditCard,
  FileCheck2,
  GitCompareArrows,
  LayoutGrid,
  Scale,
  ShieldAlert,
  SlidersHorizontal,
  TrendingDown,
  Users,
} from 'lucide-react';
import type { WorkbenchView } from '../lib/workbenchMetrics';

interface CraftIconProps extends SVGProps<SVGSVGElement> {
  onDark?: boolean;
}

/**
 * Architectural RateBook mark: crisp obsidian plane with offset ledger sheet and teal delta tick.
 */
export function RateBookMark({ className = 'w-6 h-6', ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <rect width="28" height="28" rx="6.5" fill="#111318" />
      <rect x="6.5" y="7" width="11" height="12" rx="1.75" fill="#272D38" />
      <rect x="9.5" y="9" width="12" height="12" rx="1.75" fill="#FFFFFF" />
      <path d="M12.25 12.75H16.5" stroke="#111318" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M12.25 15.75H18.75" stroke="#94A3B8" strokeWidth="1.4" strokeLinecap="round" />
      <path
        d="M17 12.9L18.4 11.4L19.8 12.9"
        stroke="#0D6E66"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function makeStageIcon(LucideComp: typeof LayoutGrid) {
  return function StageIcon({
    className = 'w-4 h-4',
    onDark = false,
  }: CraftIconProps) {
    return (
      <LucideComp
        strokeWidth={1.75}
        className={`${className} ${onDark ? 'text-[#A1AAB8]' : 'text-[#475569]'}`}
        aria-hidden="true"
      />
    );
  };
}

export const IconOverviewLedger = makeStageIcon(LayoutGrid);
export const IconDiffLayers = makeStageIcon(GitCompareArrows);
export const IconVendorVault = makeStageIcon(Building2);
export const IconInvoiceSeal = makeStageIcon(FileCheck2);
export const IconRfqScale = makeStageIcon(Scale);
export const IconMarginGauge = makeStageIcon(TrendingDown);
export const IconDisputeShield = makeStageIcon(ShieldAlert);
export const IconTeamGovernance = makeStageIcon(Users);
export const IconBillingPlan = makeStageIcon(CreditCard);
export const IconSettingsHub = makeStageIcon(SlidersHorizontal);
export const IconPlaybookGuide = makeStageIcon(BookOpen);

export const WORKBENCH_ICON_META: Record<
  WorkbenchView,
  {
    Icon: typeof IconOverviewLedger;
  }
> = {
  overview: { Icon: IconOverviewLedger },
  compare: { Icon: IconDiffLayers },
  vendors: { Icon: IconVendorVault },
  invoices: { Icon: IconInvoiceSeal },
  rfq: { Icon: IconRfqScale },
  margins: { Icon: IconMarginGauge },
  disputes: { Icon: IconDisputeShield },
  team: { Icon: IconTeamGovernance },
  billing: { Icon: IconBillingPlan },
  settings: { Icon: IconSettingsHub },
  guides: { Icon: IconPlaybookGuide },
};

export function WorkbenchStageIconVessel({
  view,
  size = 'md',
}: {
  view: WorkbenchView;
  size?: 'sm' | 'md' | 'lg';
}) {
  const Icon = WORKBENCH_ICON_META[view].Icon;
  const iconDims =
    size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';

  return <Icon className={`${iconDims} shrink-0`} />;
}

export function CatalogDropSchematic({
  side,
  className = 'w-12 h-10',
}: {
  side: 'old' | 'new';
  className?: string;
}) {
  const accent = side === 'old' ? '#475569' : '#0D6E66';
  return (
    <svg viewBox="0 0 48 40" fill="none" className={className} aria-hidden="true">
      <rect x="6" y="5" width="28" height="30" rx="4" fill="#F8F9FB" stroke="#CBD2DE" strokeWidth="1.25" />
      <rect x="14" y="3" width="28" height="32" rx="4" fill="#FFFFFF" stroke={accent} strokeWidth="1.4" />
      <path d="M19 11H35" stroke="#CBD2DE" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M19 17H32" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M19 23H35" stroke={accent} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function CatalogComparisonFlowGraphic({ className = 'w-12 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 16" fill="none" className={className} aria-hidden="true">
      <rect x="1" y="2" width="10" height="12" rx="2" stroke="#64748B" strokeWidth="1.25" />
      <path d="M15 8H31" stroke="#CBD2DE" strokeWidth="1.25" strokeLinecap="round" />
      <path d="M28.5 5.5L31.5 8L28.5 10.5" stroke="#0D6E66" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="36" y="2" width="10" height="12" rx="2" stroke="#0D6E66" strokeWidth="1.25" />
    </svg>
  );
}

export function MetricDeltaArc({
  percentage,
  strokeColor,
  trackColor = '#E2E6EE',
  className = 'w-6 h-6',
}: {
  percentage: number;
  strokeColor: string;
  trackColor?: string;
  staggerIndex?: number;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percentage));
  const r = 9.5;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r={r} stroke={trackColor} strokeWidth="2" />
      <circle
        cx="12"
        cy="12"
        r={r}
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={`${circumference} ${circumference}`}
        strokeDashoffset={dashOffset}
        transform="rotate(-90 12 12)"
      />
    </svg>
  );
}
