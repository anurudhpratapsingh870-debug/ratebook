import { useEffect, useRef, useState } from 'react';
import { Cloud, FolderPlus, X } from 'lucide-react';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';
import {
  MAX_SNAPSHOT_ITEMS,
  validateSnapshotDraft,
  validateVendorDraft,
  type VendorRecord,
} from '../lib/vendorHistory';

interface SaveSnapshotModalProps {
  isOpen: boolean;
  mode: 'create_vendor_only' | 'save_catalog';
  isAuthenticated: boolean;
  vendors: VendorRecord[];
  defaultVendorId?: string | null;
  defaultFileName?: string;
  defaultCurrency?: string;
  hasBothFiles?: boolean;
  skuCountPreview?: number;
  onSignIn: () => Promise<void>;
  onSubmitNewVendor: (input: {
    name: string;
    category: string;
    currency: string;
    contactEmail: string;
    notes: string;
  }) => Promise<void>;
  onSubmitSaveCatalog: (input: {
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
  }) => Promise<void>;
  onClose: () => void;
}

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function ninetyDaysAgoIso(): string {
  const past = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const y = past.getFullYear();
  const m = String(past.getMonth() + 1).padStart(2, '0');
  const d = String(past.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function SaveSnapshotModal({
  isOpen,
  mode,
  isAuthenticated,
  vendors,
  defaultVendorId,
  defaultFileName,
  defaultCurrency = 'USD',
  hasBothFiles = false,
  skuCountPreview = 0,
  onSignIn,
  onSubmitNewVendor,
  onSubmitSaveCatalog,
  onClose,
}: SaveSnapshotModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [vendorMode, setVendorMode] = useState<'existing' | 'new'>('new');
  const [existingVendorId, setExistingVendorId] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [category, setCategory] = useState('Wholesale Supplier');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [contactEmail, setContactEmail] = useState('');
  const [notes, setNotes] = useState('');

  const [saveTarget, setSaveTarget] = useState<'updated_only' | 'both_files'>('updated_only');
  const [label, setLabel] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(todayIso());
  const [baselineLabel, setBaselineLabel] = useState('Previous Baseline Catalog');
  const [baselineDate, setBaselineDate] = useState(ninetyDaysAgoIso());

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setSubmitting(false);

    if (mode === 'create_vendor_only') {
      setVendorMode('new');
      setVendorName('');
      setCategory('Wholesale Supplier');
      setCurrency(defaultCurrency || 'USD');
      setContactEmail('');
      setNotes('');
    } else {
      const hasVendors = vendors.length > 0;
      const preferred =
        (defaultVendorId && vendors.find((v) => v.id === defaultVendorId)?.id) ||
        vendors[0]?.id ||
        '';
      setVendorMode(hasVendors ? 'existing' : 'new');
      setExistingVendorId(preferred);
      setVendorName(
        defaultFileName
          ? defaultFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 60)
          : ''
      );
      setCurrency(defaultCurrency || 'USD');
      setLabel(
        defaultFileName
          ? defaultFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80)
          : `Catalog ${todayIso()}`
      );
      setEffectiveDate(todayIso());
      setSaveTarget(hasVendors ? 'updated_only' : hasBothFiles ? 'both_files' : 'updated_only');
    }
  }, [isOpen, mode, vendors, defaultVendorId, defaultFileName, defaultCurrency, hasBothFiles]);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (mode === 'create_vendor_only') {
      const vCheck = validateVendorDraft({
        name: vendorName,
        category,
        currency,
        contactEmail,
        notes,
      });
      if (!vCheck.ok) {
        setFormError(vCheck.error);
        return;
      }
      setSubmitting(true);
      try {
        await onSubmitNewVendor(vCheck.data);
        onClose();
      } catch (err: unknown) {
        setFormError(err instanceof Error ? err.message : 'Could not create vendor.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (vendorMode === 'existing' && !existingVendorId) {
      setFormError('Select a vendor or switch to Create New Vendor.');
      return;
    }

    let validatedVendor = {
      name: vendorName,
      category,
      currency,
      contactEmail,
      notes,
    };
    if (vendorMode === 'new') {
      const vCheck = validateVendorDraft(validatedVendor);
      if (!vCheck.ok) {
        setFormError(vCheck.error);
        return;
      }
      validatedVendor = vCheck.data;
    }

    const snapCheck = validateSnapshotDraft({
      label,
      effectiveDate,
      fileName: defaultFileName || 'catalog.csv',
      currency,
    });
    if (!snapCheck.ok) {
      setFormError(snapCheck.error);
      return;
    }

    if (saveTarget === 'both_files') {
      const baseCheck = validateSnapshotDraft({
        label: baselineLabel,
        effectiveDate: baselineDate,
        fileName: 'baseline.csv',
        currency,
      });
      if (!baseCheck.ok) {
        setFormError(`Baseline snapshot: ${baseCheck.error}`);
        return;
      }
    }

    setSubmitting(true);
    try {
      await onSubmitSaveCatalog({
        vendorMode,
        existingVendorId,
        newVendor: validatedVendor,
        saveTarget,
        label: snapCheck.data.label,
        effectiveDate: snapCheck.data.effectiveDate,
        baselineLabel: baselineLabel.trim() || 'Baseline Catalog',
        baselineDate,
      });
      onClose();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not save snapshot.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111318]/45 backdrop-blur-[2px] px-4 py-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-snapshot-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white border border-[#E2E6EE] rounded-xl shadow-2xl overflow-hidden my-auto rb-fade-in"
      >
        <div className="px-6 py-4 border-b border-[#E2E6EE] flex items-center justify-between gap-4 bg-[#F1F4F8]">
          <div className="flex items-center gap-2.5">
            <FolderPlus className="w-4 h-4 text-[#0D6E66]" />
            <h2
              id="save-snapshot-modal-title"
              className="font-display text-base font-semibold text-[#111318]"
            >
              {mode === 'create_vendor_only'
                ? 'Create Supplier Workspace'
                : 'Save Catalog Snapshot to Vendor'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close save modal"
            className="p-1.5 text-[#475569] hover:text-[#111318] rounded-lg hover:bg-[#E2E6EE]/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
          {!isAuthenticated && (
            <div className="p-3.5 bg-[#F8F9FB] border border-[#E2E6EE] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[#475569] leading-relaxed">
                <strong className="text-[#111318] font-semibold">Preview Mode:</strong> Saving now
                updates your live session preview. Sign in with Google to persist permanently in
                your cloud database.
              </div>
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="rb-btn-ink inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5" />
                Sign in with Google
              </button>
            </div>
          )}

          {mode === 'save_catalog' && skuCountPreview > MAX_SNAPSHOT_ITEMS && (
            <div
              role="status"
              className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs text-[#92400E] leading-relaxed"
            >
              Detected {skuCountPreview.toLocaleString()} rows in this catalog. Snapshots store up
              to the first {MAX_SNAPSHOT_ITEMS.toLocaleString()} SKUs cleanly across chunked
              storage.
            </div>
          )}

          {mode === 'save_catalog' && vendors.length > 0 && (
            <div className="flex items-center gap-1 p-1 bg-[#F1F4F8] rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setVendorMode('existing')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  vendorMode === 'existing'
                    ? 'bg-white text-[#111318] shadow-xs'
                    : 'text-[#475569] hover:text-[#111318]'
                }`}
              >
                Existing Vendor ({vendors.length})
              </button>
              <button
                type="button"
                onClick={() => setVendorMode('new')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  vendorMode === 'new'
                    ? 'bg-white text-[#111318] shadow-xs'
                    : 'text-[#475569] hover:text-[#111318]'
                }`}
              >
                + New Vendor
              </button>
            </div>
          )}

          {mode === 'save_catalog' && vendorMode === 'existing' ? (
            <div>
              <label
                htmlFor="existing-vendor-select"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                Select Vendor Workspace
              </label>
              <select
                id="existing-vendor-select"
                value={existingVendorId}
                onChange={(e) => setExistingVendorId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
              >
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.currency} · {v.snapshotCount} snapshots)
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="vendor-name-input"
                  className="block text-xs font-medium text-[#111318] mb-1"
                >
                  Supplier Name <span className="text-[#BE123C]">*</span>
                </label>
                <input
                  id="vendor-name-input"
                  type="text"
                  required
                  maxLength={120}
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  placeholder="e.g. Sysco Midwest or EuroTech GmbH"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="vendor-category-input"
                    className="block text-xs font-medium text-[#111318] mb-1"
                  >
                    Category
                  </label>
                  <input
                    id="vendor-category-input"
                    type="text"
                    maxLength={80}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Wholesale Food, Electronics..."
                    className="w-full px-3 py-2 text-sm bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vendor-currency-select"
                    className="block text-xs font-medium text-[#111318] mb-1"
                  >
                    Currency
                  </label>
                  <select
                    id="vendor-currency-select"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="CAD">CAD ($)</option>
                    <option value="AUD">AUD ($)</option>
                    <option value="INR">INR (₹)</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="vendor-email-input"
                  className="block text-xs font-medium text-[#111318] mb-1"
                >
                  Supplier Account Rep Email (optional)
                </label>
                <input
                  id="vendor-email-input"
                  type="email"
                  maxLength={254}
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="pricing@supplier.com"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                />
              </div>

              {mode === 'create_vendor_only' && (
                <div>
                  <label
                    htmlFor="vendor-notes-input"
                    className="block text-xs font-medium text-[#111318] mb-1"
                  >
                    Payment Terms &amp; Notes (optional)
                  </label>
                  <textarea
                    id="vendor-notes-input"
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Net 30, quarterly updates, minimum order qty..."
                    className="w-full px-3 py-2 text-sm bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                  />
                </div>
              )}
            </div>
          )}

          {mode === 'save_catalog' && (
            <div className="pt-3 border-t border-[#E2E6EE] space-y-3">
              {hasBothFiles && (
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#111318]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="save-target"
                      checked={saveTarget === 'updated_only'}
                      onChange={() => setSaveTarget('updated_only')}
                      className="accent-[#0D6E66]"
                    />
                    Save Updated file as newest snapshot
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="save-target"
                      checked={saveTarget === 'both_files'}
                      onChange={() => setSaveTarget('both_files')}
                      className="accent-[#0D6E66]"
                    />
                    Save both Baseline + Updated snapshots
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="snapshot-label-input"
                    className="block text-xs font-medium text-[#111318] mb-1"
                  >
                    Updated Snapshot Label <span className="text-[#BE123C]">*</span>
                  </label>
                  <input
                    id="snapshot-label-input"
                    type="text"
                    required
                    maxLength={120}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Q4 2026 Price List"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                  />
                </div>
                <div>
                  <label
                    htmlFor="snapshot-date-input"
                    className="block text-xs font-medium text-[#111318] mb-1"
                  >
                    Effective Date
                  </label>
                  <input
                    id="snapshot-date-input"
                    type="date"
                    required
                    value={effectiveDate}
                    onChange={(e) => setEffectiveDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                  />
                </div>
              </div>

              {saveTarget === 'both_files' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-[#F1F4F8] rounded-lg border border-[#E2E6EE]">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="baseline-label-input"
                      className="block text-xs font-medium text-[#475569] mb-1"
                    >
                      Baseline Snapshot Label
                    </label>
                    <input
                      id="baseline-label-input"
                      type="text"
                      required
                      maxLength={120}
                      value={baselineLabel}
                      onChange={(e) => setBaselineLabel(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="baseline-date-input"
                      className="block text-xs font-medium text-[#475569] mb-1"
                    >
                      Baseline Date
                    </label>
                    <input
                      id="baseline-date-input"
                      type="date"
                      required
                      value={baselineDate}
                      onChange={(e) => setBaselineDate(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {formError && (
            <p
              role="alert"
              className="text-xs text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-3.5 py-2"
            >
              {formError}
            </p>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rb-btn-secondary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rb-btn-primary px-5 py-2 text-xs font-medium disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {submitting
                ? 'Saving...'
                : mode === 'create_vendor_only'
                  ? 'Create Vendor'
                  : 'Save Snapshot'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
