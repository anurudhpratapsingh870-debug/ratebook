import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ChevronDown,
  ChevronRight,
  Cloud,
  Command,
  FlaskConical,
  HardDrive,
  Keyboard,
  LogIn,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Sun,
  X,
} from 'lucide-react';
import { formatCurrencyValue } from '../lib/diffEngine';
import type { OrgMembershipSummary } from '../lib/teamGovernance';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';
import type { WorkbenchView } from '../lib/workbenchMetrics';
import { ConfirmActionButton } from './ConfirmActionButton';
import {
  IconBillingPlan,
  IconDiffLayers,
  IconDisputeShield,
  IconInvoiceSeal,
  IconMarginGauge,
  IconOverviewLedger,
  IconPlaybookGuide,
  IconRfqScale,
  IconSettingsHub,
  IconTeamGovernance,
  IconVendorVault,
  RateBookMark,
} from './CraftIcons';

const LABS_OPEN_STORAGE_KEY = 'ratebook_labs_open';

interface WorkspaceSidebarProps {
  activeView: WorkbenchView;
  collapsed: boolean;
  mobileOpen: boolean;
  railTheme: 'obsidian' | 'light';
  activeContextLabel: string;
  activeCurrency: string;
  queueCount: number;
  compareChangeCount: number | null;
  vendorCount: number;
  invoiceOvercharge: number | null;
  invoiceCurrency: string;
  rfqSavings: number;
  rfqCurrency: string;
  marginBreachCount: number;
  openDisputesCount: number;
  pendingApprovalCount?: number;
  teamSeatCount?: number;
  planName?: string;
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  hasLocalChanges: boolean;
  cloudSyncStatus?: 'idle' | 'syncing' | 'synced' | 'error';
  userMemberships?: OrgMembershipSummary[];
  activeOrgId?: string | null;
  onSwitchWorkspace?: (orgId: string) => void;
  onChangeView: (view: WorkbenchView) => void;
  onToggleCollapse: () => void;
  onToggleRailTheme: () => void;
  onCloseMobile: () => void;
  onOpenCommandPalette: () => void;
  onOpenShortcuts: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onOpenProModal: (defaultFeature?: string) => void;
  onResetDemoSession: () => void;
}

