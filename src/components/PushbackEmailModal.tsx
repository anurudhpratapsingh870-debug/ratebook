import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Copy, FileCheck2, Loader2, Send, Sparkles, X } from 'lucide-react';
import { generatePushbackEmail } from '../lib/diffEngine';
import { requestAiNegotiationDraft } from '../lib/liveIntegrations';
import type { DisputeRecord } from '../lib/sampleSuiteData';
import type { DiffRow } from '../lib/types';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';

type NegotiationTone = 'collaborative' | 'firm_audit' | 'executive_escalation';

const TONE_OPTIONS: { id: NegotiationTone; label: string }[] = [
  { id: 'collaborative', label: 'Collaborative' },
  { id: 'firm_audit', label: 'Firm Audit' },
  { id: 'executive_escalation', label: 'Executive Escalation' },
];

interface PushbackEmailModalProps {
  isOpen: boolean;
  rows: DiffRow[];
  selectedCount?: number;
  supplierLabel: string;
  vendorId?: string;
  currency: string;
  defaultRecipientEmail?: string;
  googleWorkspaceConnected?: boolean;
  onSendGmail?: (params: { to: string; subject: string; body: string }) => Promise<void>;
  onLogDispute?: (
    dispute: Omit<DisputeRecord, 'id' | 'ownerId' | 'updatedAtIso'>
  ) => Promise<string | void>;
  onOpenDisputes?: (disputeId?: string) => void;
  onClose: () => void;
}

