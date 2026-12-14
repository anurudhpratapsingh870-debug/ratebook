import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Calendar,
  Cloud,
  Database,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderPlus,
  GitCompare,
  Key,
  Lock,
  Search,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  decryptVaultNote,
  encryptVaultNote,
  isVaultEncrypted,
} from '../lib/vaultCrypto';
import {
  BENCHMARK_REGIONS,
  BENCHMARK_VERTICALS,
  computeSkuPeerBenchmarks,
  MIN_COHORT_BUYERS,
  type AnonymizedBenchmarkContribution,
  type BenchmarkRegion,
  type BenchmarkVertical,
} from '../lib/benchmarkEngine';
import { formatCurrencyValue } from '../lib/diffEngine';
import type { WorkspaceSettingsRecord } from '../lib/sampleSuiteData';
import {
  computeVendorInflationSummary,
  sortSnapshotsChronologically,
  type CatalogSnapshotRecord,
  type SkuHistorySummary,
  type VendorRecord,
} from '../lib/vendorHistory';
import { ConfirmActionButton } from './ConfirmActionButton';
import { PriceSparkline } from './PriceSparkline';

interface VendorWorkspaceProps {
  isAuthenticated: boolean;
  userEmail?: string | null;
  loadingVendors: boolean;
  loadingDetail: boolean;
  seedingSamples: boolean;
  vendors: VendorRecord[];
  selectedVendorId: string | null;
  snapshotsByVendor: Record<string, CatalogSnapshotRecord[]>;
  volumesByVendor: Record<string, Record<string, number>>;
  workspaceSettings?: WorkspaceSettingsRecord;
  benchmarkPool?: AnonymizedBenchmarkContribution[];
  benchmarkBusy?: boolean;
  onToggleBenchmarkOptIn?: (
    optIn: boolean,
    vertical: BenchmarkVertical,
    region: BenchmarkRegion
  ) => Promise<void>;
  onPurgeBenchmarks?: () => Promise<void>;
  onSignIn: () => Promise<void>;
  onSelectVendor: (vendorId: string) => void;
  onOpenCreateVendor: () => void;
  onSeedSampleVendors: () => Promise<void>;
  onUploadNextAgainstLatest: (vendor: VendorRecord, latestSnapshot: CatalogSnapshotRecord) => void;
  onCompareTwoSnapshots: (
    vendor: VendorRecord,
    olderSnapshot: CatalogSnapshotRecord,
    newerSnapshot: CatalogSnapshotRecord
  ) => void;
  onDeleteSnapshot: (vendor: VendorRecord, snapshot: CatalogSnapshotRecord) => Promise<void>;
  onDeleteVendor: (vendor: VendorRecord) => Promise<void>;
  onSaveSkuVolume: (
    vendorId: string,
    normalizedSku: string,
    rawSku: string,
    monthlyQty: number
  ) => Promise<void>;
  onInspectSkuHistory: (vendor: VendorRecord, skuHistory: SkuHistorySummary) => void;
  onStartCleanWorkspace?: () => void;
  onUpdateVendorNotes?: (vendorId: string, notes: string) => Promise<void>;
}

