import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, X } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ActionToastStack, type ActionToastItem } from './components/ActionToastStack';
import { DiffWorkspace } from './components/DiffWorkspace';
import { useFirebaseAuth } from './components/FirebaseProvider';
import { LandingFrontDoor } from './components/LandingFrontDoor';
import { OverviewWorkspace } from './components/OverviewWorkspace';
import { SummaryStrip } from './components/SummaryStrip';
import { TopContextBar } from './components/TopContextBar';
import { TrustLegalModal, type TrustLegalTab } from './components/TrustLegalModal';
import { UploadPanel } from './components/UploadPanel';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';

const ColumnMappingDrawer = lazy(() =>
  import('./components/ColumnMappingDrawer').then((m) => ({ default: m.ColumnMappingDrawer }))
);
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const ProWaitlistModal = lazy(() =>
  import('./components/ProWaitlistModal').then((m) => ({ default: m.ProWaitlistModal }))
);
const ExecutiveAuditBriefModal = lazy(() =>
  import('./components/ExecutiveAuditBriefModal').then((m) => ({
    default: m.ExecutiveAuditBriefModal,
  }))
);
const PushbackEmailModal = lazy(() =>
  import('./components/PushbackEmailModal').then((m) => ({ default: m.PushbackEmailModal }))
);
const RowInspectorDrawer = lazy(() =>
  import('./components/RowInspectorDrawer').then((m) => ({ default: m.RowInspectorDrawer }))
);
const SaveSnapshotModal = lazy(() =>
  import('./components/SaveSnapshotModal').then((m) => ({ default: m.SaveSnapshotModal }))
);
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal }))
);

const VendorWorkspace = lazy(() =>
  import('./components/VendorWorkspace').then((m) => ({ default: m.VendorWorkspace }))
);
const InvoiceGuardWorkspace = lazy(() =>
  import('./components/InvoiceGuardWorkspace').then((m) => ({
    default: m.InvoiceGuardWorkspace,
  }))
);
const RfqLevelingWorkspace = lazy(() =>
  import('./components/RfqLevelingWorkspace').then((m) => ({
    default: m.RfqLevelingWorkspace,
  }))
);
const MarginErpWorkspace = lazy(() =>
  import('./components/MarginErpWorkspace').then((m) => ({
    default: m.MarginErpWorkspace,
  }))
);
const DisputesWorkspace = lazy(() =>
  import('./components/DisputesWorkspace').then((m) => ({
    default: m.DisputesWorkspace,
  }))
);
const GuidesHubView = lazy(() =>
  import('./components/GuidesHubView').then((m) => ({
    default: m.GuidesHubView,
  }))
);
const SettingsIntegrationsWorkspace = lazy(() =>
  import('./components/SettingsIntegrationsWorkspace').then((m) => ({
    default: m.SettingsIntegrationsWorkspace,
  }))
);
const TeamApprovalsWorkspace = lazy(() =>
  import('./components/TeamApprovalsWorkspace').then((m) => ({
    default: m.TeamApprovalsWorkspace,
  }))
);
const BillingWorkspace = lazy(() =>
  import('./components/BillingWorkspace').then((m) => ({
    default: m.BillingWorkspace,
  }))
);
const GoogleImportModal = lazy(() =>
  import('./components/GoogleImportModal').then((m) => ({
    default: m.GoogleImportModal,
  }))
);
import {
  computePriceDiff,
  detectHeaderRow,
  generateDiffCsv,
  inferColumnMapping,
  normalizeSku,
} from './lib/diffEngine';
import { extractPdfWithAi, parseTabularPaste, parseUploadedFile } from './lib/fileParser';
import { auditInvoiceAgainstRateCard, type InvoiceAuditHistoryRecord, type InvoiceLineInput } from './lib/invoiceGuard';
import {
  applySkuCrosswalk,
  evaluateStoreMargins,
  type SkuCrosswalkEntry,
  type StoreProductRecord,
  type SupplierUnitCostLookup,
} from './lib/marginAndErp';
import {
  buildBaselineInvoiceForSnapshot,
  buildMarginContextFromDiff,
  buildRateCardSnapshotFromDiff,
  buildRfqFromDiff,
  buildSampleInvoiceForSnapshot,
  clearCompareSession,
  clearGuestWorkspace,
  LIVE_DIFF_RATECARD_ID,
  loadCompareSession,
  loadGuestWorkspace,
  resolveStoreProductsForContext,
  saveCompareSession,
  saveGuestWorkspace,
  type MarginContextPayload,
  type PersistedInvoiceDraft,
} from './lib/pipelineAdapters';
import {
  dispatchOutboundWebhook,
  fetchLiveFxRates,
  getOrCreateGuestInboundAlias,
  INITIAL_FX_STATE,
  isLegacySharedAlias,
  type LiveFxState,
  type OutboundWebhookDeliveryResult,
} from './lib/liveIntegrations';
import { exportDiffToGoogleSheet, sendGmailMessage } from './lib/googleWorkspace';
import {
  levelRfqQuotes,
  type RfqBasketRequirement,
  type RfqVendorQuote,
  type SavedRfqScenario,
} from './lib/rfqLeveling';
import { SAMPLE_DATASETS, type SampleDataset } from './lib/sampleData';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  SAMPLE_DISPUTES,
  SAMPLE_INVOICE_PAYLOAD,
  SAMPLE_RFQ_BASKET,
  SAMPLE_RFQ_QUOTES,
  SAMPLE_STORE_PRODUCTS,
  type DisputeRecord,
  type OutboundWebhookEventType,
  type WorkspaceSettingsRecord,
} from './lib/sampleSuiteData';
import { SAMPLE_VENDOR_BUNDLES } from './lib/sampleVendors';
import {
  anonymizeVendorSnapshotForBenchmark,
  type AnonymizedBenchmarkContribution,
  type BenchmarkRegion,
  type BenchmarkVertical,
} from './lib/benchmarkEngine';
import {
  buildGuidedQbo90DayAuditSample,
  buildQboVendorCreditPayload,
  normalizeQboBillsToSyncedQueue,
  type QboRawBill,
  type SyncedBillRecord,
} from './lib/quickbooksBridge';
import {
  contributeServerBenchmarks,
  createDisputeRecord,
  deleteDisputeRecord,
  listBenchmarkPoolByVertical,
  listUserDisputes,
  listUserSyncedBills,
  loadWorkspaceDrafts,
  loadWorkspaceSettings,
  publishBenchmarkContributions,
  purgeServerBenchmarks,
  purgeUserBenchmarkContributions,
  saveWorkspaceDrafts,
  saveWorkspaceSettings,
  updateDisputeApproval,
  updateDisputeNegotiation,
  updateDisputeVendorCredit,
  upsertSyncedBill,
} from './lib/suiteRepository';
import { fetchThirdPartyOAuthStatus } from './lib/thirdPartyOAuth';
import { findSeoGuideBySlug, SEO_GUIDE_PAGES, type SeoGuidePage } from './lib/seoGuides';
import type { ColumnMapping, DiffRow, FilterTab, ParsedFile } from './lib/types';
import {
  buildSkuPriceHistory,
  createSafeRecordId,
  extractSnapshotItemsFromFile,
  snapshotToParsedFile,
  sortSnapshotsChronologically,
  type CatalogSnapshotRecord,
  type SkuHistorySummary,
  type VendorRecord,
} from './lib/vendorHistory';
import {
  createVendor,
  deleteCatalogSnapshot,
  deleteAllUserCloudData,
  deleteVendorWorkspace,
  listUserVendors,
  loadVendorDetail,
  saveCatalogSnapshot,
  saveSkuVolume,
  saveVendorMapping,
  seedSampleVendorsToCloud,
  updateVendorProfile,
} from './lib/vendorRepository';
import { buildWorkspaceBackupBundle, parseWorkspaceBackupJson } from './lib/workspaceBackup';
import { getPlanDefinition, type BillingCadence, type PlanTierId } from './lib/billingPlans';
import {
  appendOrgAuditLog,
  claimOrgInviteByEmail,
  inviteOrgMemberRecord,
  listUserOrgMemberships,
  loadOrganizationById,
  loadOrCreateOrganizationWorkspace,
  removeOrgMemberRecord,
  updateOrganizationPlan,
  updateOrganizationPolicy,
  updateOrgMemberRoleRecord,
} from './lib/orgRepository';
import {
  canApproveSpecificDispute,
  createDefaultOrganization,
  createSampleTeamMembersAndLogs,
  ROLE_META,
  type AuditLogActionType,
  type AuditLogEntry,
  type OrganizationRecord,
  type OrgMemberRecord,
  type OrgMembershipSummary,
  type OrgRole,
} from './lib/teamGovernance';
import {
  buildActionQueue,
  buildCommandPaletteEntries,
  computeExecutiveVerdict,
  type ActionQueueItem,
  type CommandPaletteEntry,
  type WorkbenchView,
} from './lib/workbenchMetrics';

const GUEST_ORG_STORAGE_KEY = 'ratebook_org_guest_v1';

interface PersistedGuestOrg {
  organization: OrganizationRecord;
  members: OrgMemberRecord[];
  auditLogs: AuditLogEntry[];
}

function loadGuestOrgState(): PersistedGuestOrg | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(GUEST_ORG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedGuestOrg>;
    if (!parsed.organization || !Array.isArray(parsed.members) || !Array.isArray(parsed.auditLogs)) {
      return null;
    }
    return parsed as PersistedGuestOrg;
  } catch {
    return null;
  }
}

function saveGuestOrgState(payload: PersistedGuestOrg): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GUEST_ORG_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