export function PushbackEmailModal({
  isOpen,
  rows,
  selectedCount = 0,
  supplierLabel,
  vendorId,
  currency,
  defaultRecipientEmail = '',
  googleWorkspaceConnected = false,
  onSendGmail,
  onLogDispute,
  onOpenDisputes,
  onClose,
}: PushbackEmailModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [copied, setCopied] = useState(false);
  const [loggedId, setLoggedId] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);

  const [tone, setTone] = useState<NegotiationTone>('firm_audit');
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiTalkingPoints, setAiTalkingPoints] = useState<string[]>([]);
  const [aiEnhanced, setAiEnhanced] = useState(false);

  const [gmailConfirmOpen, setGmailConfirmOpen] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState(defaultRecipientEmail);
  const [gmailSending, setGmailSending] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [gmailSentTo, setGmailSentTo] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const draft = generatePushbackEmail(rows, supplierLabel, currency);
    setSubject(draft.subject);
    setBody(draft.body);
    setCopied(false);
    setLoggedId(null);
    setAiError(null);
    setAiTalkingPoints([]);
    setAiEnhanced(false);
    setGmailConfirmOpen(false);
    setRecipientEmail(defaultRecipientEmail);
    setGmailError(null);
    setGmailSentTo(null);
  }, [isOpen, rows, supplierLabel, currency, defaultRecipientEmail]);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  if (!isOpen) return null;

  const handleCopy = async () => {
    const fullText = `Subject: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const el = document.createElement('textarea');
      el.value = fullText;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleEnhanceWithAi = async () => {
    setAiError(null);
    setAiDrafting(true);
    try {
      const prioritized = rows
        .filter((r) => r.status === 'shrinkflation' || r.status === 'hike' || r.extremeAnomaly)
        .sort((a, b) => (b.unitCostDeltaPct ?? 0) - (a.unitCostDeltaPct ?? 0))
        .slice(0, 12);

      const fallbackRows = prioritized.length > 0 ? prioritized : rows.slice(0, 8);
      const items = fallbackRows.map((r) => ({
        sku: r.sku,
        name: r.name,
        status: r.extremeAnomaly ? 'extreme_anomaly' : r.status,
        oldUnitCost: Number(r.oldItem?.unitCost ?? 0),
        newUnitCost: Number(r.newItem?.unitCost ?? 0),
        deltaPct: Number(r.unitCostDeltaPct ?? 0),
        oldPackQty: Number(r.oldItem?.packQty ?? 1),
        newPackQty: Number(r.newItem?.packQty ?? 1),
      }));

      const result = await requestAiNegotiationDraft({
        supplierLabel,
        currency,
        tone,
        items,
      });
      setSubject(result.subject);
      setBody(result.body);
      setAiTalkingPoints(result.talkingPoints);
      setAiEnhanced(true);
    } catch (err: unknown) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Could not generate AI negotiation draft right now.'
      );
    } finally {
      setAiDrafting(false);
    }
  };

  const handleSaveToDisputes = async () => {
    if (!onLogDispute) return;
    setLogging(true);
    try {
      const flagged = rows.filter(
        (r) => r.status === 'hike' || r.status === 'shrinkflation' || r.extremeAnomaly
      );
      const hasShrink = flagged.some((r) => r.status === 'shrinkflation');
      const estClaim =
        Math.round(
          flagged.reduce((acc, r) => acc + Math.max(0, (r.unitCostDelta ?? 0) * 100), 0) * 100
        ) / 100;

      const createdId = await onLogDispute({
        vendorId: vendorId || 'compare_pushback',
        vendorName: supplierLabel,
        type: hasShrink ? 'shrinkflation' : 'price_hike',
        referenceLabel: `${supplierLabel} — ${flagged.length} Flagged SKUs`,
        currency,
        claimedAmount: estClaim > 0 ? estClaim : 500,
        recoveredAmount: 0,
        status: 'sent',
        approvalStatus: 'pending',
        counterOfferNote: `Generated ${aiEnhanced ? `AI (${tone.replace('_', ' ')})` : 'audit'} pushback draft covering ${flagged.length} hiked/shrunk SKUs.`,
        emailSubject: subject,
        emailBody: body,
      });
      setLoggedId(typeof createdId === 'string' ? createdId : 'logged');
    } finally {
      setLogging(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111318]/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pushback-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-xl border border-[#E2E6EE] shadow-2xl overflow-hidden rb-fade-in"
      >
        <div className="px-6 py-4 border-b border-[#E2E6EE] flex items-center justify-between gap-4 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="pushback-modal-title"
                className="font-display text-base font-semibold text-[#111318]"
              >
                Supplier Pushback Email Draft
              </h2>
              {selectedCount > 0 && (
                <span className="text-[11px] font-mono font-semibold text-[#0D6E66] bg-[#F0FDFA] border border-[#99F6E4] px-2 py-0.5 rounded">
                  Drafting for {selectedCount} selected {selectedCount === 1 ? 'SKU' : 'SKUs'}
                </span>
              )}
            </div>
            <p className="text-xs text-[#475569] mt-0.5">
              Pre-filled with your flagged hikes, shrinkflation math, and anomaly checks — or
              tailor with AI.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close email draft modal"
            className="p-1.5 text-[#475569] hover:text-[#111318] rounded-lg hover:bg-[#F1F4F8] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4 overflow-y-auto">
          {/* AI Negotiation Strategist Controls */}
          <div className="p-3 bg-[#F8F9FB] border border-[#E2E6EE] rounded-lg flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#475569] mr-1">Tone:</span>
              {TONE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTone(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    tone === opt.id
                      ? 'bg-[#111318] text-white'
                      : 'bg-white text-[#475569] border border-[#CBD2DE] hover:text-[#111318]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="ai-enhance-pushback-btn"
              disabled={aiDrafting || rows.length === 0}
              onClick={() => void handleEnhanceWithAi()}
              className="rb-btn-ink inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {aiDrafting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#2DD4BF]" />
              )}
              {aiDrafting
                ? 'Drafting with AI...'
                : aiEnhanced
                  ? 'Regenerate AI Draft'
                  : 'Enhance with AI'}
            </button>
          </div>

          {aiError && (
            <div
              role="alert"
              className="px-3.5 py-2.5 bg-[#FFF1F2] border border-[#FECDD3] rounded-lg text-xs text-[#BE123C]"
            >
              {aiError}
            </div>
          )}

          <div>
            <label
              htmlFor="pushback-subject"
              className="block text-xs font-medium text-[#111318] mb-1"
            >
              Subject
            </label>
            <input
              id="pushback-subject"
              type="text"
              data-autofocus="true"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="pushback-body"
                className="block text-xs font-medium text-[#111318]"
              >
                Message Body
              </label>
              {aiEnhanced && (
                <span className="text-[11px] font-medium text-[#15803D]">
                  ✓ Tailored by AI Negotiation Strategist
                </span>
              )}
            </div>
            <textarea
              id="pushback-body"
              rows={11}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full px-3 py-2.5 text-xs font-mono leading-relaxed bg-[#F1F4F8] border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
            />
          </div>

          {aiTalkingPoints.length > 0 && (
            <div
              data-testid="ai-talking-points"
              className="p-3.5 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg space-y-1.5"
            >
              <div className="text-xs font-semibold text-[#15803D]">
                Negotiation Call Talking Points
              </div>
              <ul className="space-y-1 text-xs text-[#111318] list-disc pl-4">
                {aiTalkingPoints.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          {gmailConfirmOpen && onSendGmail && (
            <div className="p-4 rounded-xl bg-[#F0FDFA] border border-[#99F6E4] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#0D6E66]">
                  Confirm Live Gmail Delivery
                </div>
                <button
                  type="button"
                  disabled={gmailSending}
                  onClick={() => {
                    setGmailConfirmOpen(false);
                    setGmailError(null);
                  }}
                  className="text-xs text-[#475569] hover:text-[#111318] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <p className="text-xs text-[#111318]">
                This sends a real email directly from your connected Gmail account. Verify the
                recipient before confirming.
                {!googleWorkspaceConnected &&
                  ' You will be prompted to connect Google Workspace if not yet authorized.'}
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="supplier-rep@vendor.com"
                  aria-label="Supplier recipient email"
                  className="flex-1 px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66]"
                />
                <button
                  type="button"
                  disabled={gmailSending || !recipientEmail.trim() || !subject.trim()}
                  onClick={async () => {
                    const trimmed = recipientEmail.trim();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
                      setGmailError('Enter a valid supplier email address.');
                      return;
                    }
                    setGmailSending(true);
                    setGmailError(null);
                    try {
                      await onSendGmail({ to: trimmed, subject, body });
                      setGmailSentTo(trimmed);
                      setGmailConfirmOpen(false);
                    } catch (err: unknown) {
                      setGmailError(
                        err instanceof Error ? err.message : 'Unable to send email via Gmail.'
                      );
                    } finally {
                      setGmailSending(false);
                    }
                  }}
                  className="rb-btn-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {gmailSending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  {gmailSending ? 'Sending...' : 'Confirm & Send via Gmail'}
                </button>
              </div>
              {gmailError && (
                <div role="alert" className="text-xs text-[#BE123C]">
                  {gmailError}
                </div>
              )}
            </div>
          )}

          {gmailSentTo && (
            <div className="px-3.5 py-2.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#15803D] flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>Sent via Gmail to {gmailSentTo}.</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#E2E6EE] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-3 shrink-0">
          {onLogDispute ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={logging || Boolean(loggedId)}
                onClick={() => void handleSaveToDisputes()}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <FileCheck2 className="w-3.5 h-3.5 text-[#15803D]" />
                {loggedId
                  ? 'Saved in Disputes'
                  : logging
                    ? 'Saving...'
                    : 'Log in Disputes Tracker'}
              </button>
              {loggedId && onOpenDisputes && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDisputes(loggedId === 'logged' ? undefined : loggedId);
                  }}
                  className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-lg cursor-pointer"
                >
                  Open in Disputes
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rb-btn-secondary px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              Close
            </button>
            {onSendGmail && !gmailConfirmOpen && (
              <button
                type="button"
                onClick={() => {
                  setGmailError(null);
                  setGmailConfirmOpen(true);
                }}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 text-[#0D6E66]" />
                Send via Gmail
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="rb-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied to Clipboard' : 'Copy Draft'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