export function WorkspaceSidebar({
  activeView,
  collapsed,
  mobileOpen,
  railTheme,
  activeContextLabel,
  activeCurrency,
  queueCount,
  compareChangeCount,
  vendorCount,
  invoiceOvercharge,
  invoiceCurrency,
  rfqSavings,
  rfqCurrency,
  marginBreachCount,
  openDisputesCount,
  pendingApprovalCount = 0,
  teamSeatCount = 1,
  planName = 'Growth',
  user,
  authReady,
  authBusy,
  hasLocalChanges,
  cloudSyncStatus = 'idle',
  userMemberships,
  activeOrgId,
  onSwitchWorkspace,
  onChangeView,
  onToggleCollapse,
  onToggleRailTheme,
  onCloseMobile,
  onOpenCommandPalette,
  onOpenShortcuts,
  onSignIn,
  onSignOut,
  onResetDemoSession,
}: WorkspaceSidebarProps) {
  const isDark = railTheme === 'obsidian';
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const [labsOpen, setLabsOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(LABS_OPEN_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (activeView === 'margins' || activeView === 'rfq') {
      setLabsOpen(true);
    }
  }, [activeView]);

  const toggleLabsOpen = () => {
    setLabsOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(LABS_OPEN_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useModalFocusTrap(mobileOpen, mobileDrawerRef, onCloseMobile);

  const coreStages: {
    id: WorkbenchView;
    label: string;
    shortcutHint: string;
    metric: string;
    tone: 'alert' | 'positive' | 'neutral';
    Icon: typeof IconDiffLayers;
  }[] = [
    {
      id: 'compare',
      label: 'Price Checker',
      shortcutHint: 'G 1',
      metric: compareChangeCount !== null ? `${compareChangeCount} chg` : 'Free',
      tone: compareChangeCount !== null && compareChangeCount > 0 ? 'alert' : 'neutral',
      Icon: IconDiffLayers,
    },
    {
      id: 'invoices',
      label: 'Invoice Guard',
      shortcutHint: 'G 3',
      metric:
        invoiceOvercharge !== null && invoiceOvercharge > 0
          ? `+${formatCurrencyValue(Math.round(invoiceOvercharge), invoiceCurrency).replace(/\.00$/, '')}`
          : 'Clean',
      tone:
        invoiceOvercharge !== null && invoiceOvercharge > 0
          ? 'alert'
          : invoiceOvercharge !== null
            ? 'positive'
            : 'neutral',
      Icon: IconInvoiceSeal,
    },
    {
      id: 'vendors',
      label: 'Vendors & Index',
      shortcutHint: 'G 2',
      metric: `${vendorCount}`,
      tone: 'neutral',
      Icon: IconVendorVault,
    },
    {
      id: 'disputes',
      label: 'Disputes & Credits',
      shortcutHint: 'G 6',
      metric: openDisputesCount > 0 ? `${openDisputesCount} open` : 'Clear',
      tone: openDisputesCount > 0 ? 'alert' : 'positive',
      Icon: IconDisputeShield,
    },
  ];

  const labsStages: {
    id: WorkbenchView;
    label: string;
    shortcutHint: string;
    metric: string;
    tone: 'alert' | 'positive' | 'neutral';
    Icon: typeof IconDiffLayers;
  }[] = [
    {
      id: 'margins',
      label: 'Margins & Shopify',
      shortcutHint: 'G 5',
      metric: marginBreachCount > 0 ? `${marginBreachCount} risk` : 'OK',
      tone: marginBreachCount > 0 ? 'alert' : 'positive',
      Icon: IconMarginGauge,
    },
    {
      id: 'rfq',
      label: 'RFQ Leveler',
      shortcutHint: 'G 4',
      metric:
        rfqSavings > 0
          ? `-${formatCurrencyValue(Math.round(rfqSavings), rfqCurrency).replace(/\.00$/, '')}`
          : 'Level',
      tone: rfqSavings > 0 ? 'positive' : 'neutral',
      Icon: IconRfqScale,
    },
  ];

  const handleNavClick = (view: WorkbenchView) => {
    onChangeView(view);
    onCloseMobile();
  };

  const renderRailContent = (isMobileDrawer: boolean) => {
    const isCompact = !isMobileDrawer && collapsed;

    return (
      <div
        className={`flex flex-col h-full transition-colors duration-200 ${
          isDark
            ? 'bg-[#111318] text-[#E2E6EE]'
            : 'bg-[#F1F4F8] text-[#111318]'
        }`}
      >
        {/* Brand Emblem & Collapse Toggle */}
        <div
          className={`h-14 border-b flex items-center shrink-0 ${
            isDark ? 'border-white/[0.08]' : 'border-[#E2E6EE]'
          } ${isCompact ? 'justify-center px-2' : 'justify-between px-4'}`}
        >
          {!isCompact && (
            <button
              type="button"
              onClick={() => handleNavClick('overview')}
              className="inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer group"
            >
              <RateBookMark className="w-6 h-6" />
              <span
                className={`font-display text-[15px] font-bold tracking-[-0.025em] ${
                  isDark ? 'text-white' : 'text-[#111318]'
                }`}
              >
                RateBook
              </span>
            </button>
          )}

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className={`p-2 rounded-lg cursor-pointer transition-colors ${
                isDark
                  ? 'text-[#94A3B8] hover:text-white hover:bg-white/[0.08]'
                  : 'text-[#475569] hover:text-[#111318] hover:bg-[#E2E6EE]/70'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                isDark
                  ? 'text-[#94A3B8] hover:text-white hover:bg-white/[0.08]'
                  : 'text-[#475569] hover:text-[#111318] hover:bg-[#E2E6EE]/70'
              }`}
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* Multi-Workspace Switcher */}
        {userMemberships && userMemberships.length > 1 && !isCompact && (
          <div className="px-3 pt-2 pb-1">
            <div className="relative">
              <select
                aria-label="Switch organization workspace"
                value={activeOrgId ?? userMemberships[0]?.orgId}
                onChange={(e) => onSwitchWorkspace?.(e.target.value)}
                className={`w-full text-[11px] font-medium rounded-lg px-2.5 py-1.5 border appearance-none cursor-pointer pr-7 ${
                  isDark
                    ? 'bg-white/[0.06] border-white/10 text-white hover:border-white/20'
                    : 'bg-white border-[#E2E6EE] text-[#111318] hover:border-[#CBD2DE]'
                }`}
              >
                {userMemberships.map((m) => (
                  <option key={m.orgId} value={m.orgId} className="text-[#111318] bg-white">
                    {m.orgName} ({m.role}) {m.isOwner ? '★' : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none opacity-50" />
            </div>
          </div>
        )}

        {/* Command Search Trigger */}
        <div className={isCompact ? 'px-2 pt-3 pb-2' : 'px-3 pt-3 pb-2'}>
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onOpenCommandPalette();
            }}
            aria-label="Open command palette"
            title="Search SKUs, suppliers, or actions (Ctrl+K)"
            className={`w-full flex items-center rounded-lg text-xs transition-colors cursor-pointer border ${
              isDark
                ? 'bg-white/[0.04] border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.07] text-[#94A3B8] hover:text-white'
                : 'bg-white border-[#E2E6EE] hover:border-[#CBD2DE] text-[#475569] hover:text-[#111318]'
            } ${isCompact ? 'justify-center p-2' : 'justify-between px-3 py-2'}`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Command
                className={`w-3.5 h-3.5 shrink-0 ${
                  isDark ? 'text-[#94A3B8]' : 'text-[#475569]'
                }`}
              />
              {!isCompact && <span className="truncate">Quick search...</span>}
            </span>
            {!isCompact && (
              <kbd
                className={`font-mono text-[10px] rounded px-1.5 py-0.5 leading-none shrink-0 border ${
                  isDark
                    ? 'text-[#CBD5E1] bg-white/[0.06] border-white/[0.1]'
                    : 'text-[#475569] bg-[#F8F9FB] border-[#E2E6EE]'
                }`}
              >
                ⌘K
              </kbd>
            )}
          </button>
        </div>

        {/* Primary Navigation */}
        <nav
          aria-label="Workspace navigation"
          className="flex-1 overflow-y-auto px-2.5 py-2 space-y-5"
        >
          {/* Overview */}
          <div>
            {!isCompact && (
              <div
                className={`px-2.5 pb-1.5 text-[11px] font-medium ${
                  isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
                }`}
              >
                Workspace
              </div>
            )}
            <button
              type="button"
              onClick={() => handleNavClick('overview')}
              title="Overview (G then O)"
              className={`w-full flex items-center rounded-lg text-[13px] transition-colors cursor-pointer ${
                isCompact ? 'justify-center p-2.5' : 'justify-between px-2.5 py-2'
              } ${
                activeView === 'overview'
                  ? isDark
                    ? 'bg-white/[0.1] text-white font-semibold border border-white/[0.1]'
                    : 'bg-white text-[#111318] font-semibold border border-[#E2E6EE]'
                  : isDark
                    ? 'text-[#CBD5E1] hover:bg-white/[0.05] hover:text-white border border-transparent'
                    : 'text-[#475569] hover:bg-[#E2E6EE]/60 hover:text-[#111318] border border-transparent'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                <IconOverviewLedger
                  onDark={isDark}
                  className="w-4 h-4 shrink-0"
                />
                {!isCompact && <span className="truncate">Overview</span>}
              </span>
              {!isCompact && queueCount > 0 && (
                <span
                  className={`tabular-nums text-[11px] shrink-0 font-medium ${
                    activeView === 'overview'
                      ? isDark
                        ? 'text-[#E2E6EE]'
                        : 'text-[#111318]'
                      : isDark
                        ? 'text-[#94A3B8]'
                        : 'text-[#64748B]'
                  }`}
                >
                  {queueCount}
                </span>
              )}
            </button>
          </div>

          {/* Core AP Overcharge Guard Workflow (4 Spotlighted Modules) */}
          <div>
            {!isCompact && (
              <div
                className={`px-2.5 pb-1.5 text-[11px] font-medium ${
                  isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
                }`}
              >
                AP Overcharge Guard
              </div>
            )}
            <div className="space-y-0.5">
              {coreStages.map((stage) => {
                const isActive = activeView === stage.id;
                const Icon = stage.Icon;
                const metricColor = isActive
                  ? isDark
                    ? 'text-[#5EEAD4] font-medium'
                    : 'text-[#0D6E66] font-medium'
                  : stage.tone === 'alert'
                    ? isDark
                      ? 'text-[#FDA4AF]'
                      : 'text-[#BE123C]'
                    : stage.tone === 'positive'
                      ? isDark
                        ? 'text-[#86EFAC]'
                        : 'text-[#15803D]'
                      : isDark
                        ? 'text-[#94A3B8]'
                        : 'text-[#64748B]';

                return (
                  <button
                    key={stage.id}
                    type="button"
                    data-testid={`sidebar-nav-${stage.id}`}
                    onClick={() => handleNavClick(stage.id)}
                    title={`${stage.label} · ${stage.metric} (${stage.shortcutHint})`}
                    className={`w-full flex items-center rounded-lg text-[13px] transition-colors cursor-pointer ${
                      isCompact ? 'justify-center p-2.5' : 'justify-between px-2.5 py-2'
                    } ${
                      isActive
                        ? isDark
                          ? 'bg-white/[0.1] text-white font-semibold border border-white/[0.1]'
                          : 'bg-white text-[#111318] font-semibold border border-[#E2E6EE]'
                        : isDark
                          ? 'text-[#CBD5E1] hover:bg-white/[0.05] hover:text-white border border-transparent'
                          : 'text-[#475569] hover:bg-[#E2E6EE]/60 hover:text-[#111318] border border-transparent'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <Icon
                        onDark={isDark}
                        className="w-4 h-4 shrink-0"
                      />
                      {!isCompact && <span className="truncate">{stage.label}</span>}
                    </span>

                    {!isCompact && (
                      <span
                        className={`tabular-nums text-[11px] whitespace-nowrap shrink-0 ${metricColor}`}
                      >
                        {stage.metric}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible Labs Drawer */}
          <div
            className={`pt-2.5 border-t ${
              isDark ? 'border-white/[0.08]' : 'border-[#E2E6EE]'
            }`}
          >
            {!isCompact ? (
              <button
                type="button"
                data-testid="sidebar-labs-toggle"
                aria-expanded={labsOpen}
                onClick={toggleLabsOpen}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                  isDark
                    ? 'text-[#94A3B8] hover:text-white hover:bg-white/[0.04]'
                    : 'text-[#64748B] hover:text-[#111318] hover:bg-[#E2E6EE]/50'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                  <span>Labs &amp; Extensions</span>
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                  <span>{labsStages.length}</span>
                  {labsOpen ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  )}
                </span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="sidebar-labs-toggle"
                aria-expanded={labsOpen}
                onClick={toggleLabsOpen}
                title="Labs & Extensions (Margins & Shopify, RFQ Leveler)"
                className={`w-full flex items-center justify-center p-2 rounded-lg transition-colors cursor-pointer ${
                  isDark
                    ? 'text-[#94A3B8] hover:text-white hover:bg-white/[0.05]'
                    : 'text-[#475569] hover:text-[#111318] hover:bg-[#E2E6EE]/60'
                }`}
              >
                <FlaskConical className="w-4 h-4" />
              </button>
            )}

            {labsOpen && (
              <div className="mt-1 space-y-0.5">
                {labsStages.map((stage) => {
                  const isActive = activeView === stage.id;
                  const Icon = stage.Icon;
                  const metricColor = isActive
                    ? isDark
                      ? 'text-[#5EEAD4] font-medium'
                      : 'text-[#0D6E66] font-medium'
                    : stage.tone === 'alert'
                      ? isDark
                        ? 'text-[#FDA4AF]'
                        : 'text-[#BE123C]'
                      : stage.tone === 'positive'
                        ? isDark
                          ? 'text-[#86EFAC]'
                          : 'text-[#15803D]'
                        : isDark
                          ? 'text-[#94A3B8]'
                          : 'text-[#64748B]';

                  return (
                    <button
                      key={stage.id}
                      type="button"
                      data-testid={`sidebar-nav-${stage.id}`}
                      onClick={() => handleNavClick(stage.id)}
                      title={`Labs · ${stage.label} · ${stage.metric} (${stage.shortcutHint})`}
                      className={`w-full flex items-center rounded-lg text-[13px] transition-colors cursor-pointer ${
                        isCompact ? 'justify-center p-2.5' : 'justify-between px-2.5 py-2'
                      } ${
                        isActive
                          ? isDark
                            ? 'bg-white/[0.1] text-white font-semibold border border-white/[0.1]'
                            : 'bg-white text-[#111318] font-semibold border border-[#E2E6EE]'
                          : isDark
                            ? 'text-[#CBD5E1] hover:bg-white/[0.05] hover:text-white border border-transparent'
                            : 'text-[#475569] hover:bg-[#E2E6EE]/60 hover:text-[#111318] border border-transparent'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <Icon
                          onDark={isDark}
                          className="w-4 h-4 shrink-0"
                        />
                        {!isCompact && <span className="truncate">{stage.label}</span>}
                      </span>

                      {!isCompact && (
                        <span
                          className={`tabular-nums text-[11px] whitespace-nowrap shrink-0 ${metricColor}`}
                        >
                          {stage.metric}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Organization & Governance */}
          <div
            className={`pt-2.5 border-t ${
              isDark ? 'border-white/[0.08]' : 'border-[#E2E6EE]'
            }`}
          >
            {!isCompact && (
              <div
                className={`px-2.5 pb-1.5 text-[11px] font-medium ${
                  isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
                }`}
              >
                Organization
              </div>
            )}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => handleNavClick('team')}
                title="Team & Approvals (G T)"
                className={`w-full flex items-center rounded-lg text-[13px] transition-colors cursor-pointer ${
                  isCompact ? 'justify-center p-2.5' : 'justify-between px-2.5 py-2'
                } ${
                  activeView === 'team'
                    ? isDark
                      ? 'bg-white/[0.1] text-white font-semibold border border-white/[0.1]'
                      : 'bg-white text-[#111318] font-semibold border border-[#E2E6EE]'
                    : isDark
                      ? 'text-[#CBD5E1] hover:bg-white/[0.05] hover:text-white border border-transparent'
                      : 'text-[#475569] hover:bg-[#E2E6EE]/60 hover:text-[#111318] border border-transparent'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <IconTeamGovernance onDark={isDark} className="w-4 h-4 shrink-0" />
                  {!isCompact && <span className="truncate">Team &amp; Approvals</span>}
                </span>
                {!isCompact && (
                  <span
                    className={`tabular-nums text-[11px] whitespace-nowrap shrink-0 ${
                      pendingApprovalCount > 0
                        ? isDark
                          ? 'text-[#FBBF24] font-medium'
                          : 'text-[#B45309] font-medium'
                        : isDark
                          ? 'text-[#94A3B8]'
                          : 'text-[#64748B]'
                    }`}
                  >
                    {pendingApprovalCount > 0
                      ? `${pendingApprovalCount} pending`
                      : `${teamSeatCount} ${teamSeatCount === 1 ? 'seat' : 'seats'}`}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleNavClick('billing')}
                title="Billing & Plans (G B)"
                className={`w-full flex items-center rounded-lg text-[13px] transition-colors cursor-pointer ${
                  isCompact ? 'justify-center p-2.5' : 'justify-between px-2.5 py-2'
                } ${
                  activeView === 'billing'
                    ? isDark
                      ? 'bg-white/[0.1] text-white font-semibold border border-white/[0.1]'
                      : 'bg-white text-[#111318] font-semibold border border-[#E2E6EE]'
                    : isDark
                      ? 'text-[#CBD5E1] hover:bg-white/[0.05] hover:text-white border border-transparent'
                      : 'text-[#475569] hover:bg-[#E2E6EE]/60 hover:text-[#111318] border border-transparent'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <IconBillingPlan onDark={isDark} className="w-4 h-4 shrink-0" />
                  {!isCompact && <span className="truncate">Billing &amp; Plans</span>}
                </span>
                {!isCompact && (
                  <span
                    className={`tabular-nums text-[11px] font-medium shrink-0 ${
                      activeView === 'billing'
                        ? isDark
                          ? 'text-[#5EEAD4]'
                          : 'text-[#0D6E66]'
                        : isDark
                          ? 'text-[#94A3B8]'
                          : 'text-[#64748B]'
                    }`}
                  >
                    {planName}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleNavClick('settings')}
                title="Settings & Integrations (G S)"
                className={`w-full flex items-center rounded-lg text-[13px] transition-colors cursor-pointer ${
                  isCompact ? 'justify-center p-2.5' : 'justify-between px-2.5 py-2'
                } ${
                  activeView === 'settings'
                    ? isDark
                      ? 'bg-white/[0.1] text-white font-semibold border border-white/[0.1]'
                      : 'bg-white text-[#111318] font-semibold border border-[#E2E6EE]'
                    : isDark
                      ? 'text-[#CBD5E1] hover:bg-white/[0.05] hover:text-white border border-transparent'
                      : 'text-[#475569] hover:bg-[#E2E6EE]/60 hover:text-[#111318] border border-transparent'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <IconSettingsHub onDark={isDark} className="w-4 h-4 shrink-0" />
                  {!isCompact && <span className="truncate">Settings &amp; Integrations</span>}
                </span>
              </button>
            </div>

            {/* Compact Two-Button Utility Row: Playbooks + Shortcuts */}
            {!isCompact ? (
              <div
                className={`grid grid-cols-2 gap-1.5 mt-3 pt-2.5 border-t border-dashed ${
                  isDark ? 'border-white/[0.08]' : 'border-[#E2E6EE]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleNavClick('guides')}
                  title="Procurement Playbooks & Guides"
                  className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                    activeView === 'guides'
                      ? isDark
                        ? 'bg-white/[0.12] text-white'
                        : 'bg-white text-[#111318] border border-[#E2E6EE]'
                      : isDark
                        ? 'bg-white/[0.03] text-[#94A3B8] hover:text-white hover:bg-white/[0.07]'
                        : 'bg-[#E2E6EE]/50 text-[#475569] hover:text-[#111318] hover:bg-[#E2E6EE]'
                  }`}
                >
                  <IconPlaybookGuide onDark={isDark} className="w-3.5 h-3.5 shrink-0" />
                  <span>Playbooks</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseMobile();
                    onOpenShortcuts();
                  }}
                  title="Keyboard Shortcuts (?)"
                  className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                    isDark
                      ? 'bg-white/[0.03] text-[#94A3B8] hover:text-white hover:bg-white/[0.07]'
                      : 'bg-[#E2E6EE]/50 text-[#475569] hover:text-[#111318] hover:bg-[#E2E6EE]'
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5 shrink-0" />
                  <span>Shortcuts</span>
                </button>
              </div>
            ) : (
              <div className="mt-1 space-y-0.5">
                <button
                  type="button"
                  onClick={() => handleNavClick('guides')}
                  title="Playbooks & Guides"
                  className={`w-full flex items-center justify-center p-2.5 rounded-lg transition-colors cursor-pointer ${
                    activeView === 'guides'
                      ? isDark
                        ? 'bg-white/[0.1] text-white'
                        : 'bg-white text-[#111318]'
                      : isDark
                        ? 'text-[#94A3B8] hover:text-white hover:bg-white/[0.05]'
                        : 'text-[#475569] hover:text-[#111318] hover:bg-[#E2E6EE]/60'
                  }`}
                >
                  <IconPlaybookGuide onDark={isDark} className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </nav>

        {/* Bottom Context, Rail Preference & Account Footer */}
        <div
          className={`border-t shrink-0 ${
            isDark
              ? 'border-white/[0.08] bg-[#111318]'
              : 'border-[#E2E6EE] bg-[#E9EDF3]/80'
          } ${isCompact ? 'p-2 space-y-2' : 'p-3.5 space-y-3'}`}
        >
          {!isCompact && (
            <div className="space-y-1 text-xs">
              <div
                className={`flex items-center justify-between gap-2 text-[11px] ${
                  isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
                }`}
              >
                <span>Active Supplier</span>
                <span
                  className={`font-mono ${
                    isDark ? 'text-[#CBD5E1]' : 'text-[#475569]'
                  }`}
                >
                  {activeCurrency}
                </span>
              </div>
              <div
                className={`font-medium truncate ${
                  isDark ? 'text-white' : 'text-[#111318]'
                }`}
                title={activeContextLabel}
              >
                {activeContextLabel}
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                <span
                  className={`inline-flex items-center gap-1.5 ${
                    user
                      ? cloudSyncStatus === 'error'
                        ? isDark
                          ? 'text-[#FDA4AF] font-medium'
                          : 'text-[#BE123C] font-medium'
                        : cloudSyncStatus === 'syncing'
                          ? isDark
                            ? 'text-[#5EEAD4] font-medium'
                            : 'text-[#0D6E66] font-medium'
                          : isDark
                            ? 'text-[#86EFAC] font-medium'
                            : 'text-[#15803D] font-medium'
                      : isDark
                        ? 'text-[#94A3B8]'
                        : 'text-[#475569]'
                  }`}
                >
                  {user ? (
                    <>
                      <Cloud className="w-3 h-3" />
                      {cloudSyncStatus === 'syncing'
                        ? 'Syncing cloud...'
                        : cloudSyncStatus === 'error'
                          ? 'Sync retry needed'
                          : 'Cloud synced'}
                    </>
                  ) : (
                    <>
                      <HardDrive className="w-3 h-3" />
                      {hasLocalChanges ? 'Saved in browser' : 'Sample preview'}
                    </>
                  )}
                </span>
                <div className="inline-flex items-center gap-2">
                  {!user && hasLocalChanges && (
                    <ConfirmActionButton
                      onConfirm={onResetDemoSession}
                      confirmLabel="Confirm Reset"
                      ariaLabel="Reset local demo workspace"
                      idleContent={
                        <span className="inline-flex items-center gap-1">
                          <RotateCcw className="w-3 h-3" />
                          Reset
                        </span>
                      }
                      idleClassName={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        isDark
                          ? 'text-[#94A3B8] hover:text-[#FDA4AF]'
                          : 'text-[#475569] hover:text-[#BE123C]'
                      }`}
                    />
                  )}
                  <button
                    type="button"
                    onClick={onToggleRailTheme}
                    aria-label={isDark ? 'Switch to light sidebar rail' : 'Switch to obsidian sidebar rail'}
                    title={isDark ? 'Switch to light sidebar' : 'Switch to dark obsidian sidebar'}
                    className={`p-1 rounded-md transition-colors cursor-pointer ${
                      isDark
                        ? 'text-[#94A3B8] hover:text-white hover:bg-white/[0.08]'
                        : 'text-[#475569] hover:text-[#111318] hover:bg-[#E2E6EE]'
                    }`}
                  >
                    {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {authReady &&
            (user ? (
              <div
                className={`flex items-center ${
                  isCompact ? 'justify-center' : 'justify-between gap-2'
                }`}
              >
                {!isCompact && (
                  <span
                    className={`text-xs font-medium truncate ${
                      isDark ? 'text-white' : 'text-[#111318]'
                    }`}
                    title={user.email ?? user.displayName ?? 'Signed in'}
                  >
                    {user.displayName || user.email}
                  </span>
                )}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void onSignOut()}
                  aria-label="Sign out"
                  title="Sign out"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-60 transition-colors ${
                    isDark
                      ? 'bg-white/[0.08] hover:bg-white/[0.14] text-white border border-white/[0.12]'
                      : 'rb-btn-secondary'
                  }`}
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {!isCompact && <span>Sign Out</span>}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void onSignIn()}
                aria-label="Sign in with Google"
                title="Sign in with Google for cloud sync"
                className={`w-full inline-flex items-center justify-center gap-2 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-60 transition-colors ${
                  isDark
                    ? 'bg-white/[0.08] hover:bg-white/[0.14] text-white border border-white/[0.12]'
                    : 'rb-btn-secondary'
                } ${isCompact ? 'px-2' : 'px-3'}`}
              >
                <LogIn
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isDark ? 'text-[#5EEAD4]' : 'text-[#475569]'
                  }`}
                />
                {!isCompact && <span>Sign in with Google</span>}
              </button>
            ))}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Persistent Collapsible Rail */}
      <aside
        className={`hidden lg:block print:hidden sticky top-0 h-screen shrink-0 border-r transition-[width] duration-200 ${
          isDark ? 'border-[#1E222B]' : 'border-[#E2E6EE]'
        } ${collapsed ? 'w-[68px]' : 'w-[248px]'}`}
      >
        {renderRailContent(false)}
      </aside>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden print:hidden flex bg-[#111318]/45 backdrop-blur-[2px]"
          onClick={onCloseMobile}
        >
          <div
            ref={mobileDrawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation menu"
            onClick={(e) => e.stopPropagation()}
            className="w-[276px] max-w-[85vw] h-full shadow-2xl"
          >
            {renderRailContent(true)}
          </div>
        </div>
      )}
    </>
  );
}