function clearGuestOrgState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(GUEST_ORG_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

const SIGNED_IN_TIER_PREVIEW_PREFIX = 'ratebook_tier_preview_v1_';

function loadSignedInTierPreview(uid: string): {
  planTier: PlanTierId;
  billingCadence: BillingCadence;
  billingStatus: OrganizationRecord['billingStatus'];
} | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`${SIGNED_IN_TIER_PREVIEW_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      planTier?: PlanTierId;
      billingCadence?: BillingCadence;
      billingStatus?: OrganizationRecord['billingStatus'];
    };
    if (!parsed.planTier || !parsed.billingCadence) return null;
    return {
      planTier: parsed.planTier,
      billingCadence: parsed.billingCadence,
      billingStatus: parsed.billingStatus ?? 'active',
    };
  } catch {
    return null;
  }
}

function saveSignedInTierPreview(
  uid: string,
  patch: {
    planTier: PlanTierId;
    billingCadence: BillingCadence;
    billingStatus: OrganizationRecord['billingStatus'];
  }
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(`${SIGNED_IN_TIER_PREVIEW_PREFIX}${uid}`, JSON.stringify(patch));
  } catch {
    // Ignore storage errors
  }
}

function clearSignedInTierPreview(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.removeItem(`${SIGNED_IN_TIER_PREVIEW_PREFIX}${uid}`);
  } catch {
    // Ignore storage errors
  }
}

const EMPTY_MAPPING: ColumnMapping = {
  sku: null,
  name: null,
  price: null,
  packQty: null,
  unit: null,
  currency: null,
};

function buildInitialDemoState() {
  const vendors = SAMPLE_VENDOR_BUNDLES.map((b) => ({ ...b.vendor }));
  const snapshotsByVendor: Record<string, CatalogSnapshotRecord[]> = {};
  const volumesByVendor: Record<string, Record<string, number>> = {};
  for (const b of SAMPLE_VENDOR_BUNDLES) {
    snapshotsByVendor[b.vendor.id] = b.snapshots.map((s) => ({ ...s }));
    volumesByVendor[b.vendor.id] = { ...b.defaultVolumes };
  }
  return { vendors, snapshotsByVendor, volumesByVendor };
}

function computeDefaultMapping(
  file: ParsedFile | null,
  preferredMapping?: ColumnMapping | null
): ColumnMapping {
  if (!file) return { ...EMPTY_MAPPING };
  const sheet = file.sheets[file.activeSheetIndex];
  if (!sheet || sheet.rows.length === 0) return { ...EMPTY_MAPPING };
  const headers = sheet.rows[file.headerRowIndex] ?? [];
  const dataSample = sheet.rows.slice(file.headerRowIndex + 1, file.headerRowIndex + 16);
  const inferred = inferColumnMapping(headers, dataSample);

  // Use remembered vendor column mapping if its price column exists within current column bounds
  if (
    preferredMapping &&
    preferredMapping.price !== null &&
    preferredMapping.price < headers.length &&
    inferred.price === null
  ) {
    return {
      sku: preferredMapping.sku !== null && preferredMapping.sku < headers.length ? preferredMapping.sku : inferred.sku,
      name: preferredMapping.name !== null && preferredMapping.name < headers.length ? preferredMapping.name : inferred.name,
      price: preferredMapping.price,
      packQty:
        preferredMapping.packQty !== null && preferredMapping.packQty < headers.length
          ? preferredMapping.packQty
          : inferred.packQty,
      unit: preferredMapping.unit !== null && preferredMapping.unit < headers.length ? preferredMapping.unit : inferred.unit,
      currency:
        preferredMapping.currency !== null && preferredMapping.currency < headers.length
          ? preferredMapping.currency
          : inferred.currency,
    };
  }
  return inferred;
}

const DEFAULT_META_TITLE = 'RateBook – Supplier Price List Diff & Shrinkflation Detector';
const DEFAULT_META_DESC =
  'Compare old and new supplier price lists in PDF, Excel, or CSV instantly with no login. Catch hidden price hikes, pack-size shrinkflation, and SKU drift.';

function parseInitialUrlParams(): { view: WorkbenchView; guideSlug: string | null } {
  if (typeof window === 'undefined') return { view: 'overview', guideSlug: null };
  const params = new URLSearchParams(window.location.search);
  const rawView = params.get('view');
  const rawGuide = params.get('guide');
  const validViews: WorkbenchView[] = [
    'overview',
    'compare',
    'vendors',
    'invoices',
    'rfq',
    'margins',
    'disputes',
    'team',
    'billing',
    'guides',
    'settings',
  ];
  if (rawGuide) {
    return { view: 'guides', guideSlug: findSeoGuideBySlug(rawGuide).slug };
  }
  const view = validViews.includes(rawView as WorkbenchView)
    ? (rawView as WorkbenchView)
    : 'overview';
  return { view, guideSlug: SEO_GUIDE_PAGES[0].slug };
}

function resolveGuestWorkspaceSettings(
  saved?: Partial<WorkspaceSettingsRecord> | null
): WorkspaceSettingsRecord {
  const merged: WorkspaceSettingsRecord = saved
    ? { ...DEFAULT_WORKSPACE_SETTINGS, ...saved }
    : { ...DEFAULT_WORKSPACE_SETTINGS };
  if (isLegacySharedAlias(merged.inboundAlias)) {
    return { ...merged, inboundAlias: getOrCreateGuestInboundAlias() };
  }
  return merged;
}

export default function App() {
  const {
    user,
    authReady,
    authBusy,
    authError,
    signInWithGoogle,
    signOutUser,
    clearAuthError,
    workspaceToken,
    workspaceConnected,
    workspaceBusy,
    workspaceError,
    connectGoogleWorkspace,
    disconnectGoogleWorkspace,
  } = useFirebaseAuth();

  const initialRoute = useMemo(() => parseInitialUrlParams(), []);
  const [activeView, setActiveView] = useState<WorkbenchView>(initialRoute.view);
  const [selectedGuideSlug, setSelectedGuideSlug] = useState<string>(
    initialRoute.guideSlug ?? SEO_GUIDE_PAGES[0].slug
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [trustLegalTab, setTrustLegalTab] = useState<TrustLegalTab | null>(null);
  const [dismissedLanding, setDismissedLanding] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const params = new URLSearchParams(window.location.search);
    if (
      params.get('autostart') === '1' ||
      params.has('view') ||
      params.has('guide') ||
      params.has('checkout')
    ) {
      return true;
    }
    return Boolean(loadGuestWorkspace() || loadCompareSession());
  });
  const [railTheme, setRailTheme] = useState<'obsidian' | 'light'>(() => {
    if (typeof window === 'undefined') return 'obsidian';
    const saved = window.localStorage.getItem('ratebook_rail_theme');
    return saved === 'light' ? 'light' : 'obsidian';
  });
  const [toasts, setToasts] = useState<ActionToastItem[]>([]);
  const chordPrefixRef = useRef<{ key: string; ts: number } | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ActionToastItem, 'id'>) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4600);
    },
    []
  );

  const handleToggleRailTheme = useCallback(() => {
    setRailTheme((prev) => {
      const next = prev === 'obsidian' ? 'light' : 'obsidian';
      try {
        window.localStorage.setItem('ratebook_rail_theme', next);
      } catch {
        // Ignore storage restrictions
      }
      pushToast({
        tone: 'info',
        title: next === 'obsidian' ? 'Obsidian sidebar active' : 'Daylight sidebar active',
        detail: 'Display preference saved locally for this browser.',
      });
      return next;
    });
  }, [pushToast]);

  // Global power-user keyboard shortcuts: Cmd/Ctrl+K, ?, and G + O/1-6 chords
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTextEntry =
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          (target.tagName === 'INPUT' &&
            !['checkbox', 'radio', 'button', 'range'].includes(
              (target as HTMLInputElement).type
            )));
      if (isTextEntry) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '?') {
        e.preventDefault();
        setCommandPaletteOpen(false);
        setShortcutsOpen((prev) => !prev);
        return;
      }

      const lower = e.key.toLowerCase();
      const now = Date.now();
      if (lower === 'g') {
        chordPrefixRef.current = { key: 'g', ts: now };
        return;
      }

      if (chordPrefixRef.current && chordPrefixRef.current.key === 'g' && now - chordPrefixRef.current.ts < 900) {
        chordPrefixRef.current = null;
        const chordMap: Record<string, WorkbenchView> = {
          o: 'overview',
          '1': 'compare',
          '2': 'vendors',
          '3': 'invoices',
          '4': 'rfq',
          '5': 'margins',
          '6': 'disputes',
          t: 'team',
          b: 'billing',
          s: 'settings',
        };
        const dest = chordMap[lower];
        if (dest) {
          e.preventDefault();
          setActiveView(dest);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Compare Workspace State
  const [oldFile, setOldFile] = useState<ParsedFile | null>(null);
  const [newFile, setNewFile] = useState<ParsedFile | null>(null);
  const [oldMapping, setOldMapping] = useState<ColumnMapping>({ ...EMPTY_MAPPING });
  const [newMapping, setNewMapping] = useState<ColumnMapping>({ ...EMPTY_MAPPING });
  const [activeCompareVendorId, setActiveCompareVendorId] = useState<string | null>(null);

  const [parsingSide, setParsingSide] = useState<'old' | 'new' | null>(null);
  const [aiExtractingSide, setAiExtractingSide] = useState<'old' | 'new' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<FilterTab>('all_changes');
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [standaloneSkuInspect, setStandaloneSkuInspect] = useState<{
    vendorId: string;
    normalizedSku: string;
  } | null>(null);
  const [localMonthlyQtyMap, setLocalMonthlyQtyMap] = useState<Record<string, number>>({});

  const [confirmedFuzzyMatches, setConfirmedFuzzyMatches] = useState<Record<string, string>>({});
  const [dismissedFuzzyPairs, setDismissedFuzzyPairs] = useState<string[]>([]);

  const [mappingDrawerOpen, setMappingDrawerOpen] = useState(false);
  const [auditBriefOpen, setAuditBriefOpen] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailSelectedIds, setEmailSelectedIds] = useState<string[] | null>(null);
  const [proModalOpen, setProModalOpen] = useState(false);
  const [proDefaultFeature, setProDefaultFeature] = useState<string | undefined>(undefined);
  const [proInitialTab, setProInitialTab] = useState<'plans' | 'sovereignty'>('plans');
  const [saveModalMode, setSaveModalMode] = useState<'create_vendor_only' | 'save_catalog' | null>(
    null
  );

  const [visibleDiffRowIds, setVisibleDiffRowIds] = useState<string[] | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>(
    'idle'
  );
  const hydratedCloudUidRef = useRef<string | null>(null);
  const lastSavedCloudDraftSigRef = useRef<string>('');

  // Hydrate guest workspace from localStorage (survives page reloads when signed out)
  const initialDemo = useMemo(() => buildInitialDemoState(), []);
  const defaultInvoiceDraft: PersistedInvoiceDraft = useMemo(
    () => ({
      vendorId: SAMPLE_INVOICE_PAYLOAD.vendorId,
      rateCardId: 'snap_ns_2026_q3',
      invoiceNumber: SAMPLE_INVOICE_PAYLOAD.invoiceNumber,
      invoiceDate: SAMPLE_INVOICE_PAYLOAD.invoiceDate,
      lines: SAMPLE_INVOICE_PAYLOAD.lines.map((l) => ({ ...l })),
    }),
    []
  );
  const initialGuestSettings = useMemo(() => resolveGuestWorkspaceSettings(), []);
  const initialDemoSignature = useMemo(
    () =>
      JSON.stringify({
        vendors: initialDemo.vendors,
        selectedVendorId: initialDemo.vendors[0]?.id ?? null,
        snapshotsByVendor: initialDemo.snapshotsByVendor,
        volumesByVendor: initialDemo.volumesByVendor,
        disputes: SAMPLE_DISPUTES,
        workspaceSettings: initialGuestSettings,
        rfqBasket: SAMPLE_RFQ_BASKET,
        rfqQuotes: SAMPLE_RFQ_QUOTES,
        rfqSourceLabel: null,
        storeProductsByContext: { default: SAMPLE_STORE_PRODUCTS },
        invoiceDraft: defaultInvoiceDraft,
        savedRfqScenarios: [],
        skuCrosswalk: [],
        invoiceAuditHistory: [],
      }),
    [initialDemo, defaultInvoiceDraft, initialGuestSettings]
  );
  const savedGuest = useMemo(() => loadGuestWorkspace(), []);
  const initialClean = Boolean(savedGuest?.cleanWorkspace);
  const [isCleanWorkspace, setIsCleanWorkspace] = useState<boolean>(initialClean);
  const [hasLocalChanges, setHasLocalChanges] = useState<boolean>(Boolean(savedGuest));

  const [vendors, setVendors] = useState<VendorRecord[]>(
    initialClean
      ? savedGuest?.vendors ?? []
      : savedGuest?.vendors && savedGuest.vendors.length > 0
        ? savedGuest.vendors
        : initialDemo.vendors
  );
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(
    initialClean
      ? savedGuest?.selectedVendorId ?? null
      : savedGuest?.selectedVendorId ?? initialDemo.vendors[0]?.id ?? null
  );
  const [snapshotsByVendor, setSnapshotsByVendor] = useState<
    Record<string, CatalogSnapshotRecord[]>
  >(
    initialClean
      ? savedGuest?.snapshotsByVendor ?? {}
      : savedGuest?.snapshotsByVendor && Object.keys(savedGuest.snapshotsByVendor).length > 0
        ? savedGuest.snapshotsByVendor
        : initialDemo.snapshotsByVendor
  );
  const [volumesByVendor, setVolumesByVendor] = useState<Record<string, Record<string, number>>>(
    initialClean
      ? savedGuest?.volumesByVendor ?? {}
      : savedGuest?.volumesByVendor && Object.keys(savedGuest.volumesByVendor).length > 0
        ? savedGuest.volumesByVendor
        : initialDemo.volumesByVendor
  );
  const [loadedCloudVendorIds, setLoadedCloudVendorIds] = useState<Record<string, boolean>>({});
  const [loadingVendors, setLoadingVendors] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [seedingSamples, setSeedingSamples] = useState(false);

  // Full Suite State (Disputes, Settings, Invoices, RFQ, Margins — all lifted so tab switches preserve work)
  const [disputes, setDisputes] = useState<DisputeRecord[]>(
    initialClean
      ? savedGuest?.disputes ?? []
      : savedGuest?.disputes
        ? savedGuest.disputes
        : SAMPLE_DISPUTES
  );
  const [highlightedDisputeId, setHighlightedDisputeId] = useState<string | null>(null);
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettingsRecord>(() =>
    resolveGuestWorkspaceSettings(savedGuest?.workspaceSettings)
  );
  const [webhookDeliveries, setWebhookDeliveries] = useState<OutboundWebhookDeliveryResult[]>([]);
  const [googleImportModalState, setGoogleImportModalState] = useState<{
    title: string;
    onFilePicked: (file: File) => void;
  } | null>(null);

  // Organization, Team RBAC & Subscription State (Priority 3)
  const initialOrgSeed = useMemo(() => {
    const savedOrg = loadGuestOrgState();
    if (savedOrg) return savedOrg;
    if (initialClean) {
      return createDefaultOrganization({
        ownerId: 'local_owner',
        ownerEmail: 'owner@ratebook.app',
        ownerName: 'Workspace Owner',
      });
    }
    return createSampleTeamMembersAndLogs({
      ownerId: 'local_owner',
      ownerEmail: 'owner@ratebook.app',
      ownerName: 'Workspace Owner',
    });
  }, [initialClean]);

  const [organization, setOrganization] = useState<OrganizationRecord>(initialOrgSeed.organization);
  const [orgMembers, setOrgMembers] = useState<OrgMemberRecord[]>(initialOrgSeed.members);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(initialOrgSeed.auditLogs);
  const [activeRole, setActiveRole] = useState<OrgRole>('owner');
  const [userMemberships, setUserMemberships] = useState<OrgMembershipSummary[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);

  const isSharedWorkspace = Boolean(
    user?.uid && organization && organization.ownerId !== user.uid
  );

  // Lifted Invoice Audit State (persisted for both guests and signed-in accounts)
  const [invoiceVendorId, setInvoiceVendorId] = useState<string>(
    initialClean
      ? savedGuest?.invoiceDraft?.vendorId ?? ''
      : savedGuest?.invoiceDraft?.vendorId || SAMPLE_INVOICE_PAYLOAD.vendorId
  );
  const [invoiceRateCardId, setInvoiceRateCardId] = useState<string>(
    initialClean
      ? savedGuest?.invoiceDraft?.rateCardId ?? ''
      : savedGuest?.invoiceDraft?.rateCardId || 'snap_ns_2026_q3'
  );
  const [invoiceNumber, setInvoiceNumber] = useState<string>(
    initialClean
      ? savedGuest?.invoiceDraft?.invoiceNumber ?? ''
      : savedGuest?.invoiceDraft?.invoiceNumber || SAMPLE_INVOICE_PAYLOAD.invoiceNumber
  );
  const [invoiceDate, setInvoiceDate] = useState<string>(
    initialClean
      ? savedGuest?.invoiceDraft?.invoiceDate ?? ''
      : savedGuest?.invoiceDraft?.invoiceDate || SAMPLE_INVOICE_PAYLOAD.invoiceDate
  );
  const [invoiceLines, setInvoiceLines] = useState<InvoiceLineInput[]>(
    initialClean
      ? (savedGuest?.invoiceDraft?.lines ?? []).map((l) => ({ ...l }))
      : savedGuest?.invoiceDraft?.lines && savedGuest.invoiceDraft.lines.length > 0
        ? savedGuest.invoiceDraft.lines.map((l) => ({ ...l }))
        : SAMPLE_INVOICE_PAYLOAD.lines.map((l) => ({ ...l }))
  );

  // Lifted RFQ Leveling State
  const [rfqBasket, setRfqBasket] = useState<RfqBasketRequirement[]>(
    initialClean
      ? savedGuest?.rfqBasket ?? []
      : savedGuest?.rfqBasket && savedGuest.rfqBasket.length > 0
        ? savedGuest.rfqBasket
        : SAMPLE_RFQ_BASKET
  );
  const [rfqQuotes, setRfqQuotes] = useState<RfqVendorQuote[]>(
    initialClean
      ? savedGuest?.rfqQuotes ?? []
      : savedGuest?.rfqQuotes && savedGuest.rfqQuotes.length > 0
        ? savedGuest.rfqQuotes
        : SAMPLE_RFQ_QUOTES
  );
  const [rfqSourceLabel, setRfqSourceLabel] = useState<string | null>(
    savedGuest?.rfqSourceLabel ?? null
  );

  // Lifted Margins & Store Products State
  const [marginSourcePreference, setMarginSourcePreference] = useState<'live_diff' | 'vendor_history'>(
    'vendor_history'
  );
  const [storeProductsByContext, setStoreProductsByContext] = useState<
    Record<string, StoreProductRecord[]>
  >(() => {
    if (initialClean) {
      return savedGuest?.storeProductsByContext &&
        Object.keys(savedGuest.storeProductsByContext).length > 0
        ? savedGuest.storeProductsByContext
        : { default: [] };
    }
    if (
      savedGuest?.storeProductsByContext &&
      Object.keys(savedGuest.storeProductsByContext).length > 0
    ) {
      return savedGuest.storeProductsByContext;
    }
    if (savedGuest?.storeProducts && savedGuest.storeProducts.length > 0) {
      return { default: savedGuest.storeProducts };
    }
    return { default: SAMPLE_STORE_PRODUCTS };
  });

  // Additional lifted state for RFQ Scenarios, SKU Crosswalk, and Audit History
  const [savedRfqScenarios, setSavedRfqScenarios] = useState<SavedRfqScenario[]>(
    savedGuest?.savedRfqScenarios ?? []
  );
  const [skuCrosswalk, setSkuCrosswalk] = useState<SkuCrosswalkEntry[]>(
    savedGuest?.skuCrosswalk ?? []
  );
  const [invoiceAuditHistory, setInvoiceAuditHistory] = useState<InvoiceAuditHistoryRecord[]>(
    savedGuest?.invoiceAuditHistory ?? []
  );
  const [normalizeDiffCurrency, setNormalizeDiffCurrency] = useState<string>('');

  // QuickBooks Online 90-Day Synced Bills & Opt-In Peer Benchmarks
  const [syncedBills, setSyncedBills] = useState<SyncedBillRecord[]>([]);
  const [qboConnected, setQboConnected] = useState<boolean>(false);
  const [qboSyncing, setQboSyncing] = useState<boolean>(false);
  const [qboSyncNotice, setQboSyncNotice] = useState<string | null>(null);
  const [benchmarkPool, setBenchmarkPool] = useState<AnonymizedBenchmarkContribution[]>([]);
  const [benchmarkBusy, setBenchmarkBusy] = useState<boolean>(false);

  // Check third-party OAuth connector session status on mount
  useEffect(() => {
    let active = true;
    void fetchThirdPartyOAuthStatus()
      .then((res) => {
        if (!active) return;
        const qbo = res.providers.find((s) => s.provider === 'quickbooks');
        setQboConnected(Boolean(qbo?.connected));
      })
      .catch(() => {
        // Non-blocking connector status probe
      });
    return () => {
      active = false;
    };
  }, []);

  // Live ECB FX Feed (Frankfurter API via /api/fx-rates)
  const [fxState, setFxState] = useState<LiveFxState>(INITIAL_FX_STATE);
  const [fxRefreshing, setFxRefreshing] = useState(false);

  const handleRefreshFx = useCallback(async () => {
    setFxRefreshing(true);
    try {
      const latest = await fetchLiveFxRates(true);
      setFxState(latest);
    } catch {
      // Keep current rates silently if upstream ECB feed is temporarily unreachable
    } finally {
      setFxRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchLiveFxRates(false)
      .then((latest) => {
        if (!cancelled) setFxState(latest);
      })
      .catch(() => {
        // Fallback reference FX already initialized
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const uid = user?.uid ?? null;
  const isAuthenticated = Boolean(user);

  // Show Stripe Checkout callback confirmation once if returning from Stripe Checkout
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const checkoutState = params.get('checkout');
    const returnedTier = params.get('tier');
    if (checkoutState === 'success') {
      pushToast({
        tone: 'success',
        title: `Stripe Checkout complete${returnedTier ? ` (${returnedTier.toUpperCase()})` : ''}`,
        detail: 'Your subscription confirmation will sync via verified webhook.',
      });
      params.delete('checkout');
      params.delete('tier');
      const qs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    } else if (checkoutState === 'canceled') {
      pushToast({
        tone: 'info',
        title: 'Checkout canceled',
        detail: 'No charges were made. Your current plan remains active.',
      });
      params.delete('checkout');
      const qs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    }
  }, [pushToast]);

  // Sync vendors, disputes, settings & drafts when Auth state settles
  useEffect(() => {
    if (!authReady) return;
    if (!uid) {
      hydratedCloudUidRef.current = null;
      lastSavedCloudDraftSigRef.current = '';
      setCloudSyncStatus('idle');
      const persisted = loadGuestWorkspace();
      const isClean = Boolean(persisted?.cleanWorkspace);
      setIsCleanWorkspace(isClean);
      const demo = buildInitialDemoState();
      setVendors(
        isClean
          ? persisted?.vendors ?? []
          : persisted?.vendors && persisted.vendors.length > 0
            ? persisted.vendors
            : demo.vendors
      );
      setSnapshotsByVendor(
        isClean
          ? persisted?.snapshotsByVendor ?? {}
          : persisted?.snapshotsByVendor && Object.keys(persisted.snapshotsByVendor).length > 0
            ? persisted.snapshotsByVendor
            : demo.snapshotsByVendor
      );
      setVolumesByVendor(
        isClean
          ? persisted?.volumesByVendor ?? {}
          : persisted?.volumesByVendor && Object.keys(persisted.volumesByVendor).length > 0
            ? persisted.volumesByVendor
            : demo.volumesByVendor
      );
      setSelectedVendorId(
        isClean
          ? persisted?.selectedVendorId ?? null
          : persisted?.selectedVendorId ?? demo.vendors[0]?.id ?? null
      );
      setLoadedCloudVendorIds({});
      setDisputes(
        isClean ? persisted?.disputes ?? [] : persisted?.disputes ? persisted.disputes : SAMPLE_DISPUTES
      );
      setWorkspaceSettings(resolveGuestWorkspaceSettings(persisted?.workspaceSettings));
      setRfqBasket(
        isClean
          ? persisted?.rfqBasket ?? []
          : persisted?.rfqBasket && persisted.rfqBasket.length > 0
            ? persisted.rfqBasket
            : SAMPLE_RFQ_BASKET
      );
      setRfqQuotes(
        isClean
          ? persisted?.rfqQuotes ?? []
          : persisted?.rfqQuotes && persisted.rfqQuotes.length > 0
            ? persisted.rfqQuotes
            : SAMPLE_RFQ_QUOTES
      );
      setRfqSourceLabel(persisted?.rfqSourceLabel ?? null);
      setStoreProductsByContext(
        isClean
          ? persisted?.storeProductsByContext &&
            Object.keys(persisted.storeProductsByContext).length > 0
            ? persisted.storeProductsByContext
            : { default: [] }
          : persisted?.storeProductsByContext &&
              Object.keys(persisted.storeProductsByContext).length > 0
            ? persisted.storeProductsByContext
            : persisted?.storeProducts && persisted.storeProducts.length > 0
              ? { default: persisted.storeProducts }
              : { default: SAMPLE_STORE_PRODUCTS }
      );
      setMarginSourcePreference('vendor_history');
      setInvoiceVendorId(
        isClean
          ? persisted?.invoiceDraft?.vendorId ?? ''
          : persisted?.invoiceDraft?.vendorId || SAMPLE_INVOICE_PAYLOAD.vendorId
      );
      setInvoiceRateCardId(
        isClean
          ? persisted?.invoiceDraft?.rateCardId ?? ''
          : persisted?.invoiceDraft?.rateCardId || 'snap_ns_2026_q3'
      );
      setInvoiceNumber(
        isClean
          ? persisted?.invoiceDraft?.invoiceNumber ?? ''
          : persisted?.invoiceDraft?.invoiceNumber || SAMPLE_INVOICE_PAYLOAD.invoiceNumber
      );
      setInvoiceDate(
        isClean
          ? persisted?.invoiceDraft?.invoiceDate ?? ''
          : persisted?.invoiceDraft?.invoiceDate || SAMPLE_INVOICE_PAYLOAD.invoiceDate
      );
      setInvoiceLines(
        isClean
          ? (persisted?.invoiceDraft?.lines ?? []).map((l) => ({ ...l }))
          : persisted?.invoiceDraft?.lines && persisted.invoiceDraft.lines.length > 0
            ? persisted.invoiceDraft.lines.map((l) => ({ ...l }))
            : SAMPLE_INVOICE_PAYLOAD.lines.map((l) => ({ ...l }))
      );
      setSavedRfqScenarios(persisted?.savedRfqScenarios ?? []);
      setSkuCrosswalk(persisted?.skuCrosswalk ?? []);
      setInvoiceAuditHistory(persisted?.invoiceAuditHistory ?? []);
      const savedCompare = loadCompareSession();
      setActiveCompareVendorId(savedCompare?.activeCompareVendorId ?? null);
      setOldFile(savedCompare?.oldFile ?? null);
      setNewFile(savedCompare?.newFile ?? null);
      setOldMapping(savedCompare?.oldMapping ?? { ...EMPTY_MAPPING });
      setNewMapping(savedCompare?.newMapping ?? { ...EMPTY_MAPPING });
      setSelectedRowId(null);
      setStandaloneSkuInspect(null);
      setLocalMonthlyQtyMap({});
      setConfirmedFuzzyMatches(savedCompare?.confirmedFuzzyMatches ?? {});
      setDismissedFuzzyPairs(savedCompare?.dismissedFuzzyPairs ?? []);
      if (typeof savedCompare?.normalizeDiffCurrency === 'string') {
        setNormalizeDiffCurrency(savedCompare.normalizeDiffCurrency);
      }
      setHasLocalChanges(Boolean(persisted));
      const persistedOrg = loadGuestOrgState();
      if (persistedOrg) {
        setOrganization(persistedOrg.organization);
        setOrgMembers(persistedOrg.members);
        setAuditLogs(persistedOrg.auditLogs);
      } else {
        const seeded = isClean
          ? createDefaultOrganization({
              ownerId: 'local_owner',
              ownerEmail: 'owner@ratebook.app',
              ownerName: 'Workspace Owner',
            })
          : createSampleTeamMembersAndLogs({
              ownerId: 'local_owner',
              ownerEmail: 'owner@ratebook.app',
              ownerName: 'Workspace Owner',
            });
        setOrganization(seeded.organization);
        setOrgMembers(seeded.members);
        setAuditLogs(seeded.auditLogs);
      }
      setLoadingVendors(false);
      return;
    }

    let cancelled = false;
    hydratedCloudUidRef.current = null;
    setLoadingVendors(true);
    setCloudSyncStatus('syncing');
    setErrorMessage(null);
    void Promise.all([
      listUserVendors(uid),
      listUserDisputes(uid),
      loadWorkspaceSettings(uid),
      loadWorkspaceDrafts(uid),
      loadOrCreateOrganizationWorkspace({
        uid,
        email: user?.email ?? 'owner@ratebook.app',
        displayName: user?.displayName ?? user?.email?.split('@')[0] ?? 'Workspace Owner',
      }),
      listUserOrgMemberships(uid),
    ])
      .then(([cloudVendors, cloudDisputes, cloudSettings, cloudDrafts, cloudOrg, cloudMemberships]) => {
        if (cancelled) return;
        setVendors(cloudVendors);
        setSnapshotsByVendor({});
        setVolumesByVendor({});
        setLoadedCloudVendorIds({});
        setSelectedVendorId((prev) =>
          prev && cloudVendors.some((v) => v.id === prev) ? prev : cloudVendors[0]?.id ?? null
        );
        setDisputes(cloudDisputes);
        setWorkspaceSettings(cloudSettings);
        setUserMemberships(cloudMemberships);
        setActiveOrgId(cloudOrg.organization.id);
        const savedPreview =
          cloudOrg.organization.planTier === 'free' ? loadSignedInTierPreview(uid) : null;
        setOrganization(
          savedPreview
            ? {
                ...cloudOrg.organization,
                planTier: savedPreview.planTier,
                billingCadence: savedPreview.billingCadence,
                billingStatus: savedPreview.billingStatus,
              }
            : cloudOrg.organization
        );
        setOrgMembers(cloudOrg.members);
        setAuditLogs(cloudOrg.auditLogs);

        const nextBasket =
          cloudDrafts && cloudDrafts.rfqBasket.length > 0 ? cloudDrafts.rfqBasket : SAMPLE_RFQ_BASKET;
        const nextQuotes =
          cloudDrafts && cloudDrafts.rfqQuotes.length > 0 ? cloudDrafts.rfqQuotes : SAMPLE_RFQ_QUOTES;
        const nextSourceLabel = cloudDrafts ? cloudDrafts.rfqSourceLabel : null;
        const nextStoreProducts =
          cloudDrafts && cloudDrafts.storeProducts.length > 0
            ? cloudDrafts.storeProducts
            : SAMPLE_STORE_PRODUCTS;
        const nextInvoiceDraft = cloudDrafts?.invoiceDraft ?? defaultInvoiceDraft;
        const nextSavedRfqScenarios = cloudDrafts?.savedRfqScenarios ?? [];
        const nextSkuCrosswalk = cloudDrafts?.skuCrosswalk ?? [];
        const nextInvoiceAuditHistory = cloudDrafts?.invoiceAuditHistory ?? [];

        setRfqBasket(nextBasket);
        setRfqQuotes(nextQuotes);
        setRfqSourceLabel(nextSourceLabel);
        setStoreProductsByContext({ default: nextStoreProducts });
        setSavedRfqScenarios(nextSavedRfqScenarios);
        setSkuCrosswalk(nextSkuCrosswalk);
        setInvoiceAuditHistory(nextInvoiceAuditHistory);
        setMarginSourcePreference('vendor_history');
        setInvoiceVendorId(nextInvoiceDraft.vendorId || SAMPLE_INVOICE_PAYLOAD.vendorId);
        setInvoiceRateCardId(nextInvoiceDraft.rateCardId || 'snap_ns_2026_q3');
        setInvoiceNumber(nextInvoiceDraft.invoiceNumber || SAMPLE_INVOICE_PAYLOAD.invoiceNumber);
        setInvoiceDate(nextInvoiceDraft.invoiceDate || SAMPLE_INVOICE_PAYLOAD.invoiceDate);
        setInvoiceLines(
          nextInvoiceDraft.lines && nextInvoiceDraft.lines.length > 0
            ? nextInvoiceDraft.lines.map((l) => ({ ...l }))
            : SAMPLE_INVOICE_PAYLOAD.lines.map((l) => ({ ...l }))
        );
        const savedCompare = loadCompareSession();
        setActiveCompareVendorId(savedCompare?.activeCompareVendorId ?? null);
        setOldFile(savedCompare?.oldFile ?? null);
        setNewFile(savedCompare?.newFile ?? null);
        setOldMapping(savedCompare?.oldMapping ?? { ...EMPTY_MAPPING });
        setNewMapping(savedCompare?.newMapping ?? { ...EMPTY_MAPPING });
        setConfirmedFuzzyMatches(savedCompare?.confirmedFuzzyMatches ?? {});
        setDismissedFuzzyPairs(savedCompare?.dismissedFuzzyPairs ?? []);
        if (typeof savedCompare?.normalizeDiffCurrency === 'string') {
          setNormalizeDiffCurrency(savedCompare.normalizeDiffCurrency);
        }
        setSelectedRowId(null);
        setStandaloneSkuInspect(null);
        setLocalMonthlyQtyMap({});

        lastSavedCloudDraftSigRef.current = JSON.stringify({
          rfqBasket: nextBasket,
          rfqQuotes: nextQuotes,
          rfqSourceLabel: nextSourceLabel,
          storeProducts: nextStoreProducts,
          invoiceDraft: nextInvoiceDraft,
          savedRfqScenarios: nextSavedRfqScenarios,
          skuCrosswalk: nextSkuCrosswalk,
          invoiceAuditHistory: nextInvoiceAuditHistory,
        });
        hydratedCloudUidRef.current = uid;
        setCloudSyncStatus('synced');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setCloudSyncStatus('error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to load your saved workspace from Firestore.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingVendors(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, uid, defaultInvoiceDraft]);

  // Lazy-load snapshots & volumes for the selected cloud vendor
  const ensureCloudVendorLoaded = useCallback(
    async (vendorId: string) => {
      if (!uid || !vendorId || loadedCloudVendorIds[vendorId]) return;
      setLoadingDetail(true);
      try {
        const ownerIdOverride = isSharedWorkspace ? organization.ownerId : undefined;
        const detail = await loadVendorDetail(uid, vendorId, ownerIdOverride);
        setSnapshotsByVendor((prev) => ({ ...prev, [vendorId]: detail.snapshots }));
        setVolumesByVendor((prev) => ({ ...prev, [vendorId]: detail.skuVolumes }));
        setLoadedCloudVendorIds((prev) => ({ ...prev, [vendorId]: true }));
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to load catalog snapshots for vendor.'
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    [uid, loadedCloudVendorIds, isSharedWorkspace, organization.ownerId]
  );

  const handleSwitchWorkspace = useCallback(
    async (targetOrgId: string) => {
      if (!uid || targetOrgId === activeOrgId) return;
      setCloudSyncStatus('syncing');
      try {
        const membership = userMemberships.find((m) => m.orgId === targetOrgId);
        if (!membership) return;
        setActiveOrgId(targetOrgId);
        setSnapshotsByVendor({});
        setVolumesByVendor({});
        setLoadedCloudVendorIds({});

        if (membership.isOwner) {
          const [cloudVendors, cloudDisputes, cloudOrg] = await Promise.all([
            listUserVendors(uid),
            listUserDisputes(uid),
            loadOrCreateOrganizationWorkspace({
              uid,
              email: user?.email ?? 'owner@ratebook.app',
              displayName: user?.displayName ?? 'Workspace Owner',
            }),
          ]);
          setVendors(cloudVendors);
          setDisputes(cloudDisputes);
          setOrganization(cloudOrg.organization);
          setOrgMembers(cloudOrg.members);
          setAuditLogs(cloudOrg.auditLogs);
          setActiveRole('owner');
          setSelectedVendorId(cloudVendors[0]?.id ?? null);
        } else {
          const sharedOrg = await loadOrganizationById(targetOrgId);
          if (sharedOrg) {
            setOrganization(sharedOrg.organization);
            setOrgMembers(sharedOrg.members);
            setAuditLogs(sharedOrg.auditLogs);
            setActiveRole(membership.role);

            const [sharedVendors, sharedDisputes] = await Promise.all([
              listUserVendors(sharedOrg.organization.ownerId, targetOrgId, true),
              listUserDisputes(sharedOrg.organization.ownerId, targetOrgId, true),
            ]);
            setVendors(sharedVendors);
            setDisputes(sharedDisputes);
            setSelectedVendorId(sharedVendors[0]?.id ?? null);
          }
        }
        pushToast({
          tone: 'success',
          title: 'Switched Workspace',
          detail: `Viewing ${membership.orgName} as ${membership.role}.`,
        });
      } catch (err) {
        pushToast({
          tone: 'warning',
          title: 'Failed to switch workspace',
          detail: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setCloudSyncStatus('idle');
      }
    },
    [uid, activeOrgId, userMemberships, user, pushToast]
  );

  const handleUpdateVendorNotes = useCallback(
    async (vendorId: string, notes: string) => {
      await updateVendorProfile(vendorId, { notes });
      setVendors((prev) =>
        prev.map((v) => (v.id === vendorId ? { ...v, notes } : v))
      );
    },
    []
  );

  useEffect(() => {
    if (!uid || !user?.email || typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    const inviteWorkspace = urlParams.get('workspace');
    const inviteToken = urlParams.get('invite');
    if (!inviteWorkspace || !inviteToken) return;

    void (async () => {
      try {
        const claimed = await claimOrgInviteByEmail({
          orgId: inviteWorkspace,
          uid,
          email: user.email!,
          displayName: user.displayName || user.email!.split('@')[0] || 'Member',
        });
        if (claimed) {
          pushToast({
            tone: 'success',
            title: 'Workspace Invite Accepted',
            detail: `Joined ${claimed.orgName} as ${claimed.role}.`,
          });
          const memberships = await listUserOrgMemberships(uid);
          setUserMemberships(memberships);
          await handleSwitchWorkspace(inviteWorkspace);
          const cleanUrl = window.location.pathname;
          window.history.replaceState({}, document.title, cleanUrl);
        }
      } catch (err) {
        pushToast({
          tone: 'warning',
          title: 'Invite Claim Failed',
          detail: err instanceof Error ? err.message : 'Invalid or expired invite link',
        });
      }
    })();
  }, [uid, user, pushToast, handleSwitchWorkspace]);

  useEffect(() => {
    if (uid && selectedVendorId && !loadedCloudVendorIds[selectedVendorId]) {
      void ensureCloudVendorLoaded(selectedVendorId);
    }
  }, [uid, selectedVendorId, loadedCloudVendorIds, ensureCloudVendorLoaded]);

  const activeCompareVendor = useMemo(
    () => (activeCompareVendorId ? vendors.find((v) => v.id === activeCompareVendorId) ?? null : null),
    [vendors, activeCompareVendorId]
  );



  // Persist compare session whenever files, mappings, or FX settings change
  useEffect(() => {
    if (oldFile || newFile) {
      saveCompareSession({
        oldFile,
        newFile,
        oldMapping,
        newMapping,
        activeCompareVendorId,
        confirmedFuzzyMatches,
        dismissedFuzzyPairs,
        normalizeDiffCurrency,
      });
    }
  }, [
    oldFile,
    newFile,
    oldMapping,
    newMapping,
    activeCompareVendorId,
    confirmedFuzzyMatches,
    dismissedFuzzyPairs,
    normalizeDiffCurrency,
  ]);

  const resetResolutionState = () => {
    setConfirmedFuzzyMatches({});
    setDismissedFuzzyPairs([]);
    setSelectedRowId(null);
  };

  const applyParsedFile = (side: 'old' | 'new', parsed: ParsedFile) => {
    const inferred = computeDefaultMapping(parsed, activeCompareVendor?.defaultMapping);
    if (side === 'old') {
      setOldFile(parsed);
      setOldMapping(inferred);
    } else {
      setNewFile(parsed);
      setNewMapping(inferred);
    }
    resetResolutionState();
  };

  const incrementAiUsage = useCallback(() => {
    const currentMonth = new Date().toISOString().slice(0, 7);
    setWorkspaceSettings((prev) => {
      const sameMonth = prev.aiUsageMonth === currentMonth;
      const next: WorkspaceSettingsRecord = {
        ...prev,
        aiUsageMonth: currentMonth,
        monthlyAiExtractions: (sameMonth ? prev.monthlyAiExtractions || 0 : 0) + 1,
      };
      if (uid) void saveWorkspaceSettings(uid, next).catch(() => {});
      return next;
    });
  }, [uid]);

  const handleSelectFile = async (side: 'old' | 'new', file: File) => {
    setErrorMessage(null);
    setParsingSide(side);
    try {
      const parsed = await parseUploadedFile(file);
      applyParsedFile(side, parsed);

      if (parsed.needsAiPdfFallback && parsed.rawPdfBase64) {
        setParsingSide(null);
        setAiExtractingSide(side);
        try {
          const aiParsed = await extractPdfWithAi(parsed);
          applyParsedFile(side, aiParsed);
          incrementAiUsage();
        } catch (aiErr: unknown) {
          setErrorMessage(
            aiErr instanceof Error
              ? aiErr.message
              : 'AI PDF extraction could not complete. You can adjust columns manually or upload Excel/CSV.'
          );
        } finally {
          setAiExtractingSide(null);
        }
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Could not read that file. Verify it is a valid CSV, Excel, or PDF price list.'
      );
    } finally {
      setParsingSide(null);
    }
  };

  const handlePasteTable = (side: 'old' | 'new', rawText: string) => {
    setErrorMessage(null);
    try {
      const label = side === 'old' ? 'Baseline Pasted Table' : 'Updated Pasted Table';
      const parsed = parseTabularPaste(rawText, label);
      applyParsedFile(side, parsed);
      pushToast({
        tone: 'success',
        title: side === 'old' ? 'Baseline table loaded' : 'Updated table loaded',
        detail: `Parsed ${parsed.sheets[0]?.rows.length ?? 0} rows from pasted spreadsheet data.`,
      });
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Could not parse pasted spreadsheet data. Paste at least a header row and one SKU row.'
      );
    }
  };

  const handleTriggerAiPdf = async (side: 'old' | 'new') => {
    const target = side === 'old' ? oldFile : newFile;
    if (!target) return;
    setErrorMessage(null);
    setAiExtractingSide(side);
    try {
      const aiParsed = await extractPdfWithAi(target);
      applyParsedFile(side, aiParsed);
      incrementAiUsage();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'AI PDF extraction failed. Please try again.'
      );
    } finally {
      setAiExtractingSide(null);
    }
  };

  const handleRemoveFile = (side: 'old' | 'new') => {
    if (side === 'old') {
      setOldFile(null);
      setOldMapping({ ...EMPTY_MAPPING });
      if (!newFile) clearCompareSession();
    } else {
      setNewFile(null);
      setNewMapping({ ...EMPTY_MAPPING });
      if (!oldFile) clearCompareSession();
    }
    resetResolutionState();
  };

  const handleSwapFiles = () => {
    const prevOld = oldFile;
    const prevNew = newFile;
    const prevOldMap = oldMapping;
    const prevNewMap = newMapping;
    setOldFile(prevNew);
    setNewFile(prevOld);
    setOldMapping(prevNewMap);
    setNewMapping(prevOldMap);
    resetResolutionState();
  };

  const handleChangeSheet = (side: 'old' | 'new', sheetIndex: number) => {
    const target = side === 'old' ? oldFile : newFile;
    if (!target || !target.sheets[sheetIndex]) return;
    const newRows = target.sheets[sheetIndex].rows;
    const updated: ParsedFile = {
      ...target,
      activeSheetIndex: sheetIndex,
      headerRowIndex: detectHeaderRow(newRows),
    };
    applyParsedFile(side, updated);
  };

  const handleUpdateHeaderRow = (side: 'old' | 'new', headerIdx: number) => {
    const target = side === 'old' ? oldFile : newFile;
    if (!target) return;
    const updated: ParsedFile = { ...target, headerRowIndex: headerIdx };
    applyParsedFile(side, updated);
  };

  const handleUpdateMapping = (
    side: 'old' | 'new',
    field: keyof ColumnMapping,
    colIdx: number | null
  ) => {
    if (side === 'old') {
      setOldMapping((prev) => ({ ...prev, [field]: colIdx }));
    } else {
      setNewMapping((prev) => {
        const next = { ...prev, [field]: colIdx };
        if (uid && activeCompareVendor && !activeCompareVendor.isSamplePreview) {
          void saveVendorMapping(activeCompareVendor.id, next).catch(() => {
            // Non-blocking preference sync
          });
        }
        return next;
      });
    }
  };

  const handleLoadSample = (dataset: SampleDataset) => {
    setErrorMessage(null);
    setActiveCompareVendorId(null);
    setOldFile(dataset.oldFile);
    setNewFile(dataset.newFile);
    setOldMapping(computeDefaultMapping(dataset.oldFile));
    setNewMapping(computeDefaultMapping(dataset.newFile));
    setActiveTab('all_changes');
    resetResolutionState();
    pushToast({
      tone: 'success',
      title: `Loaded ${dataset.label}`,
      detail: 'Click any row (or press J/K + Enter) to inspect unit-cost math.',
    });
  };

  const diffResult = useMemo(() => {
    if (!oldFile || !newFile) return null;
    const oldSheet = oldFile.sheets[oldFile.activeSheetIndex];
    const newSheet = newFile.sheets[newFile.activeSheetIndex];
    if (!oldSheet || !newSheet) return null;

    return computePriceDiff({
      oldRows: oldSheet.rows,
      oldHeaderRowIndex: oldFile.headerRowIndex,
      oldMapping,
      oldCurrencyHint: oldFile.detectedCurrency,
      newRows: newSheet.rows,
      newHeaderRowIndex: newFile.headerRowIndex,
      newMapping,
      newCurrencyHint: newFile.detectedCurrency,
      confirmedFuzzyMatches,
      dismissedFuzzyPairs,
      normalizeToCurrency: normalizeDiffCurrency || undefined,
      fxRatesToUsd: normalizeDiffCurrency ? fxState.ratesToUsd : undefined,
    });
  }, [
    oldFile,
    newFile,
    oldMapping,
    newMapping,
    confirmedFuzzyMatches,
    dismissedFuzzyPairs,
    normalizeDiffCurrency,
    fxState.ratesToUsd,
  ]);

  const drawerOrderedRows = useMemo(() => {
    if (!diffResult) return [];
    if (!visibleDiffRowIds || visibleDiffRowIds.length === 0) return diffResult.rows;
    const byId = new Map(diffResult.rows.map((r) => [r.id, r]));
    const filtered = visibleDiffRowIds
      .map((id) => byId.get(id))
      .filter((r): r is DiffRow => Boolean(r));
    return filtered.length > 0 ? filtered : diffResult.rows;
  }, [diffResult, visibleDiffRowIds]);

  const selectedRowIndex = useMemo(() => {
    if (!selectedRowId || drawerOrderedRows.length === 0) return -1;
    return drawerOrderedRows.findIndex((r) => r.id === selectedRowId);
  }, [drawerOrderedRows, selectedRowId]);

  const selectedRow: DiffRow | null = useMemo(() => {
    if (!diffResult || !selectedRowId) return null;
    if (selectedRowIndex >= 0) return drawerOrderedRows[selectedRowIndex] ?? null;
    return diffResult.rows.find((r) => r.id === selectedRowId) ?? null;
  }, [diffResult, drawerOrderedRows, selectedRowIndex, selectedRowId]);

  const handleStepInspectedRow = useCallback(
    (direction: 'prev' | 'next') => {
      if (drawerOrderedRows.length === 0 || selectedRowIndex < 0) return;
      const nextIdx = direction === 'next' ? selectedRowIndex + 1 : selectedRowIndex - 1;
      if (nextIdx >= 0 && nextIdx < drawerOrderedRows.length) {
        setSelectedRowId(drawerOrderedRows[nextIdx].id);
      }
    },
    [drawerOrderedRows, selectedRowIndex]
  );

  // Compute historical sparkline for whichever SKU is currently open in RowInspectorDrawer
  const inspectedVendorId = standaloneSkuInspect?.vendorId ?? activeCompareVendorId;
  const inspectedVendor = useMemo(
    () => (inspectedVendorId ? vendors.find((v) => v.id === inspectedVendorId) ?? null : null),
    [vendors, inspectedVendorId]
  );

  const inspectedSkuHistory: SkuHistorySummary | null = useMemo(() => {
    if (standaloneSkuInspect) {
      const snaps = snapshotsByVendor[standaloneSkuInspect.vendorId] ?? [];
      const vols = volumesByVendor[standaloneSkuInspect.vendorId] ?? {};
      return buildSkuPriceHistory(
        snaps,
        standaloneSkuInspect.normalizedSku,
        vols[standaloneSkuInspect.normalizedSku] ?? 0
      );
    }
    if (selectedRow && activeCompareVendorId) {
      const snaps = snapshotsByVendor[activeCompareVendorId] ?? [];
      const vols = volumesByVendor[activeCompareVendorId] ?? {};
      const normKey = normalizeSku(selectedRow.sku) || selectedRow.sku;
      return buildSkuPriceHistory(snaps, normKey, vols[normKey] ?? 0);
    }
    return null;
  }, [standaloneSkuInspect, selectedRow, activeCompareVendorId, snapshotsByVendor, volumesByVendor]);

  const effectiveMonthlyQtyMap = useMemo(() => {
    if (inspectedVendorId && volumesByVendor[inspectedVendorId]) {
      return { ...localMonthlyQtyMap, ...volumesByVendor[inspectedVendorId] };
    }
    return localMonthlyQtyMap;
  }, [inspectedVendorId, volumesByVendor, localMonthlyQtyMap]);

  // Vendor Workspace Actions
  const handleCreateVendor = async (input: {
    name: string;
    category: string;
    currency: string;
    contactEmail: string;
    notes: string;
  }) => {
    if (uid) {
      const created = await createVendor(uid, {
        ...input,
        defaultMapping: EMPTY_MAPPING,
      });
      setVendors((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSnapshotsByVendor((prev) => ({ ...prev, [created.id]: [] }));
      setVolumesByVendor((prev) => ({ ...prev, [created.id]: {} }));
      setLoadedCloudVendorIds((prev) => ({ ...prev, [created.id]: true }));
      setSelectedVendorId(created.id);
      setStatusBanner(`Created cloud vendor workspace "${created.name}".`);
    } else {
      const demoVendor: VendorRecord = {
        id: createSafeRecordId('demo_vendor'),
        ownerId: 'demo',
        name: input.name,
        category: input.category,
        currency: input.currency,
        contactEmail: input.contactEmail,
        notes: input.notes,
        defaultMapping: { ...EMPTY_MAPPING },
        snapshotCount: 0,
        latestSnapshotDate: '',
        latestSkuCount: 0,
        isSamplePreview: false,
      };
      setVendors((prev) => [...prev, demoVendor].sort((a, b) => a.name.localeCompare(b.name)));
      setSnapshotsByVendor((prev) => ({ ...prev, [demoVendor.id]: [] }));
      setVolumesByVendor((prev) => ({ ...prev, [demoVendor.id]: {} }));
      setSelectedVendorId(demoVendor.id);
      setStatusBanner(`Created preview vendor "${demoVendor.name}". Sign in with Google to save permanently.`);
    }
  };

  const handleSaveCatalogToVendor = async (input: {
    vendorMode: 'existing' | 'new';
    existingVendorId: string;
    newVendor: {
      name: string;
      category: string;
      currency: string;
      contactEmail: string;
      notes: string;
    };
    saveTarget: 'updated_only' | 'both_files';
    label: string;
    effectiveDate: string;
    baselineLabel: string;
    baselineDate: string;
  }) => {
    const targetFile = newFile ?? oldFile;
    const targetMapping = newFile ? newMapping : oldMapping;
    if (!targetFile) {
      throw new Error('Upload a price list first before saving a snapshot.');
    }

    const updatedItems = extractSnapshotItemsFromFile(targetFile, targetMapping);
    if (updatedItems.length === 0) {
      throw new Error(
        'No valid SKU/price rows could be extracted. Check your Price column in Adjust Columns.'
      );
    }

    let vendor: VendorRecord | undefined;
    let existingSnaps: CatalogSnapshotRecord[] = [];

    if (input.vendorMode === 'new') {
      if (uid) {
        vendor = await createVendor(uid, {
          ...input.newVendor,
          defaultMapping: targetMapping,
        });
        setLoadedCloudVendorIds((prev) => ({ ...prev, [vendor!.id]: true }));
      } else {
        vendor = {
          id: createSafeRecordId('demo_vendor'),
          ownerId: 'demo',
          ...input.newVendor,
          defaultMapping: targetMapping,
          snapshotCount: 0,
          latestSnapshotDate: '',
          latestSkuCount: 0,
          isSamplePreview: false,
        };
      }
      setVendors((prev) => [...prev, vendor!].sort((a, b) => a.name.localeCompare(b.name)));
      existingSnaps = [];
    } else {
      vendor = vendors.find((v) => v.id === input.existingVendorId);
      if (!vendor) throw new Error('Selected vendor could not be found.');
      if (uid && !loadedCloudVendorIds[vendor.id]) {
        const detail = await loadVendorDetail(uid, vendor.id);
        existingSnaps = detail.snapshots;
        setSnapshotsByVendor((prev) => ({ ...prev, [vendor!.id]: detail.snapshots }));
        setVolumesByVendor((prev) => ({ ...prev, [vendor!.id]: detail.skuVolumes }));
        setLoadedCloudVendorIds((prev) => ({ ...prev, [vendor!.id]: true }));
      } else {
        existingSnaps = snapshotsByVendor[vendor.id] ?? [];
      }
    }

    let runningSnaps = [...existingSnaps];

    // Optionally save baseline snapshot first
    if (input.saveTarget === 'both_files' && oldFile && newFile) {
      const baseItems = extractSnapshotItemsFromFile(oldFile, oldMapping);
      if (baseItems.length > 0) {
        if (uid) {
          const savedBase = await saveCatalogSnapshot(uid, vendor, runningSnaps, {
            label: input.baselineLabel,
            effectiveDate: input.baselineDate,
            fileName: oldFile.fileName,
            currency: oldFile.detectedCurrency || vendor.currency,
            items: baseItems,
            mapping: oldMapping,
          });
          runningSnaps = sortSnapshotsChronologically([...runningSnaps, savedBase]);
        } else {
          const demoBase: CatalogSnapshotRecord = {
            id: createSafeRecordId('snap'),
            ownerId: 'demo',
            vendorId: vendor.id,
            label: input.baselineLabel,
            effectiveDate: input.baselineDate,
            fileName: oldFile.fileName,
            currency: oldFile.detectedCurrency || vendor.currency,
            skuCount: baseItems.length,
            items: baseItems,
          };
          runningSnaps = sortSnapshotsChronologically([...runningSnaps, demoBase]);
        }
      }
    }

    // Save the updated (newest) snapshot
    if (uid) {
      const savedNew = await saveCatalogSnapshot(uid, vendor, runningSnaps, {
        label: input.label,
        effectiveDate: input.effectiveDate,
        fileName: targetFile.fileName,
        currency: targetFile.detectedCurrency || vendor.currency,
        items: updatedItems,
        mapping: targetMapping,
      });
      runningSnaps = sortSnapshotsChronologically([...runningSnaps, savedNew]);
    } else {
      const demoNew: CatalogSnapshotRecord = {
        id: createSafeRecordId('snap'),
        ownerId: 'demo',
        vendorId: vendor.id,
        label: input.label,
        effectiveDate: input.effectiveDate,
        fileName: targetFile.fileName,
        currency: targetFile.detectedCurrency || vendor.currency,
        skuCount: updatedItems.length,
        items: updatedItems,
      };
      runningSnaps = sortSnapshotsChronologically([...runningSnaps, demoNew]);
    }

    const latest = runningSnaps[runningSnaps.length - 1];
    setSnapshotsByVendor((prev) => ({ ...prev, [vendor!.id]: runningSnaps }));
    setVendors((prev) =>
      prev.map((v) =>
        v.id === vendor!.id
          ? {
              ...v,
              defaultMapping: targetMapping,
              snapshotCount: runningSnaps.length,
              latestSnapshotDate: latest.effectiveDate,
              latestSkuCount: latest.skuCount,
            }
          : v
      )
    );
    setSelectedVendorId(vendor.id);
    setActiveCompareVendorId(vendor.id);
    setStatusBanner(
      `Saved "${input.label}" (${updatedItems.length} SKUs) to ${vendor.name}${uid ? ' in cloud workspace.' : ' (session preview).'}`
    );
  };

  const handleSeedSampleVendors = async () => {
    if (!uid) return;
    setSeedingSamples(true);
    setErrorMessage(null);
    try {
      const created = await seedSampleVendorsToCloud(uid);
      const refreshed = await listUserVendors(uid);
      setVendors(refreshed);
      if (created[0]) {
        setSelectedVendorId(created[0].id);
        setLoadedCloudVendorIds({});
      }
      setStatusBanner('Loaded 2 sample suppliers with 12-month catalog history into your cloud workspace.');
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not seed sample vendors.'
      );
    } finally {
      setSeedingSamples(false);
    }
  };

  const handleUploadNextAgainstLatest = (
    vendor: VendorRecord,
    latestSnapshot: CatalogSnapshotRecord
  ) => {
    const baselineParsed = snapshotToParsedFile(latestSnapshot, vendor.name);
    setActiveCompareVendorId(vendor.id);
    setOldFile(baselineParsed);
    setOldMapping(computeDefaultMapping(baselineParsed));
    setNewFile(null);
    setNewMapping({ ...EMPTY_MAPPING });
    resetResolutionState();
    setActiveView('compare');
    setStatusBanner(
      `Loaded ${vendor.name}'s "${latestSnapshot.label}" as Baseline. Drop your new price list on the right to auto-diff.`
    );
  };

  const handleCompareTwoSnapshots = (
    vendor: VendorRecord,
    olderSnapshot: CatalogSnapshotRecord,
    newerSnapshot: CatalogSnapshotRecord
  ) => {
    const oldParsed = snapshotToParsedFile(olderSnapshot, vendor.name);
    const newParsed = snapshotToParsedFile(newerSnapshot, vendor.name);
    setActiveCompareVendorId(vendor.id);
    setOldFile(oldParsed);
    setNewFile(newParsed);
    setOldMapping(computeDefaultMapping(oldParsed));
    setNewMapping(computeDefaultMapping(newParsed));
    setActiveTab('all_changes');
    resetResolutionState();
    setStatusBanner(null);
    setActiveView('compare');
  };

  const handleDeleteSnapshot = async (
    vendor: VendorRecord,
    snapshot: CatalogSnapshotRecord
  ) => {
    const remaining = (snapshotsByVendor[vendor.id] ?? []).filter((s) => s.id !== snapshot.id);
    if (uid && !vendor.isSamplePreview) {
      await deleteCatalogSnapshot(vendor.id, snapshot.id, remaining, uid ?? undefined);
    }
    const sorted = sortSnapshotsChronologically(remaining);
    const latest = sorted.length > 0 ? sorted[sorted.length - 1] : null;
    setSnapshotsByVendor((prev) => ({ ...prev, [vendor.id]: sorted }));
    setVendors((prev) =>
      prev.map((v) =>
        v.id === vendor.id
          ? {
              ...v,
              snapshotCount: sorted.length,
              latestSnapshotDate: latest?.effectiveDate ?? '',
              latestSkuCount: latest?.skuCount ?? 0,
            }
          : v
      )
    );
    setStatusBanner(`Deleted snapshot "${snapshot.label}".`);
  };

  const handleDeleteVendor = async (vendor: VendorRecord) => {
    if (uid && !vendor.isSamplePreview) {
      await deleteVendorWorkspace(uid, vendor.id);
    }
    const remainingVendors = vendors.filter((v) => v.id !== vendor.id);
    setVendors(remainingVendors);
    setSelectedVendorId(remainingVendors[0]?.id ?? null);
    if (activeCompareVendorId === vendor.id) {
      setActiveCompareVendorId(null);
    }
    setStatusBanner(`Removed vendor workspace "${vendor.name}".`);
  };

  const handleSaveSkuVolume = async (
    vendorId: string,
    normalizedSku: string,
    rawSku: string,
    monthlyQty: number
  ) => {
    setVolumesByVendor((prev) => ({
      ...prev,
      [vendorId]: {
        ...(prev[vendorId] ?? {}),
        [normalizedSku]: monthlyQty,
      },
    }));
    const vendor = vendors.find((v) => v.id === vendorId);
    if (uid && vendor && !vendor.isSamplePreview) {
      await saveSkuVolume(uid, vendorId, normalizedSku, rawSku, monthlyQty);
    }
  };

  const handleDownloadCsv = (mode: 'full' | 'hikes_only', selectedIds?: string[]) => {
    if (!diffResult) return;
    const rowsToExport =
      selectedIds && selectedIds.length > 0
        ? diffResult.rows.filter((r) => selectedIds.includes(r.id))
        : diffResult.rows;
    const csv = generateDiffCsv(rowsToExport, mode);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download =
      selectedIds && selectedIds.length > 0
        ? `ratebook-selected-${selectedIds.length}-skus.csv`
        : mode === 'hikes_only'
          ? 'ratebook-hikes-exceptions.csv'
          : 'ratebook-full-diff.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    pushToast({
      tone: 'success',
      title:
        selectedIds && selectedIds.length > 0
          ? `Exported ${selectedIds.length} selected SKUs`
          : mode === 'hikes_only'
            ? 'Exported Hikes & Shrinkflation CSV'
            : `Exported Full Diff CSV (${rowsToExport.length} SKUs)`,
      detail: 'Downloaded ready for Excel, ERP import, or vendor review.',
    });
  };

  const handleOpenProModal = (
    defaultFeature?: string,
    initialTab: 'plans' | 'sovereignty' = 'plans'
  ) => {
    setProDefaultFeature(defaultFeature);
    setProInitialTab(initialTab);
    setProModalOpen(true);
  };

  // Suite Handlers: Settings & Disputes
  const handleSaveWorkspaceSettings = async (next: WorkspaceSettingsRecord) => {
    setWorkspaceSettings(next);
    if (uid) {
      await saveWorkspaceSettings(uid, next);
    }
  };

  const recordWebhookDelivery = useCallback((result: OutboundWebhookDeliveryResult) => {
    setWebhookDeliveries((prev) => [result, ...prev].slice(0, 15));
  }, []);

  const triggerOutboundWebhook = useCallback(
    (eventType: OutboundWebhookEventType, payload: Record<string, unknown>) => {
      if (
        !workspaceSettings.outboundWebhookEnabled ||
        !workspaceSettings.outboundWebhookUrl?.trim()
      ) {
        return;
      }
      const subscribed = workspaceSettings.outboundWebhookEvents ?? [];
      if (subscribed.length > 0 && !subscribed.includes(eventType)) return;
      void dispatchOutboundWebhook({
        webhookUrl: workspaceSettings.outboundWebhookUrl.trim(),
        secret: workspaceSettings.outboundWebhookSecret?.trim() || undefined,
        eventType: `ratebook.${eventType}`,
        payload,
      })
        .then(recordWebhookDelivery)
        .catch(() => {
          // Non-blocking outbound automation dispatch
        });
    },
    [
      workspaceSettings.outboundWebhookEnabled,
      workspaceSettings.outboundWebhookUrl,
      workspaceSettings.outboundWebhookSecret,
      workspaceSettings.outboundWebhookEvents,
      recordWebhookDelivery,
    ]
  );

  const ensureGoogleWorkspaceToken = useCallback(async (): Promise<string> => {
    if (workspaceToken) return workspaceToken;
    const token = await connectGoogleWorkspace();
    if (!token) {
      throw new Error(
        'Google Workspace authorization is required. Sign in and grant Gmail, Drive, and Sheets access to continue.'
      );
    }
    return token;
  }, [workspaceToken, connectGoogleWorkspace]);

  const handleSendGmailMessage = useCallback(
    async (params: { to: string; subject: string; body: string }) => {
      const token = await ensureGoogleWorkspaceToken();
      await sendGmailMessage(token, params);
      pushToast({
        tone: 'success',
        title: `Email sent to ${params.to}`,
        detail: 'Delivered via your connected Gmail account.',
      });
    },
    [ensureGoogleWorkspaceToken, pushToast]
  );

  const appendAuditEntry = useCallback(
    async (action: AuditLogActionType, targetLabel: string, detail: string) => {
      const actorEmail = user?.email ?? orgMembers[0]?.email ?? 'owner@ratebook.app';
      const actorName = user?.displayName ?? orgMembers[0]?.displayName ?? 'Workspace Owner';
      if (uid) {
        try {
          const persisted = await appendOrgAuditLog({
            ownerId: uid,
            orgId: organization.id,
            actorEmail,
            actorName,
            actorRole: activeRole,
            action,
            targetLabel,
            detail,
          });
          setAuditLogs((prev) => [persisted, ...prev].slice(0, 100));
          return;
        } catch {
          // Fall through to local state append so UX stays responsive
        }
      }
      const localEntry: AuditLogEntry = {
        id: createSafeRecordId('log'),
        actorEmail,
        actorName,
        actorRole: activeRole,
        action,
        targetLabel,
        detail,
        createdAtIso: new Date().toISOString(),
      };
      setAuditLogs((prev) => {
        const next = [localEntry, ...prev].slice(0, 100);
        if (!uid) {
          saveGuestOrgState({ organization, members: orgMembers, auditLogs: next });
        }
        return next;
      });
    },
    [uid, user, organization, orgMembers, activeRole]
  );

  const handleInviteMember = async (input: {
    email: string;
    displayName: string;
    role: OrgRole;
  }) => {
    const invitedBy = user?.email ?? orgMembers[0]?.email ?? 'owner@ratebook.app';
    let created: OrgMemberRecord;
    if (uid) {
      created = await inviteOrgMemberRecord({
        ownerId: uid,
        orgId: organization.id,
        email: input.email,
        displayName: input.displayName,
        role: input.role,
        invitedBy,
      });
    } else {
      created = {
        id: createSafeRecordId('mem'),
        email: input.email,
        displayName: input.displayName,
        role: input.role,
        status: 'invited',
        invitedBy,
        joinedAtIso: new Date().toISOString().slice(0, 10),
      };
    }
    const nextMembers = [...orgMembers, created];
    setOrgMembers(nextMembers);
    if (!uid) {
      saveGuestOrgState({ organization, members: nextMembers, auditLogs });
    }
    await appendAuditEntry(
      'member_invited',
      `${created.displayName} (${created.email})`,
      `Invited with role ${ROLE_META[created.role].label}.`
    );
    pushToast({
      tone: 'success',
      title: `Invited ${created.displayName}`,
      detail: `Assigned ${ROLE_META[created.role].label} role and logged to Audit Trail.`,
    });
  };

  const handleChangeMemberRole = async (memberId: string, role: OrgRole) => {
    const target = orgMembers.find((m) => m.id === memberId);
    if (!target) return;
    const nextMembers = orgMembers.map((m) => (m.id === memberId ? { ...m, role } : m));
    setOrgMembers(nextMembers);
    if (uid) {
      await updateOrgMemberRoleRecord(organization.id, memberId, role);
    } else {
      saveGuestOrgState({ organization, members: nextMembers, auditLogs });
    }
    await appendAuditEntry(
      'member_role_changed',
      `${target.displayName} (${target.email})`,
      `Changed role from ${ROLE_META[target.role].label} to ${ROLE_META[role].label}.`
    );
    pushToast({
      tone: 'success',
      title: `Updated role for ${target.displayName}`,
      detail: `Now assigned as ${ROLE_META[role].label}.`,
    });
  };

  const handleRemoveMember = async (memberId: string) => {
    const target = orgMembers.find((m) => m.id === memberId);
    if (!target) return;
    const nextMembers = orgMembers.filter((m) => m.id !== memberId);
    setOrgMembers(nextMembers);
    if (uid) {
      await removeOrgMemberRecord(organization.id, memberId);
    } else {
      saveGuestOrgState({ organization, members: nextMembers, auditLogs });
    }
    await appendAuditEntry(
      'member_removed',
      `${target.displayName} (${target.email})`,
      `Removed from ${organization.name} workspace.`
    );
    pushToast({
      tone: 'info',
      title: `Removed ${target.displayName}`,
      detail: 'Seat freed and recorded in compliance Audit Trail.',
    });
  };

  const handleUpdateOrgPolicy = async (patch: {
    name: string;
    approvalThresholdAmount: number;
    requireApprovalOnShrinkflation: boolean;
  }) => {
    const nextOrg: OrganizationRecord = {
      ...organization,
      name: patch.name,
      approvalThresholdAmount: patch.approvalThresholdAmount,
      requireApprovalOnShrinkflation: patch.requireApprovalOnShrinkflation,
      updatedAtIso: new Date().toISOString().slice(0, 10),
    };
    setOrganization(nextOrg);
    if (uid) {
      await updateOrganizationPolicy(organization.id, patch);
    } else {
      saveGuestOrgState({ organization: nextOrg, members: orgMembers, auditLogs });
    }
    await appendAuditEntry(
      'policy_updated',
      nextOrg.name,
      `Approval threshold set to $${patch.approvalThresholdAmount.toLocaleString()} (${patch.requireApprovalOnShrinkflation ? 'shrinkflation sign-off required' : 'shrinkflation optional'}).`
    );
    pushToast({
      tone: 'success',
      title: 'Approval policy saved',
      detail: `Claims >= $${patch.approvalThresholdAmount.toLocaleString()} now enforce Finance Approver sign-off.`,
    });
  };

  const handleChangeOrgPlan = async (patch: {
    planTier: PlanTierId;
    billingCadence: BillingCadence;
    billingStatus: OrganizationRecord['billingStatus'];
    source: 'tier_preview' | 'stripe_checkout';
  }) => {
    const nextOrg: OrganizationRecord = {
      ...organization,
      planTier: patch.planTier,
      billingCadence: patch.billingCadence,
      billingStatus: patch.billingStatus,
      updatedAtIso: new Date().toISOString().slice(0, 10),
    };
    setOrganization(nextOrg);
    if (uid) {
      if (patch.source === 'tier_preview') {
        saveSignedInTierPreview(uid, {
          planTier: patch.planTier,
          billingCadence: patch.billingCadence,
          billingStatus: patch.billingStatus,
        });
      }
      await updateOrganizationPlan(organization.id, {
        planTier: patch.planTier,
        billingCadence: patch.billingCadence,
        billingStatus: patch.billingStatus,
      });
    } else {
      saveGuestOrgState({ organization: nextOrg, members: orgMembers, auditLogs });
    }
    const planDef = getPlanDefinition(patch.planTier);
    await appendAuditEntry(
      'plan_updated',
      `${planDef.name} (${patch.billingCadence})`,
      patch.source === 'tier_preview'
        ? `Switched interactive tier preview to ${planDef.name}.`
        : `Updated active subscription to ${planDef.name}.`
    );
    pushToast({
      tone: 'success',
      title: `${planDef.name} entitlements active`,
      detail:
        patch.source === 'tier_preview'
          ? `Interactive tier preview updated limits to ${planDef.name} (saved locally in this browser).`
          : `Subscription synced to ${planDef.name}.`,
    });
  };

  const handleLogDispute = async (
    input: Omit<DisputeRecord, 'id' | 'ownerId' | 'updatedAtIso'>
  ): Promise<string> => {
    let createdId: string;
    if (uid) {
      const created = await createDisputeRecord(uid, input);
      setDisputes((prev) => [created, ...prev]);
      createdId = created.id;
    } else {
      const demoRecord: DisputeRecord = {
        ...input,
        id: createSafeRecordId('disp'),
        ownerId: 'demo',
        updatedAtIso: new Date().toISOString().slice(0, 10),
      };
      setDisputes((prev) => [demoRecord, ...prev]);
      createdId = demoRecord.id;
    }
    void appendAuditEntry(
      'dispute_logged',
      `${input.vendorName} — ${input.referenceLabel}`,
      `Logged ${input.type.replace('_', ' ')} claim for ${input.currency} ${input.claimedAmount.toFixed(2)}.`
    );
    triggerOutboundWebhook('dispute_logged', {
      disputeId: createdId,
      vendorName: input.vendorName,
      type: input.type,
      referenceLabel: input.referenceLabel,
      currency: input.currency,
      claimedAmount: input.claimedAmount,
      status: input.status,
    });
    pushToast({
      tone: 'success',
      title: `Dispute logged for ${input.vendorName}`,
      detail: `${input.referenceLabel} added to recovery ledger.`,
      actionLabel: 'Open in Disputes',
      actionKind: 'navigate',
      onAction: () => handleOpenDisputes(createdId),
    });
    return createdId;
  };

  const handleUpdateDisputeNegotiation = async (
    disputeId: string,
    patch: {
      status: DisputeRecord['status'];
      recoveredAmount: number;
      counterOfferNote: string;
    }
  ) => {
    const existingDispute = disputes.find((d) => d.id === disputeId);
    setDisputes((prev) =>
      prev.map((d) =>
        d.id === disputeId
          ? {
              ...d,
              status: patch.status,
              recoveredAmount: patch.recoveredAmount,
              counterOfferNote: patch.counterOfferNote,
              updatedAtIso: new Date().toISOString().slice(0, 10),
            }
          : d
      )
    );
    if (uid) {
      await updateDisputeNegotiation(disputeId, patch);
    }
    if (patch.status === 'resolved') {
      triggerOutboundWebhook('dispute_resolved', {
        disputeId,
        vendorName: existingDispute?.vendorName ?? 'Supplier',
        referenceLabel: existingDispute?.referenceLabel ?? disputeId,
        currency: existingDispute?.currency ?? workspaceSettings.baseCurrency,
        claimedAmount: existingDispute?.claimedAmount ?? 0,
        recoveredAmount: patch.recoveredAmount,
        note: patch.counterOfferNote,
      });
    }
    pushToast({
      tone: 'success',
      title: patch.status === 'resolved' ? 'Recovery recorded & closed' : 'Negotiation updated',
      detail: 'Executive Spend Position and ROI totals refreshed.',
    });
  };

  const handleUpdateDisputeApproval = async (
    disputeId: string,
    approvalStatus: DisputeRecord['approvalStatus']
  ) => {
    const existing = disputes.find((d) => d.id === disputeId);
    if (existing) {
      const check = canApproveSpecificDispute(activeRole, existing, organization);
      if (!check.allowed) {
        pushToast({
          tone: 'warning',
          title: 'Sign-off restricted by policy',
          detail: check.reason,
        });
        return;
      }
    }
    setDisputes((prev) =>
      prev.map((d) =>
        d.id === disputeId
          ? { ...d, approvalStatus, updatedAtIso: new Date().toISOString().slice(0, 10) }
          : d
      )
    );
    if (uid) {
      await updateDisputeApproval(disputeId, approvalStatus);
    }
    if (existing && (approvalStatus === 'approved' || approvalStatus === 'rejected')) {
      void appendAuditEntry(
        approvalStatus === 'approved' ? 'dispute_approved' : 'dispute_rejected',
        `${existing.vendorName} — ${existing.referenceLabel}`,
        `${approvalStatus === 'approved' ? 'Approved' : 'Rejected'} ${existing.currency} ${existing.claimedAmount.toFixed(2)} claim as ${ROLE_META[activeRole].label}.`
      );
    }
    pushToast({
      tone: approvalStatus === 'approved' ? 'success' : 'warning',
      title:
        approvalStatus === 'approved'
          ? 'Manager approval signed off'
          : 'Counter-offer rejected',
      detail: 'Decision saved to dispute ledger and immutable Audit Trail.',
    });
  };

  const handleDeleteDispute = async (disputeId: string) => {
    setDisputes((prev) => prev.filter((d) => d.id !== disputeId));
    if (uid) {
      await deleteDisputeRecord(disputeId);
    }
    pushToast({
      tone: 'info',
      title: 'Dispute removed from ledger',
    });
  };

  const handleNavigateView = (view: WorkbenchView) => {
    setDismissedLanding(true);
    setStatusBanner(null);
    setActiveView(view);
  };

  const handleOpenDisputes = (disputeId?: string) => {
    setDismissedLanding(true);
    if (disputeId) setHighlightedDisputeId(disputeId);
    setStatusBanner(null);
    setActiveView('disputes');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Active Compare supplier display label (used for pipeline handoffs into Invoices, Margins, RFQ)
  const activeCompareSupplierLabel = useMemo(() => {
    if (activeCompareVendor) return activeCompareVendor.name;
    if (newFile?.fileName) {
      return newFile.fileName
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
    }
    return 'Active Supplier Catalog';
  }, [activeCompareVendor, newFile]);

  const handleExportDiffToGoogleSheet = useCallback(async () => {
    if (!diffResult) return null;
    const token = await ensureGoogleWorkspaceToken();
    const headers = [
      'SKU',
      'Product',
      'Status',
      'Old Price',
      'New Price',
      'Old Pack',
      'New Pack',
      'Old Unit Cost',
      'New Unit Cost',
      'Unit Delta %',
      'Currency',
    ];
    const rows = diffResult.rows.map((r) => [
      r.sku,
      r.name,
      r.status,
      r.oldItem?.price ?? '',
      r.newItem?.price ?? '',
      r.oldItem?.packQty ?? '',
      r.newItem?.packQty ?? '',
      r.oldItem?.unitCost ?? '',
      r.newItem?.unitCost ?? '',
      r.unitCostDeltaPct !== null ? Number(r.unitCostDeltaPct.toFixed(2)) : '',
      r.currency || diffResult.summary.primaryCurrency || 'USD',
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const title = `RateBook Audit — ${activeCompareSupplierLabel} (${today})`;
    const exported = await exportDiffToGoogleSheet(token, { title, headers, rows });
    pushToast({
      tone: 'success',
      title: 'Exported to Google Sheets',
      detail: `${rows.length} audited SKUs written to "${title}".`,
    });
    return { spreadsheetUrl: exported.spreadsheetUrl, rowCount: rows.length };
  }, [diffResult, ensureGoogleWorkspaceToken, activeCompareSupplierLabel, pushToast]);

  // Live Compare Diff -> Approved Rate Card Snapshot for Invoices
  const liveDiffRateCard = useMemo(() => {
    if (!diffResult) return null;
    return buildRateCardSnapshotFromDiff(
      diffResult,
      activeCompareSupplierLabel,
      oldFile?.fileName || newFile?.fileName || 'Compare_Baseline.csv',
      true
    );
  }, [diffResult, activeCompareSupplierLabel, oldFile, newFile]);

  // Unified supplier list & snapshot map for Invoices/Disputes (never resurrect sample vendors in clean workspace mode)
  const effectiveVendors =
    isCleanWorkspace || vendors.length > 0 ? vendors : initialDemo.vendors;
  const effectiveSnapshotsByVendor =
    isCleanWorkspace || Object.keys(snapshotsByVendor).length > 0
      ? snapshotsByVendor
      : initialDemo.snapshotsByVendor;

  // Synchronize Invoice Guard when switching supplier in Vendors or Invoices
  const syncInvoiceToVendor = useCallback(
    (vendorId: string, preferredSnapId?: string) => {
      setInvoiceVendorId(vendorId);
      if (vendorId === LIVE_DIFF_RATECARD_ID && liveDiffRateCard) {
        setInvoiceRateCardId(LIVE_DIFF_RATECARD_ID);
        const generated = buildSampleInvoiceForSnapshot(
          liveDiffRateCard,
          activeCompareSupplierLabel,
          diffResult
        );
        setInvoiceNumber(generated.invoiceNumber);
        setInvoiceDate(generated.invoiceDate);
        setInvoiceLines(generated.lines);
        return;
      }

      const snaps = effectiveSnapshotsByVendor[vendorId] ?? [];
      const chosenSnap =
        (preferredSnapId ? snaps.find((s) => s.id === preferredSnapId) : null) ??
        snaps.find((s) => s.id === 'snap_ns_2026_q3') ??
        snaps[snaps.length - 1] ??
        null;

      if (chosenSnap) {
        setInvoiceRateCardId(chosenSnap.id);
        const vendorName =
          effectiveVendors.find((v) => v.id === vendorId)?.name ?? 'Supplier';
        const generated = buildSampleInvoiceForSnapshot(chosenSnap, vendorName);
        setInvoiceNumber(generated.invoiceNumber);
        setInvoiceDate(generated.invoiceDate);
        setInvoiceLines(generated.lines);
      } else {
        setInvoiceRateCardId('');
      }
    },
    [liveDiffRateCard, activeCompareSupplierLabel, diffResult, effectiveSnapshotsByVendor, effectiveVendors]
  );

  // Pipeline Handoffs from Compare -> Invoices / Margins / RFQ
  const handleHandoffCompareToInvoices = () => {
    if (!diffResult || !liveDiffRateCard) return;
    syncInvoiceToVendor(LIVE_DIFF_RATECARD_ID);
    setActiveView('invoices');
    pushToast({
      tone: 'success',
      title: `Loaded ${activeCompareSupplierLabel} into Invoice Guard`,
      detail: 'Baseline approved rates loaded with simulated overbill lines.',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleHandoffCompareToMargins = () => {
    if (!diffResult) return;
    setMarginSourcePreference('live_diff');
    setActiveView('margins');
    pushToast({
      tone: 'success',
      title: `Mapped ${diffResult.rows.length} SKUs to Margin Guard`,
      detail: `${activeCompareSupplierLabel} unit costs connected to retail floor rules.`,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleHandoffCompareToRfq = () => {
    if (!diffResult) return;
    const payload = buildRfqFromDiff(diffResult, activeCompareSupplierLabel, fxState.ratesToUsd, {
      savedVendors: effectiveVendors,
      snapshotsByVendor: effectiveSnapshotsByVendor,
      includeSampleBenchmarks: false,
    });
    setRfqBasket(payload.basket);
    setRfqQuotes(payload.quotes);
    setRfqSourceLabel(payload.sourceLabel);
    if (payload.baseCurrency && payload.baseCurrency !== workspaceSettings.baseCurrency) {
      void handleSaveWorkspaceSettings({
        ...workspaceSettings,
        baseCurrency: payload.baseCurrency,
      });
    }
    setActiveView('rfq');
    pushToast({
      tone: 'success',
      title: `Benchmarked ${payload.basket.length} hiked SKUs in RFQ`,
      detail:
        payload.quotes.length > 1
          ? `Pulled ${payload.quotes.length - 1} matching saved supplier catalog(s) into the bid grid.`
          : 'Upload competing quotes or pull a saved supplier catalog to level landed costs.',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleResetSampleRfq = () => {
    setRfqBasket(SAMPLE_RFQ_BASKET);
    setRfqQuotes(SAMPLE_RFQ_QUOTES);
    setRfqSourceLabel(null);
  };

  // Compute Margins supplier cost context (supports BOTH Live Compare Diff AND Selected Saved Vendor!)
  const marginCostContext: MarginContextPayload = useMemo(() => {
    if (diffResult && marginSourcePreference === 'live_diff') {
      return buildMarginContextFromDiff(diffResult, activeCompareSupplierLabel);
    }

    const preferredVendor =
      effectiveVendors.find((v) => v.id === (selectedVendorId ?? activeCompareVendorId)) ??
      effectiveVendors[0];
    const snaps = preferredVendor ? effectiveSnapshotsByVendor[preferredVendor.id] ?? [] : [];

    // Never leak NorthStar sample vendor data when user started a Clean Workspace
    if (isCleanWorkspace && snaps.length === 0) {
      return {
        sourceType: 'vendor_history',
        sourceKey: 'clean:empty',
        vendorName: preferredVendor?.name ?? 'Your Retail Store',
        currency: preferredVendor?.currency ?? workspaceSettings.baseCurrency ?? 'USD',
        costByNormalizedSku: {},
        availableSupplierSkus: [],
      };
    }

    const fallbackBundle = SAMPLE_VENDOR_BUNDLES[0];
    const activeSnaps = snaps.length >= 1 ? snaps : fallbackBundle.snapshots;
    const vendorName =
      snaps.length >= 1 && preferredVendor ? preferredVendor.name : fallbackBundle.vendor.name;
    const vendorKey =
      snaps.length >= 1 && preferredVendor ? preferredVendor.id : fallbackBundle.vendor.id;

    const firstSnap = activeSnaps[0];
    const lastSnap = activeSnaps[activeSnaps.length - 1];
    const oldBySku = new Map(firstSnap.items.map((i) => [i.normalizedSku, i.unitCost]));

    const costByNormalizedSku: Record<string, SupplierUnitCostLookup> = {};
    const availableSupplierSkus: { sku: string; name: string; newUnitCost: number }[] = [];

    for (const item of lastSnap.items) {
      const oldCost = oldBySku.get(item.normalizedSku) ?? item.unitCost;
      costByNormalizedSku[item.normalizedSku] = {
        oldUnitCost: oldCost,
        newUnitCost: item.unitCost,
        currency: lastSnap.currency,
      };
      availableSupplierSkus.push({
        sku: item.rawSku,
        name: item.name,
        newUnitCost: item.unitCost,
      });
    }

    return {
      sourceType: 'vendor_history',
      sourceKey: `vendor:${vendorKey}:${lastSnap.id}`,
      vendorName,
      currency: lastSnap.currency,
      costByNormalizedSku,
      availableSupplierSkus,
    };
  }, [
    diffResult,
    marginSourcePreference,
    activeCompareSupplierLabel,
    effectiveVendors,
    selectedVendorId,
    activeCompareVendorId,
    effectiveSnapshotsByVendor,
    isCleanWorkspace,
    workspaceSettings.baseCurrency,
  ]);

  const resolvedMarginProducts = useMemo(() => {
    const storedForContext =
      storeProductsByContext[marginCostContext.sourceKey] ??
      storeProductsByContext.default ??
      (isCleanWorkspace ? [] : SAMPLE_STORE_PRODUCTS);
    if (isCleanWorkspace && storedForContext.length === 0 && marginCostContext.sourceKey === 'clean:empty') {
      return { products: [], autoProjected: false };
    }
    const crosswalked = applySkuCrosswalk(storedForContext, skuCrosswalk);
    return resolveStoreProductsForContext(
      crosswalked,
      marginCostContext,
      workspaceSettings.targetMarginFloorPct || 48
    );
  }, [
    storeProductsByContext,
    skuCrosswalk,
    marginCostContext,
    workspaceSettings.targetMarginFloorPct,
    isCleanWorkspace,
  ]);

  const handleChangeMarginProducts = (next: StoreProductRecord[]) => {
    const previousSnapshot = resolvedMarginProducts.products;
    const sourceKey = marginCostContext.sourceKey;
    const changedCount = next.filter((p) => {
      const old = previousSnapshot.find((o) => o.id === p.id);
      return old && Math.abs(old.retailPrice - p.retailPrice) > 0.001;
    }).length;

    setStoreProductsByContext((prev) => ({
      ...prev,
      [sourceKey]: next,
    }));

    if (changedCount > 0) {
      pushToast({
        tone: 'success',
        title: `Updated retail price on ${changedCount} ${changedCount === 1 ? 'SKU' : 'SKUs'}`,
        detail: 'Gross margin floor & annual profit impact recalculated.',
        actionLabel: 'Undo Price Change',
        actionKind: 'undo',
        onAction: () => {
          setStoreProductsByContext((prev) => ({
            ...prev,
            [sourceKey]: previousSnapshot,
          }));
        },
      });
    }
  };

  // Live Pipeline Metrics for PipelineBar (keeps all 6 stage badges always in sync!)
  const activeInvoiceRateCard = useMemo(() => {
    if (invoiceVendorId === LIVE_DIFF_RATECARD_ID && liveDiffRateCard) return liveDiffRateCard;
    const snaps = effectiveSnapshotsByVendor[invoiceVendorId] ?? [];
    return snaps.find((s) => s.id === invoiceRateCardId) ?? snaps[snaps.length - 1] ?? null;
  }, [invoiceVendorId, liveDiffRateCard, effectiveSnapshotsByVendor, invoiceRateCardId]);

  const pipelineInvoiceSummary = useMemo(() => {
    if (!activeInvoiceRateCard || invoiceLines.length === 0) {
      return { overcharge: null as number | null, currency: workspaceSettings.baseCurrency || 'USD' };
    }
    const audit = auditInvoiceAgainstRateCard({
      invoiceNumber,
      invoiceDate,
      vendorName: activeCompareSupplierLabel,
      rateCard: activeInvoiceRateCard,
      lines: invoiceLines,
      currency: activeInvoiceRateCard.currency,
      toleranceAmount: workspaceSettings.invoiceToleranceAmount ?? 0.05,
      tolerancePct: workspaceSettings.invoiceTolerancePct ?? 0,
      fxRatesToUsd: fxState.ratesToUsd,
    });
    return { overcharge: audit.totalOvercharge, currency: audit.currency };
  }, [
    activeInvoiceRateCard,
    invoiceLines,
    invoiceNumber,
    invoiceDate,
    activeCompareSupplierLabel,
    workspaceSettings.baseCurrency,
    workspaceSettings.invoiceToleranceAmount,
    workspaceSettings.invoiceTolerancePct,
    fxState.ratesToUsd,
  ]);

  const pipelineRfqSummary = useMemo(() => {
    const leveled = levelRfqQuotes({
      quotes: rfqQuotes,
      basket: rfqBasket,
      baseCurrency: workspaceSettings.baseCurrency || 'USD',
      fxToUsd: fxState.ratesToUsd,
    });
    return {
      savings: leveled.splitSavingsBase,
      currency: workspaceSettings.baseCurrency || 'USD',
    };
  }, [rfqQuotes, rfqBasket, workspaceSettings.baseCurrency, fxState.ratesToUsd]);

  const pipelineMarginSummary = useMemo(() => {
    const evaluated = evaluateStoreMargins(
      resolvedMarginProducts.products,
      marginCostContext.costByNormalizedSku,
      workspaceSettings.targetMarginFloorPct || 48
    );
    return {
      breachCount: evaluated.breachedCount,
      totalProducts: evaluated.totalProducts,
      annualProfitErosion: evaluated.annualProfitErosion,
    };
  }, [resolvedMarginProducts.products, marginCostContext.costByNormalizedSku, workspaceSettings.targetMarginFloorPct]);

  const openDisputesCount = useMemo(
    () =>
      disputes.filter(
        (d) => d.status === 'draft' || d.status === 'sent' || d.status === 'countered'
      ).length,
    [disputes]
  );

  // Executive Verdict, Ramp Priority Action Queue, and Cmd+K Command Palette Index
  const workbenchMetricsInput = useMemo(
    () => ({
      baseCurrency: workspaceSettings.baseCurrency || 'USD',
      diffResult,
      activeCompareLabel: activeCompareSupplierLabel,
      invoiceOvercharge: pipelineInvoiceSummary.overcharge,
      invoiceCurrency: pipelineInvoiceSummary.currency,
      invoiceNumber,
      rfqSavings: pipelineRfqSummary.savings,
      rfqCurrency: pipelineRfqSummary.currency,
      marginBreachCount: pipelineMarginSummary.breachCount,
      marginTotalProducts: pipelineMarginSummary.totalProducts,
      marginAnnualProfitErosion: pipelineMarginSummary.annualProfitErosion,
      marginCurrency: marginCostContext.currency,
      marginFloorPct: workspaceSettings.targetMarginFloorPct || 48,
      disputes,
      vendors: effectiveVendors,
      fxToUsd: fxState.ratesToUsd,
    }),
    [
      workspaceSettings.baseCurrency,
      workspaceSettings.targetMarginFloorPct,
      diffResult,
      activeCompareSupplierLabel,
      pipelineInvoiceSummary,
      invoiceNumber,
      pipelineRfqSummary,
      pipelineMarginSummary,
      marginCostContext.currency,
      disputes,
      effectiveVendors,
      fxState.ratesToUsd,
    ]
  );

  const executiveVerdict = useMemo(
    () => computeExecutiveVerdict(workbenchMetricsInput),
    [workbenchMetricsInput]
  );

  const actionQueue = useMemo(
    () => buildActionQueue(workbenchMetricsInput),
    [workbenchMetricsInput]
  );

  const commandPaletteEntries = useMemo(
    () =>
      buildCommandPaletteEntries({
        vendors: effectiveVendors,
        snapshotsByVendor: effectiveSnapshotsByVendor,
        diffResult,
      }),
    [effectiveVendors, effectiveSnapshotsByVendor, diffResult]
  );

  const handleExecuteQueueAction = (item: ActionQueueItem) => {
    setStatusBanner(null);
    switch (item.actionType) {
      case 'open_invoices':
        setActiveView('invoices');
        break;
      case 'open_margins':
        setActiveView('margins');
        break;
      case 'open_disputes':
        handleOpenDisputes(item.targetDisputeId);
        return;
      case 'open_rfq':
        setActiveView('rfq');
        break;
      case 'open_compare':
        setActiveView('compare');
        break;
      case 'load_us_sample':
        handleLoadSample(SAMPLE_DATASETS[0]);
        setActiveView('compare');
        break;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectCommandEntry = (entry: CommandPaletteEntry) => {
    setCommandPaletteOpen(false);
    const p = entry.payload;
    switch (p.kind) {
      case 'navigate':
        handleNavigateView(p.view);
        break;
      case 'load_sample': {
        const ds = SAMPLE_DATASETS.find((s) => s.id === p.sampleId) ?? SAMPLE_DATASETS[0];
        handleLoadSample(ds);
        setActiveView('compare');
        break;
      }
      case 'select_vendor':
        setSelectedVendorId(p.vendorId);
        setMarginSourcePreference('vendor_history');
        syncInvoiceToVendor(p.vendorId);
        if (uid) void ensureCloudVendorLoaded(p.vendorId);
        setActiveView('vendors');
        break;
      case 'inspect_diff_row':
        setStandaloneSkuInspect(null);
        setSelectedRowId(p.rowId);
        setActiveView('compare');
        break;
      case 'inspect_vendor_sku':
        setSelectedRowId(null);
        setSelectedVendorId(p.vendorId);
        setStandaloneSkuInspect({ vendorId: p.vendorId, normalizedSku: p.normalizedSku });
        setActiveView('vendors');
        break;
      case 'open_pushback':
        if (diffResult) setEmailModalOpen(true);
        break;
      case 'open_new_vendor':
        setSaveModalMode('create_vendor_only');
        break;
      case 'export_csv':
        handleDownloadCsv(p.mode);
        break;
      case 'handoff_invoices':
        handleHandoffCompareToInvoices();
        break;
      case 'handoff_margins':
        handleHandoffCompareToMargins();
        break;
      case 'handoff_rfq':
        handleHandoffCompareToRfq();
        break;
    }
  };

  const handleTopBarPrimaryAction = () => {
    if (activeView === 'compare') {
      handleLoadSample(SAMPLE_DATASETS[0]);
      return;
    }
    handleNavigateView('compare');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const currentInvoiceDraft: PersistedInvoiceDraft = useMemo(
    () => ({
      vendorId: invoiceVendorId,
      rateCardId: invoiceRateCardId,
      invoiceNumber,
      invoiceDate,
      lines: invoiceLines,
    }),
    [invoiceVendorId, invoiceRateCardId, invoiceNumber, invoiceDate, invoiceLines]
  );

  // Auto-persist guest workspace state to localStorage only after real edits beyond initial demo fixtures
  useEffect(() => {
    if (!authReady || uid) return;
    const sigPayload = {
      vendors,
      selectedVendorId,
      snapshotsByVendor,
      volumesByVendor,
      disputes,
      workspaceSettings,
      rfqBasket,
      rfqQuotes,
      rfqSourceLabel,
      storeProductsByContext,
      invoiceDraft: currentInvoiceDraft,
      savedRfqScenarios,
      skuCrosswalk,
      invoiceAuditHistory,
    };
    if (!isCleanWorkspace && !hasLocalChanges && JSON.stringify(sigPayload) === initialDemoSignature) {
      return;
    }
    saveGuestWorkspace({
      cleanWorkspace: isCleanWorkspace,
      vendors,
      selectedVendorId,
      snapshotsByVendor,
      volumesByVendor,
      disputes,
      workspaceSettings,
      rfqBasket,
      rfqQuotes,
      rfqSourceLabel,
      storeProducts: storeProductsByContext.default ?? resolvedMarginProducts.products,
      storeProductsByContext,
      invoiceDraft: currentInvoiceDraft,
      savedRfqScenarios,
      skuCrosswalk,
      invoiceAuditHistory,
    });
    setHasLocalChanges(true);
  }, [
    authReady,
    uid,
    isCleanWorkspace,
    hasLocalChanges,
    initialDemoSignature,
    vendors,
    selectedVendorId,
    snapshotsByVendor,
    volumesByVendor,
    disputes,
    workspaceSettings,
    rfqBasket,
    rfqQuotes,
    rfqSourceLabel,
    storeProductsByContext,
    currentInvoiceDraft,
    resolvedMarginProducts.products,
    savedRfqScenarios,
    skuCrosswalk,
    invoiceAuditHistory,
  ]);

  // Debounced Firestore sync for signed-in users' drafts (RFQ, Margins, Invoices, Scenarios, Crosswalk, Audit History)
  useEffect(() => {
    if (!authReady || !uid || hydratedCloudUidRef.current !== uid) return;
    const storeProductsForCloud =
      storeProductsByContext[marginCostContext.sourceKey] ??
      storeProductsByContext.default ??
      SAMPLE_STORE_PRODUCTS;
    const draftPayload = {
      rfqBasket,
      rfqQuotes,
      rfqSourceLabel,
      storeProducts: storeProductsForCloud,
      invoiceDraft: currentInvoiceDraft,
      savedRfqScenarios,
      skuCrosswalk,
      invoiceAuditHistory,
    };
    const nextSig = JSON.stringify(draftPayload);
    if (nextSig === lastSavedCloudDraftSigRef.current) return;

    const timer = window.setTimeout(() => {
      setCloudSyncStatus('syncing');
      void saveWorkspaceDrafts(uid, draftPayload)
        .then(() => {
          lastSavedCloudDraftSigRef.current = nextSig;
          setCloudSyncStatus('synced');
        })
        .catch(() => {
          setCloudSyncStatus('error');
        });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [
    authReady,
    uid,
    rfqBasket,
    rfqQuotes,
    rfqSourceLabel,
    storeProductsByContext,
    marginCostContext.sourceKey,
    currentInvoiceDraft,
    savedRfqScenarios,
    skuCrosswalk,
    invoiceAuditHistory,
  ]);

  const handleResetDemoSession = () => {
    clearGuestWorkspace();
    clearGuestOrgState();
    setIsCleanWorkspace(false);
    const demo = buildInitialDemoState();
    setVendors(demo.vendors);
    setSnapshotsByVendor(demo.snapshotsByVendor);
    setVolumesByVendor(demo.volumesByVendor);
    setSelectedVendorId(demo.vendors[0]?.id ?? null);
    setDisputes(SAMPLE_DISPUTES);
    setWorkspaceSettings(resolveGuestWorkspaceSettings());
    setRfqBasket(SAMPLE_RFQ_BASKET);
    setRfqQuotes(SAMPLE_RFQ_QUOTES);
    setRfqSourceLabel(null);
    setStoreProductsByContext({ default: SAMPLE_STORE_PRODUCTS });
    setMarginSourcePreference('vendor_history');
    setInvoiceVendorId(SAMPLE_INVOICE_PAYLOAD.vendorId);
    setInvoiceRateCardId('snap_ns_2026_q3');
    setInvoiceNumber(SAMPLE_INVOICE_PAYLOAD.invoiceNumber);
    setInvoiceDate(SAMPLE_INVOICE_PAYLOAD.invoiceDate);
    setInvoiceLines(SAMPLE_INVOICE_PAYLOAD.lines.map((l) => ({ ...l })));
    setSavedRfqScenarios([]);
    setSkuCrosswalk([]);
    setInvoiceAuditHistory([]);
    const seededOrg = createSampleTeamMembersAndLogs({
      ownerId: 'local_owner',
      ownerEmail: 'owner@ratebook.app',
      ownerName: 'Workspace Owner',
    });
    setOrganization(seededOrg.organization);
    setOrgMembers(seededOrg.members);
    setAuditLogs(seededOrg.auditLogs);
    setActiveRole('owner');
    setHasLocalChanges(false);
    setStatusBanner('Reset local browser session back to default sample workspace.');
  };

  const handleStartCleanWorkspace = useCallback(() => {
    clearCompareSession();
    setOldFile(null);
    setNewFile(null);
    setOldMapping({ ...EMPTY_MAPPING });
    setNewMapping({ ...EMPTY_MAPPING });
    setActiveCompareVendorId(null);
    setSelectedRowId(null);
    setStandaloneSkuInspect(null);
    setIsCleanWorkspace(true);
    setHasLocalChanges(true);
    setVendors([]);
    setSnapshotsByVendor({});
    setVolumesByVendor({});
    setSelectedVendorId(null);
    setDisputes([]);
    setRfqBasket([]);
    setRfqQuotes([]);
    setRfqSourceLabel(null);
    setStoreProductsByContext({ default: [] });
    setInvoiceVendorId('');
    setInvoiceRateCardId('');
    setInvoiceNumber('');
    setInvoiceDate('');
    setInvoiceLines([]);
    setSavedRfqScenarios([]);
    setSkuCrosswalk([]);
    setInvoiceAuditHistory([]);
    if (!uid) {
      saveGuestWorkspace({
        cleanWorkspace: true,
        vendors: [],
        selectedVendorId: null,
        snapshotsByVendor: {},
        volumesByVendor: {},
        disputes: [],
        workspaceSettings,
        rfqBasket: [],
        rfqQuotes: [],
        rfqSourceLabel: null,
        storeProducts: [],
        storeProductsByContext: { default: [] },
        invoiceDraft: {
          vendorId: '',
          rateCardId: '',
          invoiceNumber: '',
          invoiceDate: '',
          lines: [],
        },
        savedRfqScenarios: [],
        skuCrosswalk: [],
        invoiceAuditHistory: [],
      });
    }
    pushToast({
      tone: 'success',
      title: 'Clean workspace ready',
      detail: 'Sample fixtures cleared. Upload your own price lists or create your first supplier.',
    });
  }, [uid, workspaceSettings, pushToast]);

  const handleSaveAuditToLedger = useCallback(
    (record: InvoiceAuditHistoryRecord) => {
      setInvoiceAuditHistory((prev) => [record, ...prev.filter((r) => r.id !== record.id)]);
      pushToast({
        tone: 'success',
        title: 'Audit Saved to Ledger',
        detail: `Logged invoice #${record.invoiceNumber} with status "${record.status}".`,
      });
    },
    [pushToast]
  );

  const handleDeleteAuditFromLedger = useCallback(
    (id: string) => {
      setInvoiceAuditHistory((prev) => prev.filter((r) => r.id !== id));
      pushToast({
        tone: 'success',
        title: 'Audit Record Removed',
        detail: 'Deleted invoice audit ledger entry.',
      });
    },
    [pushToast]
  );

  const handleUpdateAuditLedgerStatus = useCallback(
    (id: string, status: InvoiceAuditHistoryRecord['status']) => {
      setInvoiceAuditHistory((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status } : r))
      );
      pushToast({
        tone: 'info',
        title: 'Audit Status Updated',
        detail: `Marked audit record as "${status.replace('_', ' ')}".`,
      });
    },
    [pushToast]
  );

  const handleReloadAuditLines = useCallback(
    (record: InvoiceAuditHistoryRecord) => {
      if (record.lines && record.lines.length > 0) {
        setInvoiceLines(record.lines.map((l) => ({ ...l })));
      }
      setInvoiceNumber(record.invoiceNumber);
      setInvoiceDate(record.invoiceDate);
      if (record.vendorId) {
        const matchedById = effectiveVendors.find((v) => v.id === record.vendorId);
        if (matchedById) {
          setInvoiceVendorId(matchedById.id);
          if (record.rateCardId) setInvoiceRateCardId(record.rateCardId);
        } else if (record.vendorId === LIVE_DIFF_RATECARD_ID && liveDiffRateCard) {
          setInvoiceVendorId(LIVE_DIFF_RATECARD_ID);
          setInvoiceRateCardId(LIVE_DIFF_RATECARD_ID);
        }
      }
      pushToast({
        tone: 'success',
        title: `Loaded Invoice #${record.invoiceNumber}`,
        detail: `Populated ${record.lines?.length ?? 0} invoice items for review.`,
      });
    },
    [effectiveVendors, liveDiffRateCard, pushToast]
  );

  const handleLoadBaselineForActiveRateCard = useCallback(() => {
    let targetSnapshot: CatalogSnapshotRecord | null = null;
    let vendorName = activeCompareSupplierLabel;
    if (invoiceVendorId === LIVE_DIFF_RATECARD_ID && liveDiffRateCard) {
      targetSnapshot = liveDiffRateCard;
    } else {
      const vendorSnaps = effectiveSnapshotsByVendor[invoiceVendorId] ?? [];
      targetSnapshot =
        vendorSnaps.find((s) => s.id === invoiceRateCardId) ??
        vendorSnaps[vendorSnaps.length - 1] ??
        null;
      vendorName =
        effectiveVendors.find((v) => v.id === invoiceVendorId)?.name ?? 'Supplier';
    }

    if (!targetSnapshot) {
      pushToast({
        tone: 'warning',
        title: 'No Snapshot Available',
        detail: 'Select an active supplier rate card first.',
      });
      return;
    }

    const baseline = buildBaselineInvoiceForSnapshot(targetSnapshot, vendorName);
    setInvoiceLines(baseline.lines);
    setInvoiceNumber(baseline.invoiceNumber);
    setInvoiceDate(baseline.invoiceDate);
    pushToast({
      tone: 'success',
      title: 'Baseline Rate Card Loaded',
      detail: 'Clean invoice loaded matching approved rate card pricing exactly (zero overcharges).',
    });
  }, [
    invoiceVendorId,
    liveDiffRateCard,
    activeCompareSupplierLabel,
    effectiveSnapshotsByVendor,
    effectiveVendors,
    invoiceRateCardId,
    pushToast,
  ]);

  const handleSaveRfqScenario = useCallback(
    (scenario: SavedRfqScenario) => {
      setSavedRfqScenarios((prev) => [scenario, ...prev.filter((s) => s.id !== scenario.id)]);
      pushToast({
        tone: 'success',
        title: 'RFQ Scenario Saved',
        detail: `Saved "${scenario.name}" with ${scenario.quotes.length} vendor quotes.`,
      });
    },
    [pushToast]
  );

  const handleDeleteRfqScenario = useCallback(
    (id: string) => {
      setSavedRfqScenarios((prev) => prev.filter((s) => s.id !== id));
      pushToast({
        tone: 'success',
        title: 'Scenario Deleted',
        detail: 'Removed RFQ leveling scenario.',
      });
    },
    [pushToast]
  );

  const handleLoadRfqScenario = useCallback(
    (scenario: SavedRfqScenario) => {
      setRfqBasket(scenario.basket);
      setRfqQuotes(scenario.quotes);
      setRfqSourceLabel(scenario.sourceLabel ?? null);
      if (scenario.baseCurrency && scenario.baseCurrency !== workspaceSettings.baseCurrency) {
        void handleSaveWorkspaceSettings({
          ...workspaceSettings,
          baseCurrency: scenario.baseCurrency,
        });
      }
      pushToast({
        tone: 'success',
        title: 'Scenario Loaded',
        detail: `Restored "${scenario.name}".`,
      });
    },
    [pushToast, workspaceSettings]
  );

  const handleSaveSkuCrosswalk = useCallback(
    (entries: SkuCrosswalkEntry[]) => {
      setSkuCrosswalk(entries);
      pushToast({
        tone: 'success',
        title: 'SKU Crosswalk Saved',
        detail: `Updated ${entries.length} store SKU crosswalk mappings.`,
      });
    },
    [pushToast]
  );

  const handleExportBackup = useCallback(() => {
    const bundle = buildWorkspaceBackupBundle({
      vendors,
      snapshotsByVendor,
      volumesByVendor,
      disputes,
      workspaceSettings,
      drafts: {
        rfqBasket,
        rfqQuotes,
        rfqSourceLabel,
        storeProducts: storeProductsByContext.default ?? resolvedMarginProducts.products,
        invoiceDraft: currentInvoiceDraft,
        savedRfqScenarios,
        skuCrosswalk,
        invoiceAuditHistory,
      },
    });
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ratebook-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({
      tone: 'success',
      title: 'Workspace Backup Exported',
      detail: 'Downloaded offline-ready JSON backup of all vendors, rate cards, and draft history.',
    });
  }, [
    vendors,
    snapshotsByVendor,
    volumesByVendor,
    disputes,
    workspaceSettings,
    rfqBasket,
    rfqQuotes,
    rfqSourceLabel,
    storeProductsByContext,
    resolvedMarginProducts.products,
    currentInvoiceDraft,
    savedRfqScenarios,
    skuCrosswalk,
    invoiceAuditHistory,
    pushToast,
  ]);

  const handleImportBackupFile = useCallback(
    async (file: File): Promise<{ success: boolean; error?: string }> => {
      try {
        const text = await file.text();
        const bundle = parseWorkspaceBackupJson(text);
        if (bundle.vendors.length > 0) setVendors(bundle.vendors);
        if (bundle.snapshotsByVendor) setSnapshotsByVendor(bundle.snapshotsByVendor);
        if (bundle.volumesByVendor) setVolumesByVendor(bundle.volumesByVendor);
        if (bundle.disputes) setDisputes(bundle.disputes);
        if (bundle.workspaceSettings) setWorkspaceSettings(bundle.workspaceSettings);
        if (bundle.drafts) {
          if (bundle.drafts.rfqBasket) setRfqBasket(bundle.drafts.rfqBasket);
          if (bundle.drafts.rfqQuotes) setRfqQuotes(bundle.drafts.rfqQuotes);
          if (bundle.drafts.rfqSourceLabel) setRfqSourceLabel(bundle.drafts.rfqSourceLabel);
          if (bundle.drafts.storeProducts) {
            setStoreProductsByContext({ default: bundle.drafts.storeProducts });
          }
          if (bundle.drafts.invoiceDraft) {
            setInvoiceVendorId(bundle.drafts.invoiceDraft.vendorId);
            setInvoiceRateCardId(bundle.drafts.invoiceDraft.rateCardId);
            setInvoiceNumber(bundle.drafts.invoiceDraft.invoiceNumber);
            setInvoiceDate(bundle.drafts.invoiceDraft.invoiceDate);
            setInvoiceLines(bundle.drafts.invoiceDraft.lines);
          }
          if (bundle.drafts.savedRfqScenarios) {
            setSavedRfqScenarios(bundle.drafts.savedRfqScenarios);
          }
          if (bundle.drafts.skuCrosswalk) setSkuCrosswalk(bundle.drafts.skuCrosswalk);
          if (bundle.drafts.invoiceAuditHistory) {
            setInvoiceAuditHistory(bundle.drafts.invoiceAuditHistory);
          }
        }
        pushToast({
          tone: 'success',
          title: 'Workspace Restored',
          detail: `Imported ${bundle.vendors.length} vendors and workspace drafts from backup bundle.`,
        });
        return { success: true };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Invalid backup JSON file',
        };
      }
    },
    [pushToast]
  );

  const handleDeleteAllData = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    try {
      if (uid) {
        await deleteAllUserCloudData(uid);
      }
      clearGuestWorkspace();
      clearGuestOrgState();
      clearCompareSession();
      if (uid) {
        clearSignedInTierPreview(uid);
      }
      setOldFile(null);
      setNewFile(null);
      setOldMapping({ ...EMPTY_MAPPING });
      setNewMapping({ ...EMPTY_MAPPING });
      setActiveCompareVendorId(null);
      setVendors([]);
      setSnapshotsByVendor({});
      setVolumesByVendor({});
      setSelectedVendorId(null);
      setDisputes([]);
      setSyncedBills([]);
      setBenchmarkPool([]);
      setQboSyncNotice(null);
      setSavedRfqScenarios([]);
      setSkuCrosswalk([]);
      setInvoiceAuditHistory([]);
      setRfqBasket([]);
      setRfqQuotes([]);
      setRfqSourceLabel(null);
      setInvoiceVendorId('');
      setInvoiceRateCardId('');
      setInvoiceNumber('');
      setInvoiceDate('');
      setInvoiceLines([]);
      setStoreProductsByContext({ default: [] });
      const freshOrg = createDefaultOrganization({
        ownerId: uid || 'local_owner',
        ownerEmail: user?.email || 'owner@ratebook.app',
        ownerName: user?.displayName || 'Workspace Owner',
      });
      setOrganization(freshOrg.organization);
      setOrgMembers(freshOrg.members);
      setAuditLogs(freshOrg.auditLogs);
      setActiveRole('owner');
      const freshGuestSettings = resolveGuestWorkspaceSettings();
      setWorkspaceSettings(freshGuestSettings);
      setIsCleanWorkspace(true);
      setHasLocalChanges(true);
      if (!uid) {
        saveGuestWorkspace({
          cleanWorkspace: true,
          vendors: [],
          selectedVendorId: null,
          snapshotsByVendor: {},
          volumesByVendor: {},
          disputes: [],
          workspaceSettings: freshGuestSettings,
          rfqBasket: [],
          rfqQuotes: [],
          rfqSourceLabel: null,
          storeProducts: [],
          storeProductsByContext: { default: [] },
          invoiceDraft: {
            vendorId: '',
            rateCardId: '',
            invoiceNumber: '',
            invoiceDate: '',
            lines: [],
          },
          savedRfqScenarios: [],
          skuCrosswalk: [],
          invoiceAuditHistory: [],
        });
      }
      pushToast({
        tone: 'success',
        title: 'All Data Permanently Erased',
        detail: 'Local workspace storage and cloud records have been purged.',
      });
      return { success: true };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to erase data.',
      };
    }
  }, [uid, pushToast]);

  // Active context label & currency displayed in PipelineBar
  const activeContextMeta = useMemo(() => {
    if (activeView === 'compare' && diffResult) {
      return {
        label: activeCompareSupplierLabel,
        currency: diffResult.summary.primaryCurrency || 'USD',
      };
    }
    if (activeView === 'margins') {
      return { label: marginCostContext.vendorName, currency: marginCostContext.currency };
    }
    if (activeView === 'invoices') {
      if (invoiceVendorId === LIVE_DIFF_RATECARD_ID && liveDiffRateCard) {
        return { label: activeCompareSupplierLabel, currency: liveDiffRateCard.currency };
      }
      const v = effectiveVendors.find((item) => item.id === invoiceVendorId) ?? effectiveVendors[0];
      return { label: v?.name ?? 'Supplier', currency: v?.currency ?? 'USD' };
    }
    if (activeView === 'rfq') {
      return {
        label: rfqSourceLabel || 'Multi-Vendor Basket',
        currency: workspaceSettings.baseCurrency || 'USD',
      };
    }
    if (activeView === 'disputes') {
      const highlighted = highlightedDisputeId
        ? disputes.find((d) => d.id === highlightedDisputeId)
        : null;
      if (highlighted) {
        return {
          label: highlighted.vendorName,
          currency: highlighted.currency || workspaceSettings.baseCurrency || 'USD',
        };
      }
      return {
        label: 'All Suppliers',
        currency: workspaceSettings.baseCurrency || 'USD',
      };
    }
    const sel =
      effectiveVendors.find((v) => v.id === (selectedVendorId ?? activeCompareVendorId)) ??
      effectiveVendors[0];
    return { label: sel?.name ?? 'All Suppliers', currency: sel?.currency ?? 'USD' };
  }, [
    activeView,
    diffResult,
    activeCompareSupplierLabel,
    marginCostContext,
    invoiceVendorId,
    liveDiffRateCard,
    rfqSourceLabel,
    workspaceSettings.baseCurrency,
    highlightedDisputeId,
    disputes,
    effectiveVendors,
    selectedVendorId,
    activeCompareVendorId,
  ]);

  // Sync URL query params, canonical tag, and SEO title/description for shareable guides & workspaces
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (activeView === 'overview') {
      params.delete('view');
      params.delete('guide');
    } else if (activeView === 'guides') {
      params.set('view', 'guides');
      params.set('guide', selectedGuideSlug);
    } else {
      params.set('view', activeView);
      params.delete('guide');
    }
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    window.history.replaceState({}, '', nextUrl);

    const activeGuide =
      activeView === 'guides' ? findSeoGuideBySlug(selectedGuideSlug) : null;
    const nextTitle = activeGuide ? activeGuide.metaTitle : DEFAULT_META_TITLE;
    const nextDesc = activeGuide ? activeGuide.metaDescription : DEFAULT_META_DESC;
    document.title = nextTitle;

    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', nextDesc);

    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    canonical.setAttribute('href', `${window.location.origin}${nextUrl}`);
  }, [activeView, selectedGuideSlug]);

  const handleLaunchGuideTarget = (guide: SeoGuidePage) => {
    if (guide.launchTarget.sampleDatasetId === 'us_wholesale') {
      handleLoadSample(SAMPLE_DATASETS[0]);
    } else if (guide.launchTarget.sampleDatasetId === 'eu_electronics') {
      handleLoadSample(SAMPLE_DATASETS[1]);
    }
    setActiveView(guide.launchTarget.view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Load synced bills & peer benchmark pool when signed in
  useEffect(() => {
    if (!uid) return;
    let active = true;
    void listUserSyncedBills(uid)
      .then((bills) => {
        if (active && bills.length > 0) setSyncedBills(bills);
      })
      .catch(() => {});
    if (workspaceSettings.benchmarkOptIn) {
      void listBenchmarkPoolByVertical(workspaceSettings.workspaceVertical ?? 'foodservice')
        .then((pool) => {
          if (active) setBenchmarkPool(pool);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [uid, workspaceSettings.benchmarkOptIn, workspaceSettings.workspaceVertical, workspaceSettings.workspaceRegion]);

  // QuickBooks Online 90-Day Bill Audit handler (live QBO API -> honest guided preview fallback)
  const handleRunQbo90DayAudit = useCallback(async () => {
    setQboSyncing(true);
    setQboSyncNotice(null);
    const ownerKey = uid || 'local_workspace';
    try {
      const resp = await fetch('/api/qbo/sync-bills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ daysBack: 90 }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        mode?: string;
        bills?: QboRawBill[];
        error?: string;
      };

      if (resp.ok && data.ok && Array.isArray(data.bills)) {
        setQboConnected(true);
        const normalized = normalizeQboBillsToSyncedQueue({
          ownerId: ownerKey,
          rawBills: data.bills,
          vendors: effectiveVendors,
          snapshotsByVendor: effectiveSnapshotsByVendor,
          toleranceAmount: workspaceSettings.invoiceToleranceAmount ?? 0.05,
          tolerancePct: workspaceSettings.invoiceTolerancePct ?? 0,
        });
        setSyncedBills(normalized);
        if (uid) {
          await Promise.all(normalized.slice(0, 20).map((b) => upsertSyncedBill(uid, b))).catch(
            () => {}
          );
        }
        const totalCaught = normalized.reduce((acc, b) => acc + b.overchargeAmount, 0);
        setQboSyncNotice(
          `Synced ${normalized.length} live QuickBooks Online bill(s) from the past 90 days · $${totalCaught.toFixed(2)} in rate-card variances caught.`
        );
        pushToast({
          tone: 'success',
          title: 'QuickBooks 90-Day Sync Complete',
          detail: `Audited ${normalized.length} live supplier bills against approved rate cards.`,
        });
        return;
      }

      // Guided 90-day demo bill audit when QuickBooks Online OAuth isn't connected yet
      const previewBills = buildGuidedQbo90DayAuditSample({
        ownerId: ownerKey,
        vendors: effectiveVendors,
        snapshotsByVendor: effectiveSnapshotsByVendor,
      });
      setSyncedBills(previewBills);
      const previewCaught = previewBills.reduce((acc, b) => acc + b.overchargeAmount, 0);
      setQboSyncNotice(
        `Loaded ${previewBills.length} Guided 90-Day Audit sample bills ($${previewCaught.toFixed(2)} overcharge flagged). Connect QuickBooks Online in Integrations to pull live bills.`
      );
      pushToast({
        tone: 'info',
        title: '90-Day Guided Bill Audit Loaded',
        detail: `Flagged $${previewCaught.toFixed(2)} across ${previewBills.length} sample bills. Connect QuickBooks Online for live sync.`,
      });
    } catch {
      const previewBills = buildGuidedQbo90DayAuditSample({
        ownerId: ownerKey,
        vendors: effectiveVendors,
        snapshotsByVendor: effectiveSnapshotsByVendor,
      });
      setSyncedBills(previewBills);
      setQboSyncNotice(
        `Loaded ${previewBills.length} Guided 90-Day Audit sample bills. Connect QuickBooks Online in Integrations to pull live bills.`
      );
    } finally {
      setQboSyncing(false);
    }
  }, [effectiveVendors, effectiveSnapshotsByVendor, workspaceSettings, uid, pushToast]);

  const handleAuditSyncedBill = useCallback(
    (bill: SyncedBillRecord) => {
      const matched = effectiveVendors.find((v) => v.id === bill.vendorId);
      if (matched) {
        setInvoiceVendorId(matched.id);
        const snaps = effectiveSnapshotsByVendor[matched.id] ?? [];
        if (snaps.length > 0) {
          setInvoiceRateCardId(snaps[snaps.length - 1].id);
        }
      }
      setInvoiceNumber(bill.invoiceNumber);
      setInvoiceDate(bill.billDate);
      setInvoiceLines(bill.lines.map((l) => ({ ...l })));
      pushToast({
        tone: 'success',
        title: `Loaded Bill #${bill.invoiceNumber}`,
        detail: `Auditing ${bill.lines.length} line(s) for ${bill.vendorName} against approved rate card.`,
      });
    },
    [effectiveVendors, effectiveSnapshotsByVendor, pushToast]
  );

  // QuickBooks Online 1-Click VendorCredit Write-Back handler
  const handlePostQboVendorCredit = useCallback(
    async (
      dispute: DisputeRecord
    ): Promise<{ ok: boolean; mode?: 'live' | 'preview'; vendorCreditId?: string; message: string }> => {
      const creditAmount =
        dispute.recoveredAmount > 0 ? dispute.recoveredAmount : dispute.claimedAmount;
      const payload = buildQboVendorCreditPayload({
        dispute,
        qboVendorRefId: dispute.vendorId || '42',
      });

      try {
        const resp = await fetch('/api/qbo/vendor-credit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ payload }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          mode?: string;
          vendorCreditId?: string;
          error?: string;
        };

        if (resp.ok && data.ok && data.vendorCreditId) {
          setQboConnected(true);
          setDisputes((prev) =>
            prev.map((d) =>
              d.id === dispute.id ? { ...d, qboVendorCreditId: data.vendorCreditId } : d
            )
          );
          if (uid) {
            await updateDisputeVendorCredit(dispute.id, {
              qboVendorCreditId: data.vendorCreditId,
              status: 'resolved',
              recoveredAmount: creditAmount,
            }).catch(() => {});
          }
          pushToast({
            tone: 'success',
            title: `Posted QBO VendorCredit #${data.vendorCreditId}`,
            detail: `Recorded ${dispute.currency} ${creditAmount.toFixed(2)} credit for ${dispute.vendorName}.`,
          });
          return {
            ok: true,
            mode: 'live',
            vendorCreditId: data.vendorCreditId,
            message: `Live QuickBooks Online VendorCredit #${data.vendorCreditId} created for ${dispute.vendorName}.`,
          };
        }

        const previewId = `PREVIEW-VC-${String(Date.now()).slice(-5)}`;
        setDisputes((prev) =>
          prev.map((d) => (d.id === dispute.id ? { ...d, qboVendorCreditId: previewId } : d))
        );
        if (uid) {
          await updateDisputeVendorCredit(dispute.id, {
            qboVendorCreditId: previewId,
            status: 'resolved',
            recoveredAmount: creditAmount,
          }).catch(() => {});
        }
        return {
          ok: true,
          mode: 'preview',
          vendorCreditId: previewId,
          message: `Logged Guided Preview Ref ${previewId} (${dispute.currency} ${creditAmount.toFixed(2)}). Connect QuickBooks Online in Integrations for live write-back.`,
        };
      } catch {
        const previewId = `PREVIEW-VC-${String(Date.now()).slice(-5)}`;
        setDisputes((prev) =>
          prev.map((d) => (d.id === dispute.id ? { ...d, qboVendorCreditId: previewId } : d))
        );
        return {
          ok: true,
          mode: 'preview',
          vendorCreditId: previewId,
          message: `Recorded Guided Preview Ref ${previewId}. Connect QuickBooks Online in Integrations for live ledger write-back.`,
        };
      }
    },
    [uid, pushToast]
  );

  // Opt-In Give-to-Get Peer Price Benchmarks handlers
  const handleToggleBenchmarkOptIn = useCallback(
    async (optIn: boolean, vertical: BenchmarkVertical, region: BenchmarkRegion) => {
      setBenchmarkBusy(true);
      try {
        const nextSettings: WorkspaceSettingsRecord = {
          ...workspaceSettings,
          benchmarkOptIn: optIn,
          workspaceVertical: vertical,
          workspaceRegion: region,
        };
        await handleSaveWorkspaceSettings(nextSettings);

        if (!optIn) {
          if (uid) {
            await purgeUserBenchmarkContributions(uid).catch(() => {});
            await purgeServerBenchmarks().catch(() => {});
          }
          setBenchmarkPool([]);
          pushToast({
            tone: 'info',
            title: 'Peer Benchmarks Opt-Out Saved',
            detail: 'Your anonymized unit-cost contributions have been removed.',
          });
          return;
        }

        const buyerId = uid || 'local_workspace';
        const contributions: AnonymizedBenchmarkContribution[] = [];
        for (const v of effectiveVendors) {
          const snaps = effectiveSnapshotsByVendor[v.id] ?? [];
          if (snaps.length === 0) continue;
          const latest = snaps[snaps.length - 1];
          contributions.push(
            ...anonymizeVendorSnapshotForBenchmark({
              ownerId: buyerId,
              vendor: v,
              snapshot: latest,
              vertical,
              region,
            })
          );
        }

        if (uid && contributions.length > 0) {
          await publishBenchmarkContributions(uid, contributions);
          const livePool = await listBenchmarkPoolByVertical(vertical);
          setBenchmarkPool(livePool);
          const serverItems = contributions.map((c) => ({
            distributorName: c.distributorKey,
            canonicalSkuKey: c.canonicalSkuKey,
            normalizedUnit: c.normalizedUnit,
            effectiveUnitPriceUsd: c.effectiveUnitPriceUsd,
            observedMonth: c.observedMonth,
          }));
          await contributeServerBenchmarks({
            vertical,
            region,
            contributions: serverItems,
          }).catch(() => {});
        } else {
          setBenchmarkPool(contributions);
        }

        pushToast({
          tone: 'success',
          title: 'Opted Into Anonymized Peer Index',
          detail: `Published ${contributions.length} stripped unit-cost points (0 PII) to ${vertical} / ${region}.`,
        });
      } finally {
        setBenchmarkBusy(false);
      }
    },
    [workspaceSettings, handleSaveWorkspaceSettings, uid, effectiveVendors, effectiveSnapshotsByVendor, pushToast]
  );

  const handlePurgeBenchmarks = useCallback(async () => {
    await handleToggleBenchmarkOptIn(
      false,
      workspaceSettings.workspaceVertical ?? 'foodservice',
      workspaceSettings.workspaceRegion ?? 'us_northeast'
    );
  }, [handleToggleBenchmarkOptIn, workspaceSettings.workspaceVertical, workspaceSettings.workspaceRegion]);

  // Live Shopify Admin Unit-Cost Push handler (Labs -> Margins & Shopify Bridge)
  const handlePushCostsToShopify = useCallback(
    async (
      items: { sku: string; newUnitCost: number }[]
    ): Promise<{ ok: boolean; updatedCount?: number; message: string }> => {
      try {
        const resp = await fetch('/api/shopify/push-costs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ items }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          mode?: string;
          updatedCount?: number;
          error?: string;
        };
        if (resp.ok && data.ok) {
          const count = data.updatedCount ?? items.length;
          pushToast({
            tone: 'success',
            title: 'Shopify Variant Costs Updated',
            detail: `Pushed ${count} verified unit cost(s) directly to Shopify Admin.`,
          });
          return {
            ok: true,
            updatedCount: count,
            message: `Updated ${count} variant unit cost(s) live in your connected Shopify store.`,
          };
        }
        return {
          ok: false,
          message:
            data.error ||
            'Shopify is not connected yet. Connect your Shopify store in Integrations to push unit costs live, or download the Shopify COGS CSV below.',
        };
      } catch {
        return {
          ok: false,
          message:
            'Could not reach Shopify Admin endpoint. Connect Shopify in Integrations or use the free Shopify COGS CSV export below.',
        };
      }
    },
    [pushToast]
  );

  const showLandingFrontDoor =
    !isAuthenticated && !dismissedLanding && !hasLocalChanges && !diffResult && !isCleanWorkspace;

  return (
    <MotionConfig reducedMotion="user">
      {showLandingFrontDoor ? (
        <LandingFrontDoor
          oldFile={oldFile}
          newFile={newFile}
          parsingSide={parsingSide}
          errorMessage={errorMessage}
          authBusy={authBusy}
          onSelectFile={(side, file) => {
            setActiveView('compare');
            void handleSelectFile(side, file);
          }}
          onRunSampleCompare={(dataset) => {
            setDismissedLanding(true);
            handleLoadSample(dataset);
            setActiveView('compare');
          }}
          onEnterWorkbench={(targetView = 'overview') => {
            setDismissedLanding(true);
            setActiveView(targetView);
          }}
          onRunQboAudit={() => {
            setDismissedLanding(true);
            setActiveView('invoices');
            void handleRunQbo90DayAudit();
          }}
          onSignIn={() => void signInWithGoogle()}
          onOpenLegalModal={(tab) => setTrustLegalTab(tab)}
        />
      ) : (
        <div className="min-h-screen flex rb-canvas-backdrop text-[#111318] rb-workbench-shell">
      <WorkspaceSidebar
        activeView={activeView}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        railTheme={railTheme}
        activeContextLabel={activeContextMeta.label}
        activeCurrency={activeContextMeta.currency}
        queueCount={actionQueue.length}
        compareChangeCount={
          diffResult ? diffResult.rows.filter((r) => r.status !== 'unchanged').length : null
        }
        vendorCount={vendors.length}
        invoiceOvercharge={pipelineInvoiceSummary.overcharge}
        invoiceCurrency={pipelineInvoiceSummary.currency}
        rfqSavings={pipelineRfqSummary.savings}
        rfqCurrency={pipelineRfqSummary.currency}
        marginBreachCount={pipelineMarginSummary.breachCount}
        openDisputesCount={openDisputesCount}
        pendingApprovalCount={executiveVerdict.pendingApprovalCount}
        teamSeatCount={orgMembers.length}
        planName={getPlanDefinition(organization.planTier).name}
        user={user}
        authReady={authReady}
        authBusy={authBusy}
        hasLocalChanges={hasLocalChanges}
        cloudSyncStatus={cloudSyncStatus}
        userMemberships={userMemberships}
        activeOrgId={activeOrgId}
        onSwitchWorkspace={handleSwitchWorkspace}
        onChangeView={handleNavigateView}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onToggleRailTheme={handleToggleRailTheme}
        onCloseMobile={() => setMobileNavOpen(false)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onSignIn={signInWithGoogle}
        onSignOut={signOutUser}
        onOpenProModal={() => handleNavigateView('billing')}
        onResetDemoSession={() => {
          handleResetDemoSession();
          pushToast({
            tone: 'info',
            title: 'Local demo session reset',
            detail: 'Restored default US/EU sample suppliers, invoices, and margins.',
          });
        }}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopContextBar
          activeView={activeView}
          activeContextLabel={activeContextMeta.label}
          activeCurrency={activeContextMeta.currency}
          activeRole={activeRole}
          onResetRoleToOwner={() => setActiveRole('owner')}
          vendors={effectiveVendors}
          selectedVendorId={selectedVendorId}
          onSwitchVendor={(vendorId) => {
            setSelectedVendorId(vendorId);
            setMarginSourcePreference('vendor_history');
            syncInvoiceToVendor(vendorId);
            if (uid) void ensureCloudVendorLoaded(vendorId);
          }}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onPrimaryAction={handleTopBarPrimaryAction}
        />

        <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 pb-10">
          {(authError || statusBanner) && (
            <div className="mt-4 space-y-2">
              {authError && (
                <div
                  role="alert"
                  className="px-4 py-2.5 bg-[#FFF1F2] border border-[#FECDD3] rounded-lg flex items-center justify-between gap-3 text-xs text-[#9F1239]"
                >
                  <span>{authError}</span>
                  <button
                    type="button"
                    onClick={clearAuthError}
                    aria-label="Dismiss authentication error"
                    className="p-1 hover:text-[#111318] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {statusBanner && (
                <div className="px-4 py-2.5 bg-white border border-[#BBF7D0] rounded-lg flex items-center justify-between gap-3 text-xs text-[#111318] shadow-xs">
                  <span className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                    {statusBanner}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStatusBanner(null)}
                    aria-label="Dismiss notification"
                    className="p-1 text-[#475569] hover:text-[#111318] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          <AnimatePresence mode="wait">
          <motion.div
            key={activeView}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
          {activeView === 'overview' ? (
            <OverviewWorkspace
              verdict={executiveVerdict}
              actionQueue={actionQueue}
              vendors={effectiveVendors}
              snapshotsByVendor={effectiveSnapshotsByVendor}
              volumesByVendor={volumesByVendor}
              hasActiveDiff={Boolean(diffResult)}
              activeCompareLabel={activeCompareSupplierLabel}
              isSamplePreview={
                !isAuthenticated &&
                !isCleanWorkspace &&
                !hasLocalChanges &&
                !(
                  diffResult &&
                  !SAMPLE_DATASETS.some(
                    (d) =>
                      d.oldFile.fileName === oldFile?.fileName && d.newFile.fileName === newFile?.fileName
                  )
                )
              }
              isCleanWorkspace={isCleanWorkspace}
              onStartCleanWorkspace={handleStartCleanWorkspace}
              onRestoreSamplePreview={handleResetDemoSession}
              onExecuteQueueAction={handleExecuteQueueAction}
              onNavigateView={handleNavigateView}
              onOpenVendor={(vendorId) => {
                setSelectedVendorId(vendorId);
                setMarginSourcePreference('vendor_history');
                syncInvoiceToVendor(vendorId);
                if (uid) void ensureCloudVendorLoaded(vendorId);
                setActiveView('vendors');
              }}
              onLoadUsSample={() => {
                handleLoadSample(SAMPLE_DATASETS[0]);
                setActiveView('compare');
              }}
              onLoadEuSample={() => {
                handleLoadSample(SAMPLE_DATASETS[1]);
                setActiveView('compare');
              }}
            />
          ) : activeView === 'vendors' ? (
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-[#475569]">
                  Loading Vendors workspace...
                </div>
              }
            >
              <VendorWorkspace
                isAuthenticated={isAuthenticated}
                userEmail={user?.email}
                loadingVendors={loadingVendors}
                loadingDetail={loadingDetail}
                seedingSamples={seedingSamples}
                vendors={vendors}
                selectedVendorId={selectedVendorId}
                snapshotsByVendor={snapshotsByVendor}
                volumesByVendor={volumesByVendor}
                workspaceSettings={workspaceSettings}
                benchmarkPool={benchmarkPool}
                benchmarkBusy={benchmarkBusy}
                onToggleBenchmarkOptIn={handleToggleBenchmarkOptIn}
                onPurgeBenchmarks={handlePurgeBenchmarks}
                onSignIn={signInWithGoogle}
                onSelectVendor={(id) => {
                  setSelectedVendorId(id);
                  setMarginSourcePreference('vendor_history');
                  syncInvoiceToVendor(id);
                  if (uid) void ensureCloudVendorLoaded(id);
                }}
                onOpenCreateVendor={() => setSaveModalMode('create_vendor_only')}
                onSeedSampleVendors={handleSeedSampleVendors}
                onStartCleanWorkspace={handleStartCleanWorkspace}
                onUploadNextAgainstLatest={handleUploadNextAgainstLatest}
                onCompareTwoSnapshots={handleCompareTwoSnapshots}
                onDeleteSnapshot={handleDeleteSnapshot}
                onDeleteVendor={handleDeleteVendor}
                onSaveSkuVolume={handleSaveSkuVolume}
                onInspectSkuHistory={(vendor, skuHistory) => {
                  setSelectedRowId(null);
                  setStandaloneSkuInspect({
                    vendorId: vendor.id,
                    normalizedSku: skuHistory.normalizedSku,
                  });
                }}
                onUpdateVendorNotes={handleUpdateVendorNotes}
              />
            </Suspense>
          ) : activeView === 'invoices' ? (
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-[#475569]">
                  Loading Invoice Guard workspace...
                </div>
              }
            >
              <InvoiceGuardWorkspace
                vendors={effectiveVendors}
                snapshotsByVendor={effectiveSnapshotsByVendor}
                liveDiffRateCard={liveDiffRateCard}
                liveDiffLabel={activeCompareSupplierLabel}
                selectedVendorId={invoiceVendorId}
                selectedRateCardId={invoiceRateCardId}
                invoiceNumber={invoiceNumber}
                invoiceDate={invoiceDate}
                invoiceLines={invoiceLines}
                settings={workspaceSettings}
                isAuthenticated={isAuthenticated}
                auditHistory={invoiceAuditHistory}
                onSaveAuditToLedger={handleSaveAuditToLedger}
                onUpdateAuditStatus={handleUpdateAuditLedgerStatus}
                onDeleteAuditFromLedger={handleDeleteAuditFromLedger}
                onReloadAuditLines={handleReloadAuditLines}
                onAiExtractionComplete={incrementAiUsage}
                fxRatesToUsd={fxState.ratesToUsd}
                onLoadBaselineForActiveRateCard={handleLoadBaselineForActiveRateCard}
                onSelectVendor={(vendorId) => {
                  if (vendorId !== LIVE_DIFF_RATECARD_ID) {
                    setSelectedVendorId(vendorId);
                    if (uid) void ensureCloudVendorLoaded(vendorId);
                  }
                  syncInvoiceToVendor(vendorId);
                }}
                onSelectRateCard={(rateCardId) => setInvoiceRateCardId(rateCardId)}
                onChangeInvoiceNumber={setInvoiceNumber}
                onChangeInvoiceDate={setInvoiceDate}
                onChangeInvoiceLines={setInvoiceLines}
                onLoadSampleForActiveRateCard={() =>
                  syncInvoiceToVendor(invoiceVendorId, invoiceRateCardId)
                }
                onSaveSettings={handleSaveWorkspaceSettings}
                onLogDispute={handleLogDispute}
                onOpenDisputes={handleOpenDisputes}
                googleWorkspaceConnected={workspaceConnected}
                onOpenGoogleImport={(onFilePicked) =>
                  setGoogleImportModalState({
                    title: 'Import Supplier Invoice from Drive or Gmail',
                    onFilePicked,
                  })
                }
                onSendGmailMessage={handleSendGmailMessage}
                onOpenSettings={() => handleNavigateView('settings')}
                onNavigateCompare={() => handleNavigateView('compare')}
                syncedBills={syncedBills}
                qboConnected={qboConnected}
                qboSyncing={qboSyncing}
                qboSyncNotice={qboSyncNotice}
                onRunQbo90DayAudit={handleRunQbo90DayAudit}
                onAuditSyncedBill={handleAuditSyncedBill}
              />
            </Suspense>
          ) : activeView === 'rfq' ? (
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-[#475569]">
                  Loading RFQ Leveling workspace...
                </div>
              }
            >
              <RfqLevelingWorkspace
                basket={rfqBasket}
                quotes={rfqQuotes}
                sourceLabel={rfqSourceLabel}
                hasLiveDiff={Boolean(diffResult)}
                liveDiffLabel={activeCompareSupplierLabel}
                settings={workspaceSettings}
                fxState={fxState}
                fxRefreshing={fxRefreshing}
                vendors={effectiveVendors}
                snapshotsByVendor={effectiveSnapshotsByVendor}
                savedScenarios={savedRfqScenarios}
                onSaveScenario={handleSaveRfqScenario}
                onDeleteScenario={handleDeleteRfqScenario}
                onLoadScenario={handleLoadRfqScenario}
                onRefreshFx={handleRefreshFx}
                onChangeBasket={setRfqBasket}
                onChangeQuotes={setRfqQuotes}
                onPullFromCompare={handleHandoffCompareToRfq}
                onResetSampleRfq={handleResetSampleRfq}
                onSaveSettings={handleSaveWorkspaceSettings}
                onAiExtractionComplete={incrementAiUsage}
              />
            </Suspense>
          ) : activeView === 'margins' ? (
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-[#475569]">
                  Loading Margin Guard workspace...
                </div>
              }
            >
              <MarginErpWorkspace
                vendorName={marginCostContext.vendorName}
                currency={marginCostContext.currency}
                sourceType={marginCostContext.sourceType}
                autoProjected={resolvedMarginProducts.autoProjected}
                hasLiveDiff={Boolean(diffResult)}
                products={resolvedMarginProducts.products}
                costByNormalizedSku={marginCostContext.costByNormalizedSku}
                availableSupplierSkus={marginCostContext.availableSupplierSkus}
                settings={workspaceSettings}
                skuCrosswalk={skuCrosswalk}
                onSaveSkuCrosswalk={handleSaveSkuCrosswalk}
                onChangeProducts={handleChangeMarginProducts}
                onSwitchSource={setMarginSourcePreference}
                onSaveSettings={handleSaveWorkspaceSettings}
                onOpenSettings={() => handleNavigateView('settings')}
                onPushCostsToShopify={handlePushCostsToShopify}
              />
            </Suspense>
          ) : activeView === 'disputes' ? (
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-[#475569]">
                  Loading Disputes workspace...
                </div>
              }
            >
              <DisputesWorkspace
                disputes={disputes}
                vendors={effectiveVendors}
                baseCurrency={workspaceSettings.baseCurrency || 'USD'}
                fxToUsd={fxState.ratesToUsd}
                highlightedDisputeId={highlightedDisputeId}
                isAuthenticated={isAuthenticated}
                activeRole={activeRole}
                organization={organization}
                qboConnected={qboConnected}
                onNavigateTeam={() => handleNavigateView('team')}
                onOpenSettings={() => handleNavigateView('settings')}
                onCreateDispute={handleLogDispute}
                onUpdateNegotiation={handleUpdateDisputeNegotiation}
                onUpdateApproval={handleUpdateDisputeApproval}
                onPostQboVendorCredit={handlePostQboVendorCredit}
                onDeleteDispute={handleDeleteDispute}
              />
            </Suspense>
          ) : activeView === 'team' ? (
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-[#475569]">
                  Loading Team &amp; Approvals...
                </div>
              }
            >
              <TeamApprovalsWorkspace
                organization={organization}
                members={orgMembers}
                auditLogs={auditLogs}
                disputes={disputes}
                activeRole={activeRole}
                isAuthenticated={isAuthenticated}
                isSharedWorkspace={isSharedWorkspace}
                onChangeActiveRole={setActiveRole}
                onInviteMember={handleInviteMember}
                onChangeMemberRole={handleChangeMemberRole}
                onRemoveMember={handleRemoveMember}
                onUpdatePolicy={handleUpdateOrgPolicy}
                onApproveDispute={handleUpdateDisputeApproval}
                onOpenDisputes={handleOpenDisputes}
                onOpenBilling={() => handleNavigateView('billing')}
              />
            </Suspense>
          ) : activeView === 'billing' ? (
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-[#475569]">
                  Loading Billing &amp; Plans...
                </div>
              }
            >
              <BillingWorkspace
                organization={organization}
                activeRole={activeRole}
                vendorCount={vendors.length}
                monthlyAiExtractions={workspaceSettings.monthlyAiExtractions ?? 0}
                seatCount={orgMembers.length}
                userEmail={user?.email ?? undefined}
                onChangeOrgPlan={handleChangeOrgPlan}
                onOpenDataSovereigntyModal={() => handleOpenProModal(undefined, 'sovereignty')}
                onOpenTeam={() => handleNavigateView('team')}
                onOpenLegalModal={(tab) => setTrustLegalTab(tab)}
              />
            </Suspense>
          ) : activeView === 'settings' ? (
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-[#475569]">
                  Loading Settings &amp; Integrations...
                </div>
              }
            >
              <SettingsIntegrationsWorkspace
                settings={workspaceSettings}
                isAuthenticated={isAuthenticated}
                userEmail={user?.email}
                workspaceConnected={workspaceConnected}
                workspaceBusy={workspaceBusy}
                workspaceError={workspaceError}
                fxState={fxState}
                fxRefreshing={fxRefreshing}
                isSamplePreview={
                  !isAuthenticated &&
                  !isCleanWorkspace &&
                  !hasLocalChanges &&
                  !(
                    diffResult &&
                    !SAMPLE_DATASETS.some(
                      (d) =>
                        d.oldFile.fileName === oldFile?.fileName && d.newFile.fileName === newFile?.fileName
                    )
                  )
                }
                isCleanWorkspace={isCleanWorkspace}
                onSaveSettings={handleSaveWorkspaceSettings}
                onConnectGoogleWorkspace={connectGoogleWorkspace}
                onDisconnectGoogleWorkspace={disconnectGoogleWorkspace}
                onRefreshFx={handleRefreshFx}
                onExportWorkspaceBackup={handleExportBackup}
                onImportWorkspaceBackup={async (file) => {
                  const res = await handleImportBackupFile(file);
                  if (!res.success) {
                    throw new Error(res.error || 'Could not import backup JSON file.');
                  }
                }}
                onStartCleanWorkspace={handleStartCleanWorkspace}
                onRestoreSamplePreview={handleResetDemoSession}
                onEraseAllData={async () => {
                  const res = await handleDeleteAllData();
                  if (!res.success) {
                    throw new Error(res.error || 'Could not erase workspace data.');
                  }
                }}
                webhookDeliveries={webhookDeliveries}
                onRecordWebhookDelivery={recordWebhookDelivery}
              />
            </Suspense>
          ) : activeView === 'guides' ? (
            <Suspense
              fallback={
                <div className="py-12 text-center text-xs text-[#475569]">
                  Loading Playbooks...
                </div>
              }
            >
              <GuidesHubView
                selectedSlug={selectedGuideSlug}
                onSelectSlug={(slug) => setSelectedGuideSlug(slug)}
                onLaunchGuideTarget={handleLaunchGuideTarget}
                onOpenPlans={() => handleNavigateView('billing')}
              />
            </Suspense>
          ) : (
          <>
            {activeCompareVendor && (
              <div className="mt-5 px-4 py-2.5 rb-surface rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-display font-semibold text-[#0D6E66]">
                    Vendor Workspace Active:
                  </span>
                  <span className="font-semibold text-[#111318]">{activeCompareVendor.name}</span>
                  <span className="font-mono text-[#475569]">({activeCompareVendor.currency})</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedVendorId(activeCompareVendor.id);
                      setActiveView('vendors');
                    }}
                    className="inline-flex items-center gap-1 font-medium text-[#111318] hover:text-[#0D6E66] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    View 12-Month History
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveCompareVendorId(null)}
                    className="text-[#475569] hover:text-[#111318] cursor-pointer"
                  >
                    Unlink
                  </button>
                </div>
              </div>
            )}

            <UploadPanel
              oldFile={oldFile}
              newFile={newFile}
              parsingSide={parsingSide}
              aiExtractingSide={aiExtractingSide}
              errorMessage={errorMessage}
              onSelectFile={handleSelectFile}
              onPasteTable={handlePasteTable}
              onOpenGoogleImport={(side) =>
                setGoogleImportModalState({
                  title:
                    side === 'old'
                      ? 'Import Baseline Price List from Drive or Gmail'
                      : 'Import Updated Price List from Drive or Gmail',
                  onFilePicked: (file) => void handleSelectFile(side, file),
                })
              }
              onRemoveFile={handleRemoveFile}
              onSwapFiles={handleSwapFiles}
              onChangeSheet={handleChangeSheet}
              onTriggerAiPdf={handleTriggerAiPdf}
              onLoadSample={handleLoadSample}
              onDismissError={() => setErrorMessage(null)}
            />

            {diffResult ? (
              <div className="mt-2">
                {oldMapping.price === null || newMapping.price === null ? (
                  <div className="p-6 bg-white border border-[#FDE68A] rounded-xl text-center space-y-3">
                    <p className="text-sm font-semibold text-[#111318]">
                      Price column could not be auto-detected on one of your files
                    </p>
                    <p className="text-xs text-[#475569]">
                      Open the Column Mapping drawer to pick the header row and price column
                      manually.
                    </p>
                    <button
                      type="button"
                      onClick={() => setMappingDrawerOpen(true)}
                      className="rb-btn-primary px-5 py-2 text-xs font-medium rounded-lg cursor-pointer"
                    >
                      Map Columns Now
                    </button>
                  </div>
                ) : (
                  <>
                    <SummaryStrip
                      key={`${oldFile?.fileName ?? 'old'}:${oldFile?.activeSheetIndex ?? 0}::${newFile?.fileName ?? 'new'}:${newFile?.activeSheetIndex ?? 0}::${diffResult.summary.totalCompared}`}
                      summary={diffResult.summary}
                      activeTab={activeTab}
                      oldFileName={oldFile?.fileName}
                      newFileName={newFile?.fileName}
                      onQuickFilter={(tab) => setActiveTab(tab)}
                      normalizeDiffCurrency={normalizeDiffCurrency}
                      onToggleNormalizeDiffCurrency={(targetCurrency) =>
                        setNormalizeDiffCurrency(targetCurrency ?? '')
                      }
                      extractionDiagnostics={newFile?.extractionDiagnostics || oldFile?.extractionDiagnostics}
                    />
                    <DiffWorkspace
                      diff={diffResult}
                      activeTab={activeTab}
                      selectedRowId={selectedRowId}
                      onChangeTab={setActiveTab}
                      onSelectRow={(row) => {
                        setStandaloneSkuInspect(null);
                        setSelectedRowId(row.id);
                      }}
                      onOpenMappingDrawer={() => setMappingDrawerOpen(true)}
                      onDownloadCsv={handleDownloadCsv}
                      onOpenAuditBrief={() => setAuditBriefOpen(true)}
                      onOpenPushbackEmail={(selectedRowIds) => {
                        setEmailSelectedIds(
                          selectedRowIds && selectedRowIds.length > 0 ? selectedRowIds : null
                        );
                        setEmailModalOpen(true);
                      }}
                      onConfirmFuzzyMatch={(oldRowId, newRowId) => {
                        setConfirmedFuzzyMatches((prev) => ({ ...prev, [oldRowId]: newRowId }));
                      }}
                      onDismissFuzzyMatch={(oldRowId, newRowId) => {
                        setDismissedFuzzyPairs((prev) => [...prev, `${oldRowId}::${newRowId}`]);
                      }}
                      onOpenSaveSnapshot={() => setSaveModalMode('save_catalog')}
                      onCopySku={(sku) =>
                        pushToast({
                          tone: 'info',
                          title: `Copied ${sku} to clipboard`,
                        })
                      }
                      activeVendorName={activeCompareVendor?.name ?? null}
                      onVisibleRowIdsChange={setVisibleDiffRowIds}
                      onHandoffToInvoices={handleHandoffCompareToInvoices}
                      onHandoffToMargins={handleHandoffCompareToMargins}
                      onHandoffToRfq={handleHandoffCompareToRfq}
                      googleWorkspaceConnected={workspaceConnected}
                      onExportGoogleSheet={handleExportDiffToGoogleSheet}
                    />
                  </>
                )}
              </div>
            ) : (
              <div className="mt-2 px-5 py-4 bg-[#111318] text-white rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-display font-semibold text-white">Free Price Checker → Live AP Guard: </span>
                  <span className="text-[#94A3B8]">
                    Drop two supplier price lists above with zero login, or audit your last 90 days
                    of QuickBooks bills for silent overcharges.
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('invoices');
                      void handleRunQbo90DayAudit();
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Audit 90 Days of QuickBooks Bills
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadSample(SAMPLE_DATASETS[0])}
                    className="rb-btn-primary px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    Run Sample Diff Now
                  </button>
                </div>
              </div>
            )}

            <div className="mt-5 px-4 py-3 rounded-xl bg-white border border-[#E2E6EE] flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
              <span>
                Need help with pack-size math, EU decimal commas, SKU drift, or scanned PDFs?
              </span>
              <button
                type="button"
                onClick={() => handleNavigateView('guides')}
                className="inline-flex items-center gap-1 font-medium text-[#0D6E66] hover:underline whitespace-nowrap cursor-pointer"
              >
                Open Playbooks
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}
          </motion.div>
          </AnimatePresence>
      </main>

        <footer className="border-t border-[#E2E6EE] bg-[#F8F9FB] mt-8 print:hidden">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#475569]">
            <div className="font-display font-medium text-[#475569]">
              RateBook · Procurement Cost Intelligence &amp; Audit Workbench
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                className="hover:text-[#111318] transition-colors cursor-pointer"
              >
                Quick Search (⌘K)
              </button>
              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                className="hover:text-[#111318] transition-colors cursor-pointer"
              >
                Shortcuts (?)
              </button>
              <button
                type="button"
                onClick={() => handleNavigateView('guides')}
                className="hover:text-[#111318] transition-colors cursor-pointer"
              >
                Playbooks
              </button>
              <button
                type="button"
                onClick={() => handleNavigateView('team')}
                className="hover:text-[#111318] transition-colors cursor-pointer"
              >
                Team &amp; Approvals
              </button>
              <button
                type="button"
                onClick={() => handleNavigateView('billing')}
                className="hover:text-[#0D6E66] font-medium transition-colors cursor-pointer"
              >
                Billing &amp; Plans
              </button>
              <button
                type="button"
                onClick={() => setTrustLegalTab('privacy')}
                className="hover:text-[#111318] transition-colors cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setTrustLegalTab('terms')}
                className="hover:text-[#111318] transition-colors cursor-pointer"
              >
                Terms
              </button>
              <button
                type="button"
                onClick={() => setTrustLegalTab('security')}
                className="hover:text-[#0D6E66] transition-colors cursor-pointer"
              >
                Security
              </button>
            </div>
          </div>
        </footer>
      </div>

      <ActionToastStack toasts={toasts} onDismiss={dismissToast} />

      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
        </Suspense>
      )}

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            isOpen={commandPaletteOpen}
            entries={commandPaletteEntries}
            onSelect={handleSelectCommandEntry}
            onClose={() => setCommandPaletteOpen(false)}
          />
        </Suspense>
      )}

      {(selectedRow || inspectedSkuHistory) && (
        <Suspense fallback={null}>
          <RowInspectorDrawer
            row={selectedRow}
            skuHistory={inspectedSkuHistory}
            vendorName={inspectedVendor?.name ?? null}
            monthlyQtyMap={effectiveMonthlyQtyMap}
            canStepPrev={selectedRowIndex > 0}
            canStepNext={selectedRowIndex >= 0 && selectedRowIndex < drawerOrderedRows.length - 1}
            onStepRow={handleStepInspectedRow}
            onChangeMonthlyQty={(rowKey, qty, persistNow, rawSku) => {
              setLocalMonthlyQtyMap((prev) => ({ ...prev, [rowKey]: qty }));
              if (inspectedVendorId) {
                const normKey =
                  inspectedSkuHistory?.normalizedSku ?? normalizeSku(rawSku || rowKey) ?? rowKey;
                if (persistNow) {
                  void handleSaveSkuVolume(inspectedVendorId, normKey, rawSku || rowKey, qty);
                } else {
                  setVolumesByVendor((prev) => ({
                    ...prev,
                    [inspectedVendorId]: {
                      ...(prev[inspectedVendorId] ?? {}),
                      [normKey]: qty,
                    },
                  }));
                }
              }
            }}
            onSaveMatchToCrosswalk={(oldSku, newSku, productName) => {
              const normOld = normalizeSku(oldSku);
              const nextEntry: SkuCrosswalkEntry = {
                storeSku: oldSku,
                supplierSku: newSku,
                note: productName ? `Confirmed rename (${productName})` : 'Confirmed SKU rename',
                updatedAtIso: new Date().toISOString().slice(0, 10),
              };
              const nextList = [
                nextEntry,
                ...skuCrosswalk.filter((e) => normalizeSku(e.storeSku) !== normOld),
              ];
              handleSaveSkuCrosswalk(nextList);
            }}
            onClose={() => {
              setSelectedRowId(null);
              setStandaloneSkuInspect(null);
            }}
          />
        </Suspense>
      )}

      {mappingDrawerOpen && (
        <Suspense fallback={null}>
          <ColumnMappingDrawer
            isOpen={mappingDrawerOpen}
            oldFile={oldFile}
            newFile={newFile}
            oldMapping={oldMapping}
            newMapping={newMapping}
            onUpdateHeaderRow={handleUpdateHeaderRow}
            onUpdateMapping={handleUpdateMapping}
            onClose={() => setMappingDrawerOpen(false)}
          />
        </Suspense>
      )}

      {auditBriefOpen && diffResult && (
        <Suspense fallback={null}>
          <ExecutiveAuditBriefModal
            isOpen={auditBriefOpen}
            diff={diffResult}
            supplierName={activeCompareSupplierLabel}
            oldFileName={oldFile?.fileName ?? 'Baseline'}
            newFileName={newFile?.fileName ?? 'Updated'}
            onClose={() => setAuditBriefOpen(false)}
          />
        </Suspense>
      )}

      {emailModalOpen && (
        <Suspense fallback={null}>
          <PushbackEmailModal
            isOpen={emailModalOpen}
            rows={
              diffResult
                ? emailSelectedIds && emailSelectedIds.length > 0
                  ? diffResult.rows.filter((r) => emailSelectedIds.includes(r.id))
                  : diffResult.rows
                : []
            }
            selectedCount={emailSelectedIds ? emailSelectedIds.length : 0}
            supplierLabel={activeCompareSupplierLabel}
            vendorId={activeCompareVendor?.id}
            currency={diffResult?.summary.primaryCurrency || 'USD'}
            defaultRecipientEmail={activeCompareVendor?.contactEmail ?? ''}
            googleWorkspaceConnected={workspaceConnected}
            onSendGmail={handleSendGmailMessage}
            onLogDispute={handleLogDispute}
            onOpenDisputes={handleOpenDisputes}
            onClose={() => {
              setEmailModalOpen(false);
              setEmailSelectedIds(null);
            }}
          />
        </Suspense>
      )}

      {googleImportModalState && (
        <Suspense fallback={null}>
          <GoogleImportModal
            open={Boolean(googleImportModalState)}
            title={googleImportModalState.title}
            workspaceToken={workspaceToken}
            workspaceBusy={workspaceBusy}
            workspaceError={workspaceError}
            onConnectWorkspace={connectGoogleWorkspace}
            onClose={() => setGoogleImportModalState(null)}
            onFileSelected={(file) => {
              const handler = googleImportModalState.onFilePicked;
              setGoogleImportModalState(null);
              handler(file);
            }}
          />
        </Suspense>
      )}

      {saveModalMode !== null && (
        <Suspense fallback={null}>
          <SaveSnapshotModal
            isOpen={saveModalMode !== null}
            mode={saveModalMode ?? 'save_catalog'}
            isAuthenticated={isAuthenticated}
            vendors={vendors}
            defaultVendorId={activeCompareVendorId ?? selectedVendorId}
            defaultFileName={newFile?.fileName ?? oldFile?.fileName}
            defaultCurrency={
              diffResult?.summary.primaryCurrency ||
              newFile?.detectedCurrency ||
              oldFile?.detectedCurrency ||
              'USD'
            }
            hasBothFiles={Boolean(oldFile && newFile)}
            onSignIn={signInWithGoogle}
            onSubmitNewVendor={handleCreateVendor}
            onSubmitSaveCatalog={handleSaveCatalogToVendor}
            onClose={() => setSaveModalMode(null)}
          />
        </Suspense>
      )}

      {proModalOpen && (
        <Suspense fallback={null}>
          <ProWaitlistModal
            isOpen={proModalOpen}
            initialTab={proInitialTab}
            planTier={organization.planTier}
            defaultFeature={proDefaultFeature}
            vendorCount={vendors.length}
            disputeCount={openDisputesCount}
            monthlyAiExtractions={workspaceSettings.monthlyAiExtractions ?? 0}
            onClose={() => setProModalOpen(false)}
            onExportBackup={handleExportBackup}
            onImportBackupFile={handleImportBackupFile}
            onDeleteAllData={handleDeleteAllData}
          />
        </Suspense>
      )}
        </div>
      )}

      <TrustLegalModal
        isOpen={trustLegalTab !== null}
        initialTab={trustLegalTab ?? 'security'}
        onClose={() => setTrustLegalTab(null)}
      />
    </MotionConfig>
  );
}
