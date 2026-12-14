import type { InvoiceAuditHistoryRecord } from './invoiceGuard';
import type { SkuCrosswalkEntry, StoreProductRecord } from './marginAndErp';
import type { PersistedInvoiceDraft } from './pipelineAdapters';
import type { RfqBasketRequirement, RfqVendorQuote, SavedRfqScenario } from './rfqLeveling';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  type DisputeRecord,
  type WorkspaceSettingsRecord,
} from './sampleSuiteData';
import type { CatalogSnapshotRecord, VendorRecord } from './vendorHistory';

export interface WorkspaceDraftsBundle {
  rfqBasket: RfqBasketRequirement[];
  rfqQuotes: RfqVendorQuote[];
  rfqSourceLabel: string | null;
  savedRfqScenarios: SavedRfqScenario[];
  storeProducts: StoreProductRecord[];
  skuCrosswalk: SkuCrosswalkEntry[];
  invoiceDraft: PersistedInvoiceDraft | null;
  invoiceAuditHistory: InvoiceAuditHistoryRecord[];
}

export interface WorkspaceBackupBundle {
  app: 'RateBook';
  version: 1;
  format: 'ratebook_workspace_backup';
  exportedAtIso: string;
  checksum: string;
  vendors: VendorRecord[];
  snapshotsByVendor: Record<string, CatalogSnapshotRecord[]>;
  volumesByVendor: Record<string, Record<string, number>>;
  disputes: DisputeRecord[];
  workspaceSettings: WorkspaceSettingsRecord;
  rfqBasket: RfqBasketRequirement[];
  rfqQuotes: RfqVendorQuote[];
  rfqSourceLabel: string | null;
  savedRfqScenarios: SavedRfqScenario[];
  storeProducts: StoreProductRecord[];
  skuCrosswalk: SkuCrosswalkEntry[];
  invoiceDraft: PersistedInvoiceDraft | null;
  invoiceAuditHistory: InvoiceAuditHistoryRecord[];
  drafts: WorkspaceDraftsBundle;
}