export function VendorWorkspace({
  isAuthenticated,
  userEmail,
  loadingVendors,
  loadingDetail,
  seedingSamples,
  vendors,
  selectedVendorId,
  snapshotsByVendor,
  volumesByVendor,
  workspaceSettings,
  benchmarkPool = [],
  benchmarkBusy = false,
  onToggleBenchmarkOptIn,
  onPurgeBenchmarks,
  onSignIn,
  onSelectVendor,
  onOpenCreateVendor,
  onSeedSampleVendors,
  onUploadNextAgainstLatest,
  onCompareTwoSnapshots,
  onDeleteSnapshot,
  onDeleteVendor,
  onSaveSkuVolume,
  onInspectSkuHistory,
  onStartCleanWorkspace,
  onUpdateVendorNotes,
}: VendorWorkspaceProps) {
  const [vendorSearch, setVendorSearch] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [editingVolumes, setEditingVolumes] = useState<Record<string, string>>({});
  const [savingSkuKey, setSavingSkuKey] = useState<string | null>(null);
  const [confirmDeleteVendorId, setConfirmDeleteVendorId] = useState<string | null>(null);
  const [selectedVertical, setSelectedVertical] = useState<BenchmarkVertical>(
    workspaceSettings?.workspaceVertical ?? 'foodservice'
  );
  const [selectedRegion, setSelectedRegion] = useState<BenchmarkRegion>(
    workspaceSettings?.workspaceRegion ?? 'us_northeast'
  );

  // Contract Note Vault state
  const [decryptedNotes, setDecryptedNotes] = useState<Record<string, string>>({});
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultMode, setVaultMode] = useState<'idle' | 'unlock' | 'encrypt' | 'edit'>('idle');
  const [vaultDraftNote, setVaultDraftNote] = useState('');
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [vaultSuccess, setVaultSuccess] = useState<string | null>(null);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [showPassphrase, setShowPassphrase] = useState(false);
  const benchmarkOptIn = Boolean(workspaceSettings?.benchmarkOptIn);

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        (v.category ?? '').toLowerCase().includes(q) ||
        v.currency.toLowerCase().includes(q)
    );
  }, [vendors, vendorSearch]);

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === selectedVendorId) ?? vendors[0] ?? null,
    [vendors, selectedVendorId]
  );

  const selectedSnapshots = useMemo(() => {
    if (!selectedVendor) return [];
    return sortSnapshotsChronologically(snapshotsByVendor[selectedVendor.id] ?? []);
  }, [selectedVendor, snapshotsByVendor]);

  const selectedVolumes = useMemo(() => {
    if (!selectedVendor) return {};
    return volumesByVendor[selectedVendor.id] ?? {};
  }, [selectedVendor, volumesByVendor]);

  const inflationSummary = useMemo(
    () => computeVendorInflationSummary(selectedSnapshots, selectedVolumes),
    [selectedSnapshots, selectedVolumes]
  );

  const peerBenchmarks = useMemo(() => {
    if (!selectedVendor || inflationSummary.skuHistories.length === 0) return [];
    return computeSkuPeerBenchmarks({
      vendor: selectedVendor,
      skuHistories: inflationSummary.skuHistories,
      volumesBySku: selectedVolumes,
      poolContributions: benchmarkPool,
      vertical: selectedVertical,
      region: selectedRegion,
      minCohortRequired: MIN_COHORT_BUYERS,
    }).rows;
  }, [
    selectedVendor,
    inflationSummary.skuHistories,
    selectedVolumes,
    benchmarkPool,
    selectedVertical,
    selectedRegion,
  ]);

  const filteredSkuHistories = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    if (!q) return inflationSummary.skuHistories;
    return inflationSummary.skuHistories.filter(
      (s) =>
        s.rawSku.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.normalizedSku.toLowerCase().includes(q)
    );
  }, [inflationSummary.skuHistories, skuSearch]);

  const latestSnapshot =
    selectedSnapshots.length > 0 ? selectedSnapshots[selectedSnapshots.length - 1] : null;
  const previousSnapshot =
    selectedSnapshots.length >= 2 ? selectedSnapshots[selectedSnapshots.length - 2] : null;

  const commitVolumeChange = async (sku: SkuHistorySummary, rawVal: string) => {
    if (!selectedVendor) return;
    const parsed = Math.max(0, Math.round(Number.parseFloat(rawVal) || 0));
    const currentSaved = selectedVolumes[sku.normalizedSku] ?? 0;
    if (parsed === currentSaved) return;
    setSavingSkuKey(sku.normalizedSku);
    try {
      await onSaveSkuVolume(selectedVendor.id, sku.normalizedSku, sku.rawSku, parsed);
    } finally {
      setSavingSkuKey(null);
    }
  };

  return (
    <section className="py-7 space-y-6 rb-fade-in">
      {/* Top Workspace Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E2E6EE]">
        <div>
          <div className="text-xs font-semibold text-[#0D6E66]">
            Saved Vendor Workspaces &amp; Price Memory
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] mt-1">
            Supplier Price History
          </h1>
          <p className="text-sm text-[#475569] mt-1.5 max-w-2xl">
            Store quarterly vendor catalogs, remember column mappings, and expose creeping 12-month
            inflation &amp; shrinkflation before renewing contracts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isAuthenticated ? (
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="rb-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5 text-[#475569]" />
              Sign in for Cloud Sync
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] px-2">
              <Cloud className="w-3.5 h-3.5" />
              Cloud synced · {userEmail}
            </span>
          )}

          <button
            type="button"
            onClick={onOpenCreateVendor}
            className="rb-btn-ink inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            New Vendor
          </button>
        </div>
      </div>

      {/* Preview Mode Banner when signed out */}
      {!isAuthenticated && vendors.some((v) => v.isSamplePreview) && (
        <div className="rb-surface px-5 py-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="text-[#475569]">
            <span className="font-display font-semibold text-[#111318]">
              Interactive 12-Month Preview:{' '}
            </span>
            Explore pre-loaded suppliers with 4 quarters of price creep and pack shrinkflation, or
            clear sample data to track your own suppliers right away.
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {onStartCleanWorkspace && (
              <button
                type="button"
                onClick={onStartCleanWorkspace}
                className="text-[#111318] hover:text-[#0D6E66] font-semibold whitespace-nowrap underline underline-offset-4 cursor-pointer"
              >
                Start Clean Workspace
              </button>
            )}
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="text-[#0D6E66] hover:text-[#115E59] font-semibold whitespace-nowrap cursor-pointer"
            >
              Sign in with Google →
            </button>
          </div>
        </div>
      )}

      {/* Main Split Layout: Vendor Rail + Detail Ledger */}
      {loadingVendors ? (
        <div className="rb-surface p-12 rounded-xl text-center text-sm text-[#475569]">
          Loading your saved vendor workspaces...
        </div>
      ) : vendors.length === 0 ? (
        <div className="rb-surface p-10 rounded-xl text-center space-y-4">
          <Database className="w-8 h-8 text-[#0D6E66] mx-auto" />
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#111318]">
              No saved supplier workspaces yet
            </h2>
            <p className="text-sm text-[#475569] max-w-md mx-auto">
              Create your first vendor to track historical catalogs and monthly volumes, or seed
              two realistic 12-month sample vendors to explore the workspace right away.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={onOpenCreateVendor}
              className="rb-btn-primary px-5 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              + Create First Vendor
            </button>
            <button
              type="button"
              disabled={seedingSamples}
              onClick={() => void onSeedSampleVendors()}
              className="rb-btn-secondary px-5 py-2 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-60"
            >
              {seedingSamples
                ? 'Loading Sample Vendors...'
                : 'Load 2 Sample Vendors (12-Mo History)'}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Rail: Vendor Directory */}
          <aside className="lg:col-span-4 xl:col-span-3 space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display text-xs font-semibold text-[#475569]">
                Saved Suppliers ({vendors.length})
              </h2>
              {isAuthenticated && vendors.length <= 2 && (
                <button
                  type="button"
                  disabled={seedingSamples}
                  onClick={() => void onSeedSampleVendors()}
                  className="text-[11px] font-medium text-[#0D6E66] hover:underline cursor-pointer disabled:opacity-50"
                >
                  {seedingSamples ? 'Seeding...' : '+ Seed Samples'}
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={vendorSearch}
                onChange={(e) => setVendorSearch(e.target.value)}
                placeholder="Search suppliers..."
                aria-label="Search saved suppliers"
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] placeholder:text-[#64748B] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
              />
            </div>

            <div className="space-y-2">
              {filteredVendors.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-[#CBD2DE] text-center text-xs text-[#475569]">
                  No suppliers match &ldquo;{vendorSearch}&rdquo;.
                </div>
              ) : (
                filteredVendors.map((vendor) => {
                  const isSelected = selectedVendor?.id === vendor.id;
                  const vendorSnaps = snapshotsByVendor[vendor.id] ?? [];
                  return (
                    <button
                      key={vendor.id}
                      type="button"
                      onClick={() => {
                        setConfirmDeleteVendorId(null);
                        onSelectVendor(vendor.id);
                      }}
                      className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-white border-[#0D6E66] ring-1 ring-[#0D6E66]/15 shadow-xs'
                          : 'bg-[#F1F4F8] border-[#E2E6EE] hover:bg-white hover:border-[#94A3B8]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-display text-sm font-semibold text-[#111318] leading-snug">
                          {vendor.name}
                        </div>
                        <span className="font-mono text-[11px] font-medium text-[#475569] bg-[#F1F4F8] px-1.5 py-0.5 rounded shrink-0">
                          {vendor.currency}
                        </span>
                      </div>
                      {vendor.category && (
                        <div className="text-xs text-[#475569] mt-0.5 truncate">
                          {vendor.category}
                        </div>
                      )}
                      <div className="mt-3 pt-2.5 border-t border-[#E2E6EE] flex items-center justify-between text-[11px] font-mono tabular-nums text-[#475569]">
                        <span>{vendorSnaps.length || vendor.snapshotCount} snapshots</span>
                        <span>{vendor.latestSnapshotDate || 'No uploads'}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Workspace: Selected Vendor Timeline + 12-Month SKU History */}
          {selectedVendor && (
            <div className="lg:col-span-8 xl:col-span-9 space-y-5">
              {/* Vendor Header & Primary Actions */}
              <div className="rb-surface rounded-xl p-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <h2 className="font-display text-xl font-semibold text-[#111318]">
                        {selectedVendor.name}
                      </h2>
                      <span className="font-mono text-xs text-[#475569] whitespace-nowrap">
                        {selectedVendor.currency}
                      </span>
                      {selectedVendor.isSamplePreview && (
                        <span className="text-xs font-medium text-[#B45309] whitespace-nowrap">
                          Sample preview
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#475569] mt-1 flex flex-wrap items-center gap-2">
                      {selectedVendor.category && <span>{selectedVendor.category}</span>}
                      {selectedVendor.category && selectedVendor.contactEmail && <span>·</span>}
                      {selectedVendor.contactEmail && (
                        <a
                          href={`mailto:${selectedVendor.contactEmail}`}
                          className="hover:text-[#111318] underline underline-offset-2"
                        >
                          {selectedVendor.contactEmail}
                        </a>
                      )}
                    </div>

                    {/* Contract Note Vault */}
                    <div className="mt-3 pt-3 border-t border-[#E2E6EE]/70">
                      {(() => {
                        const rawNotes = selectedVendor.notes ?? '';
                        const isEncrypted = isVaultEncrypted(rawNotes);
                        const decrypted = decryptedNotes[selectedVendor.id] ?? null;

                        const handleUnlock = async (e: React.FormEvent) => {
                          e.preventDefault();
                          if (!vaultPassphrase) {
                            setVaultError('Enter your vault passphrase');
                            return;
                          }
                          setVaultBusy(true);
                          setVaultError(null);
                          try {
                            const plain = await decryptVaultNote(rawNotes, vaultPassphrase);
                            setDecryptedNotes((prev) => ({ ...prev, [selectedVendor.id]: plain }));
                            setVaultMode('idle');
                            setVaultSuccess('Note decrypted in memory (AES-256-GCM)');
                            setTimeout(() => setVaultSuccess(null), 3000);
                          } catch {
                            setVaultError('Decryption failed: Incorrect passphrase or corrupted payload');
                          } finally {
                            setVaultBusy(false);
                          }
                        };

                        const handleLock = () => {
                          setDecryptedNotes((prev) => {
                            const copy = { ...prev };
                            delete copy[selectedVendor.id];
                            return copy;
                          });
                          setVaultPassphrase('');
                          setVaultMode('idle');
                          setVaultError(null);
                        };

                        const handleSaveNote = async (encrypt: boolean) => {
                          if (encrypt && !vaultPassphrase) {
                            setVaultError('Passphrase required to encrypt this note');
                            return;
                          }
                          if (!onUpdateVendorNotes) {
                            setVaultError('Vendor update action unavailable');
                            return;
                          }
                          setVaultBusy(true);
                          setVaultError(null);
                          try {
                            let noteToSave = vaultDraftNote.trim();
                            if (encrypt) {
                              noteToSave = await encryptVaultNote(noteToSave, vaultPassphrase);
                              setDecryptedNotes((prev) => ({
                                ...prev,
                                [selectedVendor.id]: vaultDraftNote.trim(),
                              }));
                            } else {
                              setDecryptedNotes((prev) => {
                                const copy = { ...prev };
                                delete copy[selectedVendor.id];
                                return copy;
                              });
                            }
                            await onUpdateVendorNotes(selectedVendor.id, noteToSave);
                            setVaultMode('idle');
                            setVaultSuccess(
                              encrypt
                                ? 'Note encrypted with AES-256-GCM & saved'
                                : 'Plain note saved'
                            );
                            setTimeout(() => setVaultSuccess(null), 3000);
                          } catch (err) {
                            setVaultError(
                              err instanceof Error ? err.message : 'Failed to save note'
                            );
                          } finally {
                            setVaultBusy(false);
                          }
                        };

                        return (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-[11px] font-medium">
                                {isEncrypted ? (
                                  decrypted !== null ? (
                                    <span className="inline-flex items-center gap-1 text-[#15803D] bg-[#DCFCE7]/70 px-2 py-0.5 rounded">
                                      <Unlock className="w-3 h-3" />
                                      AES-256 Vault Unlocked
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[#0D6E66] bg-[#0D6E66]/10 px-2 py-0.5 rounded">
                                      <Lock className="w-3 h-3" />
                                      Client-Encrypted Note Vault
                                    </span>
                                  )
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[#475569]">
                                    <ShieldCheck className="w-3 h-3 text-[#0D6E66]" />
                                    Vendor Contract Notes
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 text-xs">
                                {isEncrypted && decrypted === null && vaultMode !== 'unlock' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setVaultMode('unlock');
                                      setVaultError(null);
                                    }}
                                    className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer"
                                  >
                                    <Key className="w-3 h-3 text-[#0D6E66]" />
                                    Unlock Note
                                  </button>
                                )}

                                {isEncrypted && decrypted !== null && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={handleLock}
                                      className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer"
                                    >
                                      <Lock className="w-3 h-3 text-[#475569]" />
                                      Lock Note
                                    </button>
                                    {onUpdateVendorNotes && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setVaultDraftNote(decrypted);
                                          setVaultMode('edit');
                                          setVaultError(null);
                                        }}
                                        className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer"
                                      >
                                        <Edit3 className="w-3 h-3 text-[#475569]" />
                                        Edit Note
                                      </button>
                                    )}
                                  </>
                                )}

                                {!isEncrypted && onUpdateVendorNotes && vaultMode !== 'edit' && vaultMode !== 'encrypt' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setVaultDraftNote(rawNotes);
                                        setVaultMode('encrypt');
                                        setVaultError(null);
                                      }}
                                      className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer text-[#0D6E66]"
                                    >
                                      <Lock className="w-3 h-3" />
                                      Encrypt with AES-256
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setVaultDraftNote(rawNotes);
                                        setVaultMode('edit');
                                        setVaultError(null);
                                      }}
                                      className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer"
                                    >
                                      <Edit3 className="w-3 h-3 text-[#475569]" />
                                      Edit
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Unlocked / Plain note text */}
                            {vaultMode === 'idle' && (
                              <div className="text-xs text-[#334155] leading-relaxed bg-[#F8F9FB] rounded-lg p-2.5 border border-[#E2E6EE]/80">
                                {isEncrypted ? (
                                  decrypted !== null ? (
                                    <p className="whitespace-pre-wrap font-sans">{decrypted}</p>
                                  ) : (
                                    <div className="flex items-center gap-2 text-[#64748B] italic font-mono text-[11px]">
                                      <Lock className="w-3.5 h-3.5 shrink-0 text-[#0D6E66]" />
                                      Note ciphertext vaulted in Firestore · Click Unlock to decrypt in-memory with your passphrase.
                                    </div>
                                  )
                                ) : (
                                  <p className="whitespace-pre-wrap font-sans">
                                    {rawNotes || 'No vendor notes saved yet. Add contract terms, rebate tiers, or audit reminders.'}
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Unlock Drawer */}
                            {vaultMode === 'unlock' && (
                              <form
                                onSubmit={handleUnlock}
                                className="bg-[#F8F9FB] border border-[#0D6E66]/30 rounded-lg p-3 space-y-2.5"
                              >
                                <div className="text-xs font-semibold text-[#111318] flex items-center gap-1.5">
                                  <Key className="w-3.5 h-3.5 text-[#0D6E66]" />
                                  Unlock Vaulted Note
                                </div>
                                <p className="text-[11px] text-[#64748B]">
                                  Your passphrase derives an AES-256-GCM key in-memory via PBKDF2 (150k rounds). It is never sent to any server.
                                </p>
                                <div className="flex items-center gap-2">
                                  <div className="relative flex-1">
                                    <input
                                      type={showPassphrase ? 'text' : 'password'}
                                      value={vaultPassphrase}
                                      onChange={(e) => setVaultPassphrase(e.target.value)}
                                      placeholder="Enter encryption passphrase..."
                                      className="w-full text-xs font-mono px-3 py-1.5 rounded border border-[#CBD5E1] bg-white pr-8 focus:outline-none focus:border-[#0D6E66]"
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setShowPassphrase(!showPassphrase)}
                                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#111318]"
                                      tabIndex={-1}
                                    >
                                      {showPassphrase ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                    </button>
                                  </div>
                                  <button
                                    type="submit"
                                    disabled={vaultBusy}
                                    className="rb-btn-ink px-3 py-1.5 text-xs font-medium rounded cursor-pointer disabled:opacity-50"
                                  >
                                    {vaultBusy ? 'Decrypting...' : 'Decrypt'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setVaultMode('idle')}
                                    className="rb-btn-secondary px-3 py-1.5 text-xs font-medium rounded cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </form>
                            )}

                            {/* Encrypt or Edit Drawer */}
                            {(vaultMode === 'encrypt' || vaultMode === 'edit') && (
                              <div className="bg-[#F8F9FB] border border-[#CBD5E1] rounded-lg p-3 space-y-2.5">
                                <div className="text-xs font-semibold text-[#111318] flex items-center justify-between">
                                  <span>
                                    {vaultMode === 'encrypt'
                                      ? 'Encrypt & Vault Contract Note (AES-256-GCM)'
                                      : 'Edit Contract Note'}
                                  </span>
                                  <span className="text-[11px] font-normal text-[#64748B]">
                                    Max 3,000 chars
                                  </span>
                                </div>

                                <textarea
                                  value={vaultDraftNote}
                                  onChange={(e) => setVaultDraftNote(e.target.value.slice(0, 3000))}
                                  rows={4}
                                  placeholder="Enter confidential rebate tiers, agreement terms, delivery surcharge caps..."
                                  className="w-full text-xs font-sans p-2.5 rounded border border-[#CBD5E1] bg-white focus:outline-none focus:border-[#0D6E66]"
                                />

                                {vaultMode === 'encrypt' && (
                                  <div className="space-y-1">
                                    <label className="text-[11px] font-medium text-[#111318] block">
                                      Vault Passphrase (Required for AES-256-GCM encryption)
                                    </label>
                                    <div className="relative">
                                      <input
                                        type={showPassphrase ? 'text' : 'password'}
                                        value={vaultPassphrase}
                                        onChange={(e) => setVaultPassphrase(e.target.value)}
                                        placeholder="Choose a strong passphrase..."
                                        className="w-full text-xs font-mono px-3 py-1.5 rounded border border-[#CBD5E1] bg-white pr-8 focus:outline-none focus:border-[#0D6E66]"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => setShowPassphrase(!showPassphrase)}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#111318]"
                                        tabIndex={-1}
                                      >
                                        {showPassphrase ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                      </button>
                                    </div>
                                    <p className="text-[10px] text-[#64748B]">
                                      Note: Only holders of this passphrase can decrypt the note. RateBook servers never receive the passphrase.
                                    </p>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                  <div className="flex items-center gap-2">
                                    {vaultMode === 'encrypt' ? (
                                      <button
                                        type="button"
                                        disabled={vaultBusy || !vaultPassphrase}
                                        onClick={() => handleSaveNote(true)}
                                        className="rb-btn-ink px-3 py-1.5 text-xs font-medium rounded cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                                      >
                                        <Lock className="w-3 h-3" />
                                        {vaultBusy ? 'Encrypting...' : 'Encrypt & Save Vault'}
                                      </button>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          disabled={vaultBusy}
                                          onClick={() => handleSaveNote(false)}
                                          className="rb-btn-ink px-3 py-1.5 text-xs font-medium rounded cursor-pointer disabled:opacity-50"
                                        >
                                          {vaultBusy ? 'Saving...' : 'Save Note'}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={vaultBusy}
                                          onClick={() => {
                                            setVaultMode('encrypt');
                                            setVaultError(null);
                                          }}
                                          className="rb-btn-secondary px-3 py-1.5 text-xs font-medium rounded cursor-pointer text-[#0D6E66] inline-flex items-center gap-1"
                                        >
                                          <Lock className="w-3 h-3" />
                                          Switch to Encrypted Vault
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setVaultMode('idle')}
                                      className="rb-btn-secondary px-3 py-1.5 text-xs font-medium rounded cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Status notifications */}
                            {vaultError && (
                              <div className="text-[11px] font-medium text-[#B91C1C] bg-[#FEE2E2]/70 p-2 rounded border border-[#FCA5A5]/50">
                                {vaultError}
                              </div>
                            )}
                            {vaultSuccess && (
                              <div className="text-[11px] font-medium text-[#15803D] bg-[#DCFCE7]/70 p-2 rounded border border-[#86EFAC]/50">
                                {vaultSuccess}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {latestSnapshot && (
                      <button
                        type="button"
                        onClick={() => onUploadNextAgainstLatest(selectedVendor, latestSnapshot)}
                        className="rb-btn-ink inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Auto-Diff Next Upload
                      </button>
                    )}

                    {previousSnapshot && latestSnapshot && (
                      <button
                        type="button"
                        onClick={() =>
                          onCompareTwoSnapshots(selectedVendor, previousSnapshot, latestSnapshot)
                        }
                        className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer"
                      >
                        <GitCompare className="w-3.5 h-3.5 text-[#475569]" />
                        Diff Latest 2 Snapshots
                      </button>
                    )}

                    {confirmDeleteVendorId === selectedVendor.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteVendorId(null);
                          void onDeleteVendor(selectedVendor);
                        }}
                        className="px-3.5 py-2 text-xs font-medium text-white bg-[#BE123C] hover:bg-[#9F1239] rounded-lg cursor-pointer"
                      >
                        Confirm Delete
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteVendorId(selectedVendor.id)}
                        aria-label={`Delete vendor ${selectedVendor.name}`}
                        className="p-2 text-[#475569] hover:text-[#BE123C] rounded-lg hover:bg-[#FFF1F2] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 4-KPI Vendor Inflation Strip */}
                <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E6EE] border border-[#E2E6EE] rounded-lg overflow-hidden">
                  <div className="bg-[#F8F9FB] p-3.5">
                    <div className="text-[11px] font-medium text-[#475569]">
                      12-Mo Avg Inflation
                    </div>
                    <div
                      data-testid="vendor-avg-inflation"
                      className={`mt-1 font-mono tabular-nums text-xl font-semibold ${
                        inflationSummary.avgCumulativeInflationPct > 0.5
                          ? 'text-[#BE123C]'
                          : inflationSummary.avgCumulativeInflationPct < -0.5
                            ? 'text-[#15803D]'
                            : 'text-[#111318]'
                      }`}
                    >
                      {inflationSummary.avgCumulativeInflationPct > 0 ? '+' : ''}
                      {inflationSummary.avgCumulativeInflationPct.toFixed(1)}%
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#475569] mt-0.5 whitespace-nowrap">
                      {inflationSummary.earliestDate && inflationSummary.latestDate
                        ? `${inflationSummary.earliestDate.slice(0, 7)} → ${inflationSummary.latestDate.slice(0, 7)}`
                        : 'Need 2+ snapshots'}
                    </div>
                  </div>

                  <div className="bg-[#F8F9FB] p-3.5">
                    <div className="text-[11px] font-medium text-[#475569]">
                      Creeping-Hike SKUs
                    </div>
                    <div className="mt-1 font-mono tabular-nums text-xl font-semibold text-[#111318]">
                      {inflationSummary.creepingHikeSkuCount}
                      <span className="text-xs font-normal text-[#475569] ml-1">
                        / {inflationSummary.totalTrackedSkus}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#475569] mt-0.5">
                      Up &gt;3% across timeline
                    </div>
                  </div>

                  <div className="bg-[#F8F9FB] p-3.5">
                    <div className="text-[11px] font-medium text-[#475569]">
                      Pack Shrinkflation
                    </div>
                    <div
                      className={`mt-1 font-mono tabular-nums text-xl font-semibold ${
                        inflationSummary.shrinkflationSkuCount > 0
                          ? 'text-[#BE123C]'
                          : 'text-[#111318]'
                      }`}
                    >
                      {inflationSummary.shrinkflationSkuCount}
                    </div>
                    <div className="text-[11px] text-[#475569] mt-0.5">
                      SKUs with smaller packs
                    </div>
                  </div>

                  <div className="bg-[#F8F9FB] p-3.5">
                    <div className="text-[11px] font-medium text-[#475569]">
                      Est. Annual Cost Drift
                    </div>
                    <div
                      data-testid="vendor-annual-exposure"
                      className={`mt-1 font-mono tabular-nums text-xl font-semibold ${
                        inflationSummary.totalAnnualizedExposure > 0
                          ? 'text-[#BE123C]'
                          : 'text-[#111318]'
                      }`}
                    >
                      {inflationSummary.totalAnnualizedExposure > 0 ? '+' : ''}
                      {formatCurrencyValue(
                        inflationSummary.totalAnnualizedExposure,
                        selectedVendor.currency
                      )}
                    </div>
                    <div className="text-[11px] text-[#475569] mt-0.5">
                      Based on saved monthly vols
                    </div>
                  </div>
                </div>
              </div>

              {/* Chronological Catalog Timeline */}
              <div className="rb-surface rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E2E6EE] bg-[#F8F9FB] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#475569]" />
                    <h3 className="font-display text-xs font-semibold text-[#111318]">
                      Catalog Timeline ({selectedSnapshots.length})
                    </h3>
                  </div>
                  <span className="text-[11px] text-[#475569]">
                    Click any pair to open full ledger diff
                  </span>
                </div>

                {loadingDetail ? (
                  <div className="p-6 text-center text-xs text-[#475569]">
                    Loading vendor catalog snapshots...
                  </div>
                ) : selectedSnapshots.length === 0 ? (
                  <div className="p-6 text-center space-y-2">
                    <p className="text-sm font-medium text-[#111318]">
                      No catalog snapshots saved for {selectedVendor.name}
                    </p>
                    <p className="text-xs text-[#475569]">
                      Run a comparison on the Compare tab and click{' '}
                      <strong className="text-[#111318]">Save to Vendor</strong> to build this
                      supplier&apos;s timeline.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F1F4F8]">
                    {selectedSnapshots.map((snap, idx) => {
                      const prevSnap = idx > 0 ? selectedSnapshots[idx - 1] : null;
                      const isLatest = idx === selectedSnapshots.length - 1;
                      return (
                        <div
                          key={snap.id}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F8F9FB] transition-colors"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="font-mono tabular-nums text-xs font-semibold text-[#111318] bg-[#F1F4F8] border border-[#E2E6EE] px-2.5 py-1 rounded-md shrink-0">
                              {snap.effectiveDate}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-[#111318] truncate">
                                  {snap.label}
                                </span>
                                {isLatest && (
                                  <span className="text-[10px] font-semibold text-[#15803D] bg-[#F0FDF4] px-1.5 py-0.5 rounded">
                                    Latest
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-[#475569] flex items-center gap-2 mt-0.5 font-mono tabular-nums">
                                <FileSpreadsheet className="w-3 h-3 shrink-0" />
                                <span className="truncate">{snap.fileName}</span>
                                <span>· {snap.skuCount} SKUs</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {prevSnap && (
                              <button
                                type="button"
                                onClick={() =>
                                  onCompareTwoSnapshots(selectedVendor, prevSnap, snap)
                                }
                                className="rb-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                              >
                                Diff vs {prevSnap.effectiveDate}
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onUploadNextAgainstLatest(selectedVendor, snap)}
                              className="px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-[#111318] bg-[#F1F4F8] hover:bg-[#E2E6EE] rounded-lg transition-colors cursor-pointer"
                            >
                              Use as Baseline
                            </button>
                            <ConfirmActionButton
                              onConfirm={() => void onDeleteSnapshot(selectedVendor, snap)}
                              confirmLabel="Delete?"
                              ariaLabel={`Delete snapshot ${snap.label}`}
                              idleContent={<Trash2 className="w-3.5 h-3.5" />}
                              idleClassName="p-1.5 text-[#475569] hover:text-[#BE123C] rounded-lg hover:bg-[#FFF1F2] transition-colors cursor-pointer"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 12-Month Tracked SKU History & Persistent Volumes Table */}
              {inflationSummary.skuHistories.length > 0 && (
                <div className="rb-surface rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[#E2E6EE] bg-[#F1F4F8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[#0D6E66]" />
                      <h3 className="font-display text-xs font-semibold text-[#111318]">
                        Tracked SKU Price History &amp; Saved Monthly Volumes
                      </h3>
                    </div>

                    <div className="relative w-full sm:w-56">
                      <Search className="w-3.5 h-3.5 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={skuSearch}
                        onChange={(e) => setSkuSearch(e.target.value)}
                        placeholder="Filter tracked SKUs..."
                        aria-label="Filter tracked SKUs"
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] placeholder:text-[#475569] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                      />
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E2E6EE] bg-[#F8F9FB] text-xs font-medium text-[#475569]">
                          <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">SKU &amp; Product</th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            First → Latest Unit
                          </th>
                          <th className="py-2.5 px-3 text-center whitespace-nowrap">
                            12-Mo Trend
                          </th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            Cumulative Δ
                          </th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            Monthly Units
                          </th>
                          <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                            Annual Drift
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F4F8] text-sm">
                        {filteredSkuHistories.map((sku) => {
                          const draftKey = `${selectedVendor.id}::${sku.normalizedSku}`;
                          const inputVal =
                            editingVolumes[draftKey] !== undefined
                              ? editingVolumes[draftKey]
                              : String(sku.monthlyQty);

                          return (
                            <tr
                              key={sku.normalizedSku}
                              className="hover:bg-[#F8F9FB] transition-colors"
                            >
                              <td className="py-2.5 pl-5 pr-3 align-middle">
                                <button
                                  type="button"
                                  onClick={() => onInspectSkuHistory(selectedVendor, sku)}
                                  className="text-left group cursor-pointer rounded"
                                >
                                  <div className="font-mono tabular-nums text-xs font-semibold text-[#111318] group-hover:text-[#0D6E66] transition-colors">
                                    {sku.rawSku}
                                    {sku.packShrinkDetected && (
                                      <span className="ml-1.5 font-sans text-[10px] font-semibold text-[#BE123C] bg-[#FFF1F2] px-1.5 py-0.5 rounded">
                                        Shrinkflation
                                      </span>
                                    )}
                                    {sku.extremeAnomalyDetected && (
                                      <span className="ml-1.5 font-sans text-[10px] font-semibold text-[#B45309] bg-[#FFFBEB] px-1.5 py-0.5 rounded">
                                        Typo Alert
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#475569] max-w-xs truncate mt-0.5">
                                    {sku.name}
                                  </div>
                                </button>
                              </td>

                              <td className="py-2.5 px-3 align-middle text-right font-mono tabular-nums text-xs whitespace-nowrap">
                                <span className="text-[#475569]">
                                  {formatCurrencyValue(sku.firstUnitCost, sku.currency)}
                                </span>{' '}
                                →{' '}
                                <span className="font-semibold text-[#111318]">
                                  {formatCurrencyValue(sku.latestUnitCost, sku.currency)}
                                </span>
                                <span className="text-[#475569]">/{sku.packUnit}</span>
                              </td>

                              <td className="py-2.5 px-3 align-middle text-center whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => onInspectSkuHistory(selectedVendor, sku)}
                                  aria-label={`Inspect 12-month price chart for ${sku.rawSku}`}
                                  className="inline-flex items-center justify-center p-1 rounded hover:bg-[#F1F4F8] cursor-pointer"
                                >
                                  <PriceSparkline
                                    points={sku.points}
                                    currency={sku.currency}
                                    variant="inline"
                                    ariaLabel={`${sku.rawSku} unit cost trend`}
                                  />
                                </button>
                              </td>

                              <td className="py-2.5 px-3 align-middle text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap">
                                <span
                                  className={
                                    sku.cumulativeUnitChangePct > 0.5
                                      ? 'text-[#BE123C]'
                                      : sku.cumulativeUnitChangePct < -0.5
                                        ? 'text-[#15803D]'
                                        : 'text-[#475569]'
                                  }
                                >
                                  {sku.cumulativeUnitChangePct > 0 ? '+' : ''}
                                  {sku.cumulativeUnitChangePct.toFixed(1)}%
                                </span>
                              </td>

                              <td className="py-2.5 px-3 align-middle text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <input
                                    type="number"
                                    min={0}
                                    step={1}
                                    aria-label={`Monthly units purchased for ${sku.rawSku}`}
                                    value={inputVal}
                                    onChange={(e) =>
                                      setEditingVolumes((prev) => ({
                                        ...prev,
                                        [draftKey]: e.target.value,
                                      }))
                                    }
                                    onBlur={() => void commitVolumeChange(sku, inputVal)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.currentTarget.blur();
                                      }
                                    }}
                                    className="w-20 px-2 py-1 text-right font-mono tabular-nums text-xs bg-white border border-[#E2E6EE] rounded-md text-[#111318] focus:outline-none focus:border-[#0D6E66]"
                                  />
                                  {savingSkuKey === sku.normalizedSku && (
                                    <span className="text-[10px] text-[#475569]">…</span>
                                  )}
                                </div>
                              </td>

                              <td className="py-2.5 pl-3 pr-5 align-middle text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap">
                                <span
                                  className={
                                    sku.extremeAnomalyDetected
                                      ? 'text-[#B45309]'
                                      : sku.annualizedDriftDollars > 0
                                        ? 'text-[#BE123C]'
                                        : sku.annualizedDriftDollars < 0
                                          ? 'text-[#15803D]'
                                          : 'text-[#475569]'
                                  }
                                >
                                  {sku.extremeAnomalyDetected
                                    ? 'Excluded (Typo)'
                                    : `${sku.annualizedDriftDollars > 0 ? '+' : ''}${formatCurrencyValue(sku.annualizedDriftDollars, sku.currency)}/yr`}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Opt-In Give-to-Get Anonymized Peer Price Benchmarks */}
              <div
                data-testid="vendor-benchmarks-panel"
                className="rb-surface rounded-xl overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-[#E2E6EE] bg-[#F8F9FB] flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-sm font-semibold text-[#111318]">
                        Peer Price Benchmarks (Give-to-Get Index)
                      </h3>
                      <span className="text-[11px] font-mono text-[#0D6E66] font-medium">
                        · {benchmarkOptIn ? 'Opted In' : 'Opt-In Required'}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] mt-0.5 max-w-2xl">
                      Compare your net unit costs against anonymized buyers in your vertical. All
                      company names, emails, and invoice numbers are stripped before aggregation;
                      percentiles unlock strictly at {MIN_COHORT_BUYERS}+ distinct buyers per SKU.
                    </p>
                  </div>

                  {onToggleBenchmarkOptIn && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid="benchmark-optin-toggle"
                        disabled={benchmarkBusy}
                        onClick={() =>
                          void onToggleBenchmarkOptIn(
                            !benchmarkOptIn,
                            selectedVertical,
                            selectedRegion
                          )
                        }
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors ${
                          benchmarkOptIn
                            ? 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0] hover:bg-[#DCFCE7]'
                            : 'rb-btn-ink'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {benchmarkBusy
                          ? 'Updating...'
                          : benchmarkOptIn
                            ? 'Contributing Anonymized Costs'
                            : 'Opt In to Peer Benchmarks'}
                      </button>
                      {benchmarkOptIn && onPurgeBenchmarks && (
                        <button
                          type="button"
                          data-testid="benchmark-purge-btn"
                          disabled={benchmarkBusy}
                          onClick={() => void onPurgeBenchmarks()}
                          className="px-3 py-2 text-xs font-medium text-[#BE123C] bg-white border border-[#FECDD3] hover:bg-[#FFF1F2] rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          Purge My Data
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="px-5 py-3 bg-white border-b border-[#E2E6EE] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-[#475569]">
                      <span>Vertical:</span>
                      <select
                        aria-label="Benchmark industry vertical"
                        value={selectedVertical}
                        onChange={(e) => {
                          const nextV = e.target.value as BenchmarkVertical;
                          setSelectedVertical(nextV);
                          if (benchmarkOptIn && onToggleBenchmarkOptIn) {
                            void onToggleBenchmarkOptIn(true, nextV, selectedRegion);
                          }
                        }}
                        className="px-2.5 py-1 text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-md text-[#111318]"
                      >
                        {BENCHMARK_VERTICALS.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[#475569]">
                      <span>Region:</span>
                      <select
                        aria-label="Benchmark region"
                        value={selectedRegion}
                        onChange={(e) => {
                          const nextR = e.target.value as BenchmarkRegion;
                          setSelectedRegion(nextR);
                          if (benchmarkOptIn && onToggleBenchmarkOptIn) {
                            void onToggleBenchmarkOptIn(true, selectedVertical, nextR);
                          }
                        }}
                        className="px-2.5 py-1 text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-md text-[#111318]"
                      >
                        {BENCHMARK_REGIONS.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <span className="font-mono text-[11px] text-[#475569]">
                    Zero PII · Minimum {MIN_COHORT_BUYERS} buyers/SKU
                  </span>
                </div>

                {!benchmarkOptIn ? (
                  <div className="p-6 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                    <div className="flex items-start gap-2.5 text-[#475569]">
                      <Lock className="w-4 h-4 text-[#0D6E66] shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold text-[#111318]">
                          Peer percentile bands are locked until you opt in
                        </div>
                        <p className="mt-0.5 leading-relaxed">
                          RateBook uses a give-to-get model: opt in above to publish stripped unit
                          prices (SKU hash + normalized unit cost only) and unlock P25 / Median
                          negotiation targets as cohorts reach {MIN_COHORT_BUYERS} buyers.
                        </p>
                      </div>
                    </div>
                  </div>
                ) : peerBenchmarks.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#475569] bg-white">
                    Upload at least one catalog snapshot for {selectedVendor.name} to track peer
                    cohort progress.
                  </div>
                ) : (
                  <div className="overflow-x-auto bg-white">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E6EE] bg-[#F8F9FB] text-[11px] font-medium text-[#475569]">
                          <th className="py-2.5 pl-5 pr-3">SKU &amp; Item</th>
                          <th className="py-2.5 px-3 text-right">Your Unit Cost</th>
                          <th className="py-2.5 px-3 text-right">Cohort Status</th>
                          <th className="py-2.5 px-3 text-right">Peer P25 / Median</th>
                          <th className="py-2.5 pl-3 pr-5 text-right">Annual Negotiation Upside</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F4F8]">
                        {peerBenchmarks.slice(0, 8).map((row) => (
                          <tr key={row.normalizedSku} className="hover:bg-[#F8F9FB]">
                            <td className="py-2.5 pl-5 pr-3">
                              <div className="font-mono font-semibold text-[#111318]">
                                {row.rawSku}
                              </div>
                              <div className="text-[11px] text-[#475569] truncate max-w-xs">
                                {row.name}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#111318] whitespace-nowrap">
                              {formatCurrencyValue(row.userUnitPriceUsd, 'USD')}/{row.normalizedUnit}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {row.cohortMode === 'live_pool' ? (
                                <span className="text-[#15803D] font-semibold">
                                  Live ({row.contributorCount} buyers)
                                </span>
                              ) : (
                                <span className="text-[#475569]">
                                  Building ({row.contributorCount} / {row.minCohortRequired} buyers)
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {row.cohortMode === 'live_pool' &&
                              row.p25UnitPriceUsd !== null &&
                              row.medianUnitPriceUsd !== null ? (
                                <span className="text-[#0D6E66] font-medium">
                                  {formatCurrencyValue(row.p25UnitPriceUsd, 'USD')} /{' '}
                                  {formatCurrencyValue(row.medianUnitPriceUsd, 'USD')}
                                </span>
                              ) : (
                                <span className="text-[#64748B]">
                                  Unlocks at {row.minCohortRequired}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pl-3 pr-5 text-right font-mono tabular-nums whitespace-nowrap">
                              {row.cohortMode === 'live_pool' && row.estimatedAnnualUpsideUsd > 0 ? (
                                <span className="font-semibold text-[#15803D]">
                                  {formatCurrencyValue(row.estimatedAnnualUpsideUsd, 'USD')}/yr
                                </span>
                              ) : (
                                <span className="text-[#64748B]">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
