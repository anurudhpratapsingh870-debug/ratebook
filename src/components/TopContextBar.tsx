import { Command, Lock, Menu, Plus } from 'lucide-react';
import { ROLE_META, type OrgRole } from '../lib/teamGovernance';
import type { VendorRecord } from '../lib/vendorHistory';
import type { WorkbenchView } from '../lib/workbenchMetrics';
import { RateBookMark, WorkbenchStageIconVessel } from './CraftIcons';

interface TopContextBarProps {
  activeView: WorkbenchView;
  activeContextLabel: string;
  activeCurrency: string;
  activeRole?: OrgRole;
  onResetRoleToOwner?: () => void;
  vendors?: VendorRecord[];
  selectedVendorId?: string | null;
  onSwitchVendor?: (vendorId: string) => void;
  onOpenMobileNav: () => void;
  onOpenCommandPalette: () => void;
  onPrimaryAction: () => void;
}

const VIEW_META: Record<
  WorkbenchView,
  { breadcrumb: string; primaryCta: string; mobileCta: string }
> = {
  overview: { breadcrumb: 'Overview', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
  compare: { breadcrumb: 'Price Checker', primaryCta: 'Load Sample Audit', mobileCta: 'Sample' },
  vendors: { breadcrumb: 'Vendors & Index', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
  invoices: { breadcrumb: 'Invoice Guard', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
  rfq: { breadcrumb: 'Labs · RFQ Leveler', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
  margins: { breadcrumb: 'Labs · Margins & Shopify', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
  disputes: { breadcrumb: 'Disputes & Credits', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
  team: { breadcrumb: 'Team & Approvals', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
  billing: { breadcrumb: 'Billing & Plans', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
  settings: { breadcrumb: 'Integrations & Inbox', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
  guides: { breadcrumb: 'Playbooks & Guides', primaryCta: 'New Price Audit', mobileCta: 'New Audit' },
};

export function TopContextBar({
  activeView,
  activeContextLabel,
  activeCurrency,
  activeRole = 'owner',
  onResetRoleToOwner,
  vendors = [],
  selectedVendorId = null,
  onSwitchVendor,
  onOpenMobileNav,
  onOpenCommandPalette,
  onPrimaryAction,
}: TopContextBarProps) {
  const meta = VIEW_META[activeView];
  const showContextCrumb =
    activeView !== 'guides' &&
    activeView !== 'settings' &&
    activeView !== 'team' &&
    activeView !== 'billing';
  const canSwitchSupplier =
    showContextCrumb &&
    (activeView === 'overview' ||
      activeView === 'vendors' ||
      activeView === 'invoices' ||
      activeView === 'margins') &&
    vendors.length > 0 &&
    Boolean(onSwitchVendor);

  return (
    <header className="sticky top-0 z-30 h-14 bg-[#F8F9FB]/95 backdrop-blur-xs border-b border-[#E2E6EE] print:hidden">
      <div className="h-full max-w-[1280px] mx-auto px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2.5 sm:gap-4">
        {/* Zone 1: Mobile Menu Trigger + Contextual Breadcrumb */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open workspace navigation"
            className="lg:hidden p-2 -ml-1.5 text-[#111318] hover:bg-[#E9EDF3] rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2.5 text-xs sm:text-sm min-w-0">
            <span className="lg:hidden inline-flex items-center gap-1.5 shrink-0">
              <RateBookMark className="w-5 h-5" />
              <span className="font-display font-bold tracking-[-0.025em] text-[#111318]">
                RateBook
              </span>
            </span>
            <span className="lg:hidden text-[#CBD2DE]" aria-hidden="true">
              /
            </span>
            <span className="hidden lg:inline-flex">
              <WorkbenchStageIconVessel view={activeView} size="sm" />
            </span>
            <span className="font-display font-semibold text-[#111318] truncate">
              {meta.breadcrumb}
            </span>
            {showContextCrumb && (
              <>
                <span className="hidden md:inline text-[#CBD2DE]" aria-hidden="true">
                  /
                </span>
                {canSwitchSupplier ? (
                  <select
                    aria-label="Switch active supplier"
                    value={selectedVendorId ?? vendors[0]?.id ?? ''}
                    onChange={(e) => onSwitchVendor?.(e.target.value)}
                    className="hidden md:inline-block max-w-[260px] truncate rounded-md border border-transparent hover:border-[#CBD2DE] focus:border-[#0D6E66] bg-transparent hover:bg-white focus:bg-white px-2 py-1 text-xs font-medium text-[#475569] focus:outline-none cursor-pointer transition-colors"
                  >
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.currency})
                      </option>
                    ))}
                  </select>
                ) : (
                  <>
                    <span
                      className="hidden md:inline text-xs text-[#475569] truncate max-w-[260px]"
                      title={activeContextLabel}
                    >
                      {activeContextLabel}
                    </span>
                    <span className="hidden md:inline font-mono text-[11px] text-[#64748B] shrink-0">
                      {activeCurrency}
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* Zone 2: Optional Role Preview Indicator + Mobile Search + Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          {activeRole !== 'owner' && (
            <button
              type="button"
              onClick={onResetRoleToOwner}
              data-testid="topbar-role-reset"
              title="Click to return to Workspace Owner role"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] hover:bg-[#FEF3C7] rounded-lg whitespace-nowrap cursor-pointer transition-colors"
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span>Preview: {ROLE_META[activeRole].shortLabel}</span>
              <span className="text-[#B45309] underline">Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Open quick command search"
            className="rb-btn-secondary hidden sm:inline-flex lg:hidden items-center gap-2 px-3 py-1.5 text-xs rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Command className="w-3.5 h-3.5 text-[#475569]" />
            <span>Search</span>
            <kbd className="font-mono text-[10px] text-[#64748B] pl-0.5">⌘K</kbd>
          </button>

          <button
            type="button"
            onClick={onPrimaryAction}
            className="rb-btn-primary inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{meta.primaryCta}</span>
            <span className="sm:hidden">{meta.mobileCta}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