export function buildWorkspaceBackupBundle(input: {
  vendors: VendorRecord[];
  snapshotsByVendor: Record<string, CatalogSnapshotRecord[]>;
  volumesByVendor: Record<string, Record<string, number>>;
  disputes: DisputeRecord[];
  workspaceSettings: WorkspaceSettingsRecord;
  rfqBasket?: RfqBasketRequirement[];
  rfqQuotes?: RfqVendorQuote[];
  rfqSourceLabel?: string | null;
  savedRfqScenarios?: SavedRfqScenario[];
  storeProducts?: StoreProductRecord[];
  skuCrosswalk?: SkuCrosswalkEntry[];
  invoiceDraft?: PersistedInvoiceDraft | null;
  invoiceAuditHistory?: InvoiceAuditHistoryRecord[];
  drafts?: Partial<WorkspaceDraftsBundle>;
}): WorkspaceBackupBundle {
  const d = input.drafts || {};
  const rfqBasket = d.rfqBasket ?? input.rfqBasket ?? [];
  const rfqQuotes = d.rfqQuotes ?? input.rfqQuotes ?? [];
  const rfqSourceLabel = d.rfqSourceLabel ?? input.rfqSourceLabel ?? null;
  const savedRfqScenarios = d.savedRfqScenarios ?? input.savedRfqScenarios ?? [];
  const storeProducts = d.storeProducts ?? input.storeProducts ?? [];
  const skuCrosswalk = d.skuCrosswalk ?? input.skuCrosswalk ?? [];
  const invoiceDraft = d.invoiceDraft ?? input.invoiceDraft ?? null;
  const invoiceAuditHistory = d.invoiceAuditHistory ?? input.invoiceAuditHistory ?? [];

  const draftsBundle: WorkspaceDraftsBundle = {
    rfqBasket,
    rfqQuotes,
    rfqSourceLabel,
    savedRfqScenarios,
    storeProducts,
    skuCrosswalk,
    invoiceDraft,
    invoiceAuditHistory,
  };

  const vendors = input.vendors.filter((v) => !v.isSamplePreview);
  const now = new Date().toISOString();
  // Deterministic lightweight checksum
  const seed = `${vendors.length}:${Object.keys(input.snapshotsByVendor || {}).length}:${input.disputes.length}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  const checksum = `rbk_${Math.abs(hash).toString(16)}`;

  return {
    app: 'RateBook',
    version: 1,
    format: 'ratebook_workspace_backup',
    exportedAtIso: now,
    checksum,
    vendors,
    snapshotsByVendor: input.snapshotsByVendor || {},
    volumesByVendor: input.volumesByVendor || {},
    disputes: input.disputes || [],
    workspaceSettings: input.workspaceSettings || DEFAULT_WORKSPACE_SETTINGS,
    rfqBasket,
    rfqQuotes,
    rfqSourceLabel,
    savedRfqScenarios,
    storeProducts,
    skuCrosswalk,
    invoiceDraft,
    invoiceAuditHistory,
    drafts: draftsBundle,
  };
}

export function parseWorkspaceBackupJson(rawText: string): WorkspaceBackupBundle {
  if (!rawText || !rawText.trim()) {
    throw new Error('Backup file is empty.');
  }
  if (rawText.length > 15_000_000) {
    throw new Error('Backup file exceeds the 15 MB safety limit.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`Failed to parse backup JSON: ${err instanceof Error ? err.message : 'Invalid JSON'}`);
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup root must be a valid JSON object.');
  }

  const obj = parsed as Record<string, unknown>;
  const isRateBook =
    obj.app === 'RateBook' ||
    obj.format === 'ratebook_workspace_backup' ||
    (Array.isArray(obj.vendors) && typeof obj.snapshotsByVendor === 'object');

  if (!isRateBook) {
    throw new Error('This file is not a valid RateBook workspace backup.');
  }

  const vendors = Array.isArray(obj.vendors) ? (obj.vendors as VendorRecord[]) : [];
  const snapshotsByVendor =
    obj.snapshotsByVendor && typeof obj.snapshotsByVendor === 'object'
      ? (obj.snapshotsByVendor as Record<string, CatalogSnapshotRecord[]>)
      : {};
  const volumesByVendor =
    obj.volumesByVendor && typeof obj.volumesByVendor === 'object'
      ? (obj.volumesByVendor as Record<string, Record<string, number>>)
      : {};
  const disputes = Array.isArray(obj.disputes) ? (obj.disputes as DisputeRecord[]) : [];
  const rawSettings =
    obj.workspaceSettings && typeof obj.workspaceSettings === 'object'
      ? (obj.workspaceSettings as Partial<WorkspaceSettingsRecord>)
      : {};
  const workspaceSettings: WorkspaceSettingsRecord = {
    ...DEFAULT_WORKSPACE_SETTINGS,
    ...rawSettings,
  };

  const rawDrafts = (obj.drafts && typeof obj.drafts === 'object' ? obj.drafts : {}) as Record<string, unknown>;

  const rfqBasket = Array.isArray(rawDrafts.rfqBasket)
    ? (rawDrafts.rfqBasket as RfqBasketRequirement[])
    : Array.isArray(obj.rfqBasket)
      ? (obj.rfqBasket as RfqBasketRequirement[])
      : [];

  const rfqQuotes = Array.isArray(rawDrafts.rfqQuotes)
    ? (rawDrafts.rfqQuotes as RfqVendorQuote[])
    : Array.isArray(obj.rfqQuotes)
      ? (obj.rfqQuotes as RfqVendorQuote[])
      : [];

  const rfqSourceLabel =
    typeof rawDrafts.rfqSourceLabel === 'string'
      ? rawDrafts.rfqSourceLabel
      : typeof obj.rfqSourceLabel === 'string'
        ? obj.rfqSourceLabel
        : null;

  const savedRfqScenarios = Array.isArray(rawDrafts.savedRfqScenarios)
    ? (rawDrafts.savedRfqScenarios as SavedRfqScenario[])
    : Array.isArray(obj.savedRfqScenarios)
      ? (obj.savedRfqScenarios as SavedRfqScenario[])
      : [];

  const storeProducts = Array.isArray(rawDrafts.storeProducts)
    ? (rawDrafts.storeProducts as StoreProductRecord[])
    : Array.isArray(obj.storeProducts)
      ? (obj.storeProducts as StoreProductRecord[])
      : [];

  const skuCrosswalk = Array.isArray(rawDrafts.skuCrosswalk)
    ? (rawDrafts.skuCrosswalk as SkuCrosswalkEntry[])
    : Array.isArray(obj.skuCrosswalk)
      ? (obj.skuCrosswalk as SkuCrosswalkEntry[])
      : [];

  const invoiceDraft =
    rawDrafts.invoiceDraft && typeof rawDrafts.invoiceDraft === 'object'
      ? (rawDrafts.invoiceDraft as PersistedInvoiceDraft)
      : obj.invoiceDraft && typeof obj.invoiceDraft === 'object'
        ? (obj.invoiceDraft as PersistedInvoiceDraft)
        : null;

  const invoiceAuditHistory = Array.isArray(rawDrafts.invoiceAuditHistory)
    ? (rawDrafts.invoiceAuditHistory as InvoiceAuditHistoryRecord[])
    : Array.isArray(obj.invoiceAuditHistory)
      ? (obj.invoiceAuditHistory as InvoiceAuditHistoryRecord[])
      : [];

  const draftsBundle: WorkspaceDraftsBundle = {
    rfqBasket,
    rfqQuotes,
    rfqSourceLabel,
    savedRfqScenarios,
    storeProducts,
    skuCrosswalk,
    invoiceDraft,
    invoiceAuditHistory,
  };

  return {
    app: 'RateBook',
    version: 1,
    format: 'ratebook_workspace_backup',
    exportedAtIso: typeof obj.exportedAtIso === 'string' ? obj.exportedAtIso : new Date().toISOString(),
    checksum: typeof obj.checksum === 'string' ? obj.checksum : 'rbk_legacy',
    vendors,
    snapshotsByVendor,
    volumesByVendor,
    disputes,
    workspaceSettings,
    rfqBasket,
    rfqQuotes,
    rfqSourceLabel,
    savedRfqScenarios,
    storeProducts,
    skuCrosswalk,
    invoiceDraft,
    invoiceAuditHistory,
    drafts: draftsBundle,
  };
}
