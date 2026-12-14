import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getPlanDefinition, type PlanTierId } from '../lib/billingPlans';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';

interface ProWaitlistModalProps {
  isOpen: boolean;
  initialTab?: 'plans' | 'sovereignty';
  planTier?: PlanTierId;
  defaultFeature?: string;
  vendorCount?: number;
  disputeCount?: number;
  monthlyAiExtractions?: number;
  onClose: () => void;
  onExportBackup?: () => void;
  onImportBackupFile?: (file: File) => Promise<{ success: boolean; error?: string }>;
  onDeleteAllData?: () => Promise<{ success: boolean; error?: string }>;
}

const PRICING_TIERS = [
  {
    id: 'Free Checker ($0)',
    name: 'Free Checker',
    price: '$0',
    cadence: 'forever',
    tagline: 'Instant zero-login price-hike & shrinkflation diff',
    highlights: [
      'Unlimited browser CSV/Excel diffs',
      'Up to 3 saved vendors & 5 AI PDFs/mo',
      'Pushback email generator',
    ],
  },
  {
    id: 'Growth ($249/mo)',
    name: 'Growth',
    price: '$249',
    cadence: '/ mo',
    badge: 'Recommended',
    tagline: 'Automated AP Overcharge Guard + QuickBooks sync',
    highlights: [
      'Up to 25 saved vendors & 150 AI PDFs/mo',
      'QuickBooks Online 90-day bills sync & 3 seats',
      '1-click VendorCredit write-back & bills@ inbox',
    ],
  },
  {
    id: 'Scale ($499/mo)',
    name: 'Scale',
    price: '$499',
    cadence: '/ mo',
    tagline: 'Multi-unit F&B, wholesale & Shopify brands',
    highlights: [
      'Unlimited vendors & 400 AI PDFs/mo',
      'Live Shopify variant unit-cost bridge & 8 seats',
      'Approval workflows & multi-location RBAC',
    ],
  },
  {
    id: 'Enterprise ($799/mo)',
    name: 'Enterprise',
    price: '$799',
    cadence: '/ mo',
    tagline: 'High-volume distribution & finance teams',
    highlights: [
      '20 buyer & AP seats + custom thresholds',
      '1,500 AI PDF extractions / mo',
      'NetSuite / Cin7 + dedicated onboarding SLA',
    ],
  },
];

const PRO_FEATURES = [
  'QuickBooks Online 90-day bill overcharge audit & VendorCredit write-back',
  'Automated bills@ inbox + Gmail attachment overcharge detection',
  'Saved supplier catalog memory & opt-in peer price benchmarks',
  'Live Shopify variant COGS bridge & ERP export templates',
];

const ROLES = [
  'Wholesale Distributor / Importer',
  'Restaurant / Multi-Unit F&B Procurement',
  'E-commerce / Shopify / CPG Brand',
  'Controller / Accounts Payable Manager',
  'Operations / Finance Analyst',
];

const STORAGE_KEY = 'ratebook_pro_waitlist_v1';

