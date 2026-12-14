import { useEffect, useRef, useState } from 'react';
import { FileCheck2, Lock, Scale, ShieldCheck, X } from 'lucide-react';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';

export type TrustLegalTab = 'privacy' | 'terms' | 'security';

interface TrustLegalModalProps {
  isOpen: boolean;
  initialTab: TrustLegalTab;
  onClose: () => void;
}

export function TrustLegalModal({ isOpen, initialTab, onClose }: TrustLegalModalProps) {
  const [activeTab, setActiveTab] = useState<TrustLegalTab>(initialTab);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) setActiveTab(initialTab);
  }, [isOpen, initialTab]);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  if (!isOpen) return null;

  const tabs: Array<{ id: TrustLegalTab; label: string; icon: typeof ShieldCheck }> = [
    { id: 'security', label: 'Security & Confidentiality', icon: ShieldCheck },
    { id: 'privacy', label: 'Privacy Policy (US / EU)', icon: Lock },
    { id: 'terms', label: 'Terms of Service', icon: Scale },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111318]/50 backdrop-blur-[2px] overflow-y-auto print:hidden"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="trust-legal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-white rounded-xl border border-[#E2E6EE] shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col rb-fade-in"
      >
        <div className="px-6 py-4 bg-[#F8F9FB] border-b border-[#E2E6EE] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="trust-legal-title" className="font-display text-base font-bold text-[#111318]">
              RateBook Trust, Privacy &amp; Commercial Terms
            </h2>
            <p className="text-xs text-[#475569]">
              Designed for wholesale, hospitality, and retail procurement teams in the US &amp; EU
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal and security information"
            className="p-1.5 text-[#475569] hover:text-[#111318] rounded-lg hover:bg-[#F1F4F8] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Strip */}
        <div
          role="tablist"
          aria-label="Trust and legal documents"
          className="px-6 pt-3 pb-0 bg-white border-b border-[#E2E6EE] flex flex-wrap gap-1.5 shrink-0"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0D6E66] text-[#0D6E66]'
                    : 'border-transparent text-[#475569] hover:text-[#111318]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Document Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-[#334155] leading-relaxed">
          {activeTab === 'security' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  1. Local-First Spreadsheet &amp; CSV Processing
                </h3>
                <p className="mt-1">
                  Supplier Excel workbooks (.xlsx, .xls) and CSV files compared in RateBook run
                  directly inside your browser memory. When using the Zero-Login Price Checker
                  without signing in, raw catalog files are not written to our servers.
                </p>
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  2. Client-Side Contract Note Vault (AES-256-GCM Zero-Knowledge)
                </h3>
                <p className="mt-1">
                  Confidential supplier notes, contract addendums, and negotiated rebate terms can be
                  end-to-end encrypted in your browser using the W3C Web Crypto API. Encryption uses
                  AES-256-GCM with keys derived via PBKDF2 (150,000 iterations of SHA-256 and unique salts).
                  Your passphrase is never sent to our servers, stored in cookies, or written to disk.
                  Only holders of the passphrase can decrypt the note in memory.
                </p>
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  3. Multi-Tenant Isolation &amp; Multi-Seat RBAC Rules
                </h3>
                <p className="mt-1">
                  Cloud workspaces enforce cryptographic Google Authentication and strict Firestore
                  database security rules. Team collaboration is governed by verified member UID
                  access grants (<code className="font-mono text-[11px] bg-[#F1F4F8] px-1 py-0.5 rounded">memberAccess/{'{uid}'}</code>),
                  enforcing role-based permissions (Workspace Owner, Finance Approver, Procurement Buyer,
                  Read-Only Analyst) directly at the database layer. External integrations (QuickBooks,
                  Shopify, Xero, Slack) use encrypted session tokens with HttpOnly, Secure, SameSite=None
                  cookies—never browser localStorage.
                </p>
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  4. Server-Side k-Anonymity Peer Benchmark Aggregation (25+ Buyers)
                </h3>
                <p className="mt-1">
                  Peer price benchmarking is strictly opt-in and off by default. Contributing strips
                  all company names, buyer emails, invoice numbers, and customer identifiers,
                  publishing only normalized distributor unit costs indexed via one-way HMAC contributor
                  hashes. Percentile benchmarks (P25, Median, P75) unlock exclusively when a SKU reaches
                  at least 25 distinct buyer organizations. You can opt out and purge contributions in one
                  click at any time.
                </p>
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  5. Commercial Rate Confidentiality &amp; Zero AI Model Training
                </h3>
                <p className="mt-1">
                  When you explicitly upload a scanned PDF catalog or invoice for AI table
                  extraction, document bytes are transmitted over TLS 1.3 strictly to extract line
                  items for your session. Your negotiated unit prices, supplier contracts, and
                  dispute letters are never used to train foundation models and never shared with
                  competitors.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  Data Controller &amp; US / EEA / UK Privacy Commitment
                </h3>
                <p className="mt-1">
                  Effective Date: December 2026. RateBook collects only the information necessary to
                  provide procurement audit and AP recovery services: Google Workspace / Firebase
                  identity (name, verified email), saved supplier rate cards, uploaded audit drafts,
                  and billing metadata.
                </p>
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  Your Rights (GDPR Art. 15–20 &amp; CCPA)
                </h3>
                <p className="mt-1">
                  You retain full ownership of all uploaded rate sheets and bill audits. Inside
                  Settings &amp; Integrations you can export your complete workspace as portable JSON
                  at any time, purge anonymized benchmark signals, or permanently erase every local
                  and cloud record with one confirmation. For GDPR Data Processing Addendum (DPA)
                  requests or privacy inquiries, email{' '}
                  <a
                    href="mailto:support@ratebook.app"
                    className="font-semibold text-[#0D6E66] hover:underline"
                  >
                    support@ratebook.app
                  </a>
                  .
                </p>
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  Essential Cookies Only
                </h3>
                <p className="mt-1">
                  RateBook uses zero third-party ad-tracking pixels. Cookies are limited strictly to
                  encrypted HttpOnly OAuth session handles and guest AI extraction quota protection.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'terms' && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  1. Software Scope &amp; Financial Verification
                </h3>
                <p className="mt-1">
                  RateBook provides automated spreadsheet diffing, pack-size unit-cost math, and
                  accounts-payable bill variance auditing. Customers remain responsible for verifying
                  supplier credit memos, purchase orders, and ledger postings before final accounting
                  settlement.
                </p>
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  2. Subscriptions, Trials &amp; Cancellation
                </h3>
                <p className="mt-1">
                  The Free Price Checker &amp; Shrinkflation Audit is available with no credit card
                  required. Paid subscriptions (Growth $249/mo, Scale $499/mo, Enterprise $799/mo,
                  or annual equivalents) include full US sales tax / EU VAT invoicing and can be
                  canceled anytime prior to renewal without penalty.
                </p>
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#111318]">
                  3. Support &amp; Commercial Contact
                </h3>
                <p className="mt-1">
                  Procurement onboarding, annual ACH/wire invoicing, and security questionnaires are
                  handled via{' '}
                  <a
                    href="mailto:support@ratebook.app"
                    className="font-semibold text-[#0D6E66] hover:underline"
                  >
                    support@ratebook.app
                  </a>
                  .
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 bg-[#F8F9FB] border-t border-[#E2E6EE] flex items-center justify-between gap-3 shrink-0 text-xs">
          <span className="text-[#475569]">Questions? Email support@ratebook.app</span>
          <button
            type="button"
            onClick={onClose}
            className="rb-btn-primary px-4 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