export function ProWaitlistModal({
  isOpen,
  initialTab = 'plans',
  planTier = 'free',
  defaultFeature,
  vendorCount = 0,
  disputeCount = 0,
  monthlyAiExtractions = 0,
  onClose,
  onExportBackup,
  onImportBackupFile,
  onDeleteAllData,
}: ProWaitlistModalProps) {
  const activePlan = getPlanDefinition(planTier);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'plans' | 'sovereignty'>(initialTab);
  const [selectedTier, setSelectedTier] = useState('Growth ($249/mo)');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState(ROLES[0]);
  const [topFeature, setTopFeature] = useState(PRO_FEATURES[0]);
  const [monthlySuppliers, setMonthlySuppliers] = useState('5–20 suppliers');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  // Sovereignty tab states
  const [restoring, setRestoring] = useState(false);
  const [restoreFeedback, setRestoreFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [wipeInput, setWipeInput] = useState('');
  const [wiping, setWiping] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setError(null);
    setRestoreFeedback(null);
    setConfirmWipe(false);
    setWipeInput('');
    if (defaultFeature) {
      const matched = PRO_FEATURES.find((f) =>
        f.toLowerCase().includes(defaultFeature.toLowerCase())
      );
      if (matched) setTopFeature(matched);
    }
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { email?: string };
        if (parsed.email) setSubmittedEmail(parsed.email);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [isOpen, initialTab, defaultFeature]);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = email.trim();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setError('Please enter a valid work email address.');
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleaned,
          role,
          topFeature: `${selectedTier} · ${topFeature}`,
          monthlySuppliers,
        }),
      });
      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'Could not save your request. Please try again.');
      }

      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            email: cleaned,
            topFeature,
            selectedTier,
            createdAt: new Date().toISOString(),
          })
        );
      } catch {
        // Ignore storage errors
      }
      setSubmittedEmail(cleaned);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onImportBackupFile) return;
    setRestoring(true);
    setRestoreFeedback(null);
    try {
      const res = await onImportBackupFile(file);
      if (res.success) {
        setRestoreFeedback({ type: 'success', message: 'Workspace restored successfully!' });
      } else {
        setRestoreFeedback({ type: 'error', message: res.error || 'Failed to restore backup.' });
      }
    } catch (err) {
      setRestoreFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to parse backup bundle.',
      });
    } finally {
      setRestoring(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExecuteWipe = async () => {
    if (!onDeleteAllData || wipeInput.trim().toUpperCase() !== 'DELETE') return;
    setWiping(true);
    try {
      const res = await onDeleteAllData();
      if (res.success) {
        setRestoreFeedback({
          type: 'success',
          message: 'All workspace data and cloud records were completely erased.',
        });
        setConfirmWipe(false);
        setWipeInput('');
      } else {
        setRestoreFeedback({ type: 'error', message: res.error || 'Failed to erase data.' });
      }
    } catch (err) {
      setRestoreFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Error during data erase.',
      });
    } finally {
      setWiping(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111318]/45 backdrop-blur-[2px] overflow-y-auto"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pro-waitlist-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-white rounded-xl border border-[#E2E6EE] shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col rb-fade-in"
      >
        <div className="px-6 py-4 bg-[#F1F4F8] border-b border-[#E2E6EE] flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="text-xs font-mono font-medium text-[#0D6E66]">
              RateBook Trust &amp; Commercial Model · Transparent Pricing &amp; Portability
            </div>
            <h2
              id="pro-waitlist-title"
              className="font-display text-lg font-semibold text-[#111318] mt-0.5"
            >
              Plans, Usage &amp; Data Sovereignty
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Honest usage meters, founding early access pricing, and complete workspace data export/wipe.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Plans modal"
            className="p-1.5 text-[#475569] hover:text-[#111318] rounded-lg hover:bg-[#E2E6EE]/60 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-6 border-b border-[#E2E6EE] bg-white flex items-center gap-6 text-xs font-medium shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('plans')}
            className={`py-3 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'plans'
                ? 'border-[#0D6E66] text-[#0D6E66] font-semibold'
                : 'border-transparent text-[#475569] hover:text-[#111318]'
            }`}
          >
            Plans &amp; Founding Pricing
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sovereignty')}
            className={`py-3 border-b-2 transition-colors cursor-pointer ${
              activeTab === 'sovereignty'
                ? 'border-[#0D6E66] text-[#0D6E66] font-semibold'
                : 'border-transparent text-[#475569] hover:text-[#111318]'
            }`}
          >
            Usage &amp; Data Sovereignty (Export / Wipe)
          </button>
        </div>

        <div className="px-6 py-5 overflow-y-auto space-y-5">
          {activeTab === 'plans' ? (
            <>
              {/* Live Usage Meter */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E6EE] border border-[#E2E6EE] rounded-lg overflow-hidden text-xs">
                <div className="bg-[#F1F4F8] px-3 py-2.5">
                  <div className="text-[#475569]">Saved Vendors</div>
                  <div className="font-mono tabular-nums font-bold text-[#111318] mt-0.5">
                    {vendorCount}{' '}
                    <span className="font-normal text-[#475569]">
                      / {activePlan.limits.maxVendors ?? 'Unlimited'} {activePlan.name}
                    </span>
                  </div>
                </div>
                <div className="bg-[#F1F4F8] px-3 py-2.5">
                  <div className="text-[#475569]">Tracked Disputes</div>
                  <div className="font-mono tabular-nums font-bold text-[#111318] mt-0.5">
                    {disputeCount} <span className="font-normal text-[#475569]">active</span>
                  </div>
                </div>
                <div className="bg-[#F1F4F8] px-3 py-2.5">
                  <div className="text-[#475569]">AI Extractions (Mo)</div>
                  <div className="font-mono tabular-nums font-bold text-[#111318] mt-0.5">
                    {monthlyAiExtractions}{' '}
                    <span className="font-normal text-[#475569]">
                      / {activePlan.limits.monthlyAiExtractions.toLocaleString()} {activePlan.name}
                    </span>
                  </div>
                </div>
                <div className="bg-[#F1F4F8] px-3 py-2.5">
                  <div className="text-[#475569]">Browser CSV Diffs</div>
                  <div className="font-mono font-bold text-[#15803D] mt-0.5">Unlimited Free</div>
                </div>
              </div>

              {/* 4-Tier Pricing Ledger */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E6EE] border border-[#E2E6EE] rounded-xl overflow-hidden">
                {PRICING_TIERS.map((tier) => {
                  const isSelected = selectedTier === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setSelectedTier(tier.id)}
                      className={`p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-between ${
                        isSelected
                          ? 'bg-[#F0FAF8] border-t-2 border-t-[#0D6E66]'
                          : 'bg-white hover:bg-[#F8F9FB]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-display text-sm font-semibold text-[#111318]">
                            {tier.name}
                          </span>
                          {tier.badge && (
                            <span className="text-[10px] font-mono uppercase tracking-[0.06em] font-semibold text-[#0D6E66]">
                              {tier.badge}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex items-baseline gap-1">
                          <span className="font-mono tabular-nums text-xl font-bold text-[#111318]">
                            {tier.price}
                          </span>
                          <span className="text-[11px] text-[#475569]">{tier.cadence}</span>
                        </div>
                        <p className="text-[11px] text-[#475569] mt-1">{tier.tagline}</p>
                        <ul className="mt-2.5 space-y-1 text-[11px] text-[#111318]">
                          {tier.highlights.map((h) => (
                            <li key={h} className="flex items-start gap-1.5">
                              <Check className="w-3 h-3 text-[#0D6E66] shrink-0 mt-0.5" />
                              <span>{h}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Founding Early Access Reservation Form */}
              {submittedEmail ? (
                <div className="py-4 text-center space-y-3 bg-[#F8F9FB] border border-[#E2E6EE] rounded-lg px-4">
                  <CheckCircle2 className="w-8 h-8 text-[#15803D] mx-auto" />
                  <h3 className="font-display text-base font-semibold text-[#111318]">
                    Early access reserved for {selectedTier}
                  </h3>
                  <p className="text-xs text-[#475569] max-w-md mx-auto leading-relaxed">
                    We saved <span className="font-mono text-[#111318]">{submittedEmail}</span> and
                    will send your global USD/EUR checkout link (with founding pricing lock) for{' '}
                    <span className="font-medium text-[#111318]">{topFeature}</span>.
                  </p>
                  <div className="pt-2 flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSubmittedEmail(null);
                        setEmail('');
                        try {
                          window.localStorage.removeItem(STORAGE_KEY);
                        } catch {
                          // Ignore
                        }
                      }}
                      className="text-xs text-[#475569] hover:text-[#111318] underline underline-offset-4 cursor-pointer"
                    >
                      Use a different email
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="rb-btn-ink px-5 py-2 text-xs font-medium rounded-lg cursor-pointer"
                    >
                      Back to RateBook
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmit}
                  noValidate
                  className="space-y-3.5 pt-3 border-t border-[#E2E6EE]"
                >
                  {error && (
                    <div
                      role="alert"
                      className="px-3.5 py-2.5 text-xs text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-lg"
                    >
                      {error}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="pro-email"
                        className="block text-xs font-medium text-[#111318] mb-1"
                      >
                        Work Email
                      </label>
                      <input
                        id="pro-email"
                        type="email"
                        required
                        data-autofocus="true"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="buyer@yourcompany.com"
                        className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] placeholder:text-[#475569] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="pro-role"
                        className="block text-xs font-medium text-[#111318] mb-1"
                      >
                        Your Role
                      </label>
                      <select
                        id="pro-role"
                        value={role}
                        onChange={(e) => setRole(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="pro-suppliers"
                        className="block text-xs font-medium text-[#111318] mb-1"
                      >
                        Active Suppliers
                      </label>
                      <select
                        id="pro-suppliers"
                        value={monthlySuppliers}
                        onChange={(e) => setMonthlySuppliers(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                      >
                        <option value="1–4 suppliers">1–4 suppliers</option>
                        <option value="5–20 suppliers">5–20 suppliers</option>
                        <option value="21–50 suppliers">21–50 suppliers</option>
                        <option value="50+ suppliers">50+ suppliers</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="pro-feature"
                      className="block text-xs font-medium text-[#111318] mb-1"
                    >
                      #1 Workflow You Want Automated First
                    </label>
                    <select
                      id="pro-feature"
                      value={topFeature}
                      onChange={(e) => setTopFeature(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                    >
                      {PRO_FEATURES.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11px] text-[#475569]">
                      Early-access reservation only — no payment collected today.
                    </span>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={onClose}
                        className="rb-btn-secondary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
                      >
                        Close
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="rb-btn-primary inline-flex items-center gap-2 px-5 py-2 text-xs font-medium disabled:opacity-60 rounded-lg cursor-pointer"
                      >
                        {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Reserve {selectedTier} (Free Waitlist)
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </>
          ) : (
            /* Sovereignty & Portability Tab */
            <div className="space-y-5">
              {/* Live Usage Meter */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#111318]">Current Workspace Usage</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E6EE] border border-[#E2E6EE] rounded-lg overflow-hidden text-xs">
                  <div className="bg-[#F1F4F8] px-3 py-2.5">
                    <div className="text-[#475569]">Saved Vendors</div>
                    <div className="font-mono tabular-nums font-bold text-[#111318] mt-0.5">
                      {vendorCount}{' '}
                      <span className="font-normal text-[#475569]">
                        / {activePlan.limits.maxVendors ?? 'Unlimited'} {activePlan.name}
                      </span>
                    </div>
                  </div>
                  <div className="bg-[#F1F4F8] px-3 py-2.5">
                    <div className="text-[#475569]">Tracked Disputes</div>
                    <div className="font-mono tabular-nums font-bold text-[#111318] mt-0.5">
                      {disputeCount} <span className="font-normal text-[#475569]">active</span>
                    </div>
                  </div>
                  <div className="bg-[#F1F4F8] px-3 py-2.5">
                    <div className="text-[#475569]">AI Extractions (Mo)</div>
                    <div className="font-mono tabular-nums font-bold text-[#111318] mt-0.5">
                      {monthlyAiExtractions}{' '}
                      <span className="font-normal text-[#475569]">
                        / {activePlan.limits.monthlyAiExtractions.toLocaleString()} {activePlan.name}
                      </span>
                    </div>
                  </div>
                  <div className="bg-[#F1F4F8] px-3 py-2.5">
                    <div className="text-[#475569]">Browser CSV Diffs</div>
                    <div className="font-mono font-bold text-[#15803D] mt-0.5">Unlimited Free</div>
                  </div>
                </div>
              </div>

              {restoreFeedback && (
                <div
                  className={`p-3 text-xs rounded-lg border ${
                    restoreFeedback.type === 'success'
                      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                      : 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                  }`}
                >
                  {restoreFeedback.message}
                </div>
              )}

              {/* Section 1: JSON Export */}
              <div className="p-4 rounded-xl border border-[#E2E6EE] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Download className="w-4 h-4 text-[#0D6E66]" />
                    <h3 className="font-display text-sm font-semibold text-[#111318]">
                      Full Workspace Backup (.json)
                    </h3>
                  </div>
                  <p className="text-xs text-[#475569] max-w-lg leading-relaxed">
                    Download an offline, cryptographically verifiable JSON snapshot containing all
                    vendors, rate card snapshots, SKU crosswalks, RFQ leveling scenarios, and your
                    invoice audit history ledger. No lock-in.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onExportBackup}
                  className="rb-btn-ink inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  Download Backup Bundle
                </button>
              </div>

              {/* Section 2: JSON Import / Restore */}
              <div className="p-4 rounded-xl border border-[#E2E6EE] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Upload className="w-4 h-4 text-[#0D6E66]" />
                    <h3 className="font-display text-sm font-semibold text-[#111318]">
                      Restore / Merge Workspace (.json)
                    </h3>
                  </div>
                  <p className="text-xs text-[#475569] max-w-lg leading-relaxed">
                    Restore previously exported RateBook backups or merge vendor catalogs across team
                    machines without sending raw vendor files to external servers.
                  </p>
                </div>
                <div className="shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => fileInputRef.current?.click()}
                    className="rb-btn-secondary inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {restoring ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 shrink-0" />
                    )}
                    Select Backup File
                  </button>
                </div>
              </div>

              {/* Section 3: Data Deletion & Privacy Sovereignty */}
              <div className="p-4 rounded-xl border border-[#FECDD3] bg-[#FFF1F2]/40 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#BE123C] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#BE123C]">
                      Permanently Erase All Workspace Data
                    </h3>
                    <p className="text-xs text-[#881337] mt-0.5 leading-relaxed">
                      Wipes all local browser storage, active comparison cache, rate card history,
                      and cloud Firestore vendor records. This action cannot be reversed.
                    </p>
                  </div>
                </div>

                {!confirmWipe ? (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setConfirmWipe(true)}
                      className="px-3.5 py-1.5 text-xs font-medium text-[#BE123C] bg-white border border-[#FECDD3] hover:bg-[#FFE4E6] rounded-lg cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      Erase All Workspace Data...
                    </button>
                  </div>
                ) : (
                  <div className="p-3 bg-white border border-[#FECDD3] rounded-lg space-y-2.5">
                    <p className="text-xs font-medium text-[#111318]">
                      Type <span className="font-mono font-bold text-[#BE123C]">DELETE</span> below
                      to permanently purge all vendors, snapshots, and drafts:
                    </p>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={wipeInput}
                        onChange={(e) => setWipeInput(e.target.value)}
                        placeholder="Type DELETE"
                        className="px-3 py-1.5 text-xs border border-[#FECDD3] rounded-lg font-mono focus:outline-none focus:ring-1 focus:ring-[#BE123C]"
                      />
                      <button
                        type="button"
                        disabled={wipeInput.trim().toUpperCase() !== 'DELETE' || wiping}
                        onClick={handleExecuteWipe}
                        className="px-4 py-1.5 text-xs font-semibold text-white bg-[#BE123C] hover:bg-[#9F1239] disabled:opacity-50 rounded-lg cursor-pointer flex items-center gap-1.5"
                      >
                        {wiping ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        Confirm Permanent Erase
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmWipe(false);
                          setWipeInput('');
                        }}
                        className="text-xs text-[#475569] hover:text-[#111318] px-2 py-1.5 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
