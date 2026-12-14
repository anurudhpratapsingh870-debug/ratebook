import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  CloudDownload,
  Copy,
  Download,
  FileCheck2,
  History,
  Inbox,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { escapeCsvCell, formatCurrencyValue } from '../lib/diffEngine';
import { getOptionalAuthHeaders } from '../lib/firebase';
import {
  auditInvoiceAgainstRateCard,
  evaluateInboundAlertRules,
  generateCreditMemoEmail,
  inferInvoiceColumnMapping,
  parseInvoiceRows,
  type InboundAlertDigest,
  type InvoiceAuditHistoryRecord,
  type InvoiceAuditResult,
  type InvoiceLineInput,
} from '../lib/invoiceGuard';
import {
  buildInboundWebhookCurl,
  fetchInboundEvents,
  getOrCreateWorkspaceToken,
  rotateWorkspaceToken,
  postInboundEmailEvent,
  type InboundAuditEventRecord,
} from '../lib/liveIntegrations';
import { LIVE_DIFF_RATECARD_ID } from '../lib/pipelineAdapters';
import { buildInvoiceAuditTimelineItems } from '../lib/processTimeline';
import type { SyncedBillRecord } from '../lib/quickbooksBridge';
import { DOWNLOADABLE_SAMPLE_FILES } from '../lib/sampleData';
import type { DisputeRecord, WorkspaceSettingsRecord } from '../lib/sampleSuiteData';
import { deriveInvoiceGuardWorkflowStep } from '../lib/stepperState';
import type { CatalogSnapshotRecord, VendorRecord } from '../lib/vendorHistory';
import { AnimatedStepper, Step } from './AnimatedStepper';
import { InitialsAvatar } from './InitialsAvatar';
import { ProcessTimeline } from './ProcessTimeline';

interface InvoiceGuardWorkspaceProps {
  vendors: VendorRecord[];
  snapshotsByVendor: Record<string, CatalogSnapshotRecord[]>;
  liveDiffRateCard: CatalogSnapshotRecord | null;
  liveDiffLabel: string | null;
  selectedVendorId: string;
  selectedRateCardId: string;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceLines: InvoiceLineInput[];
  settings: WorkspaceSettingsRecord;
  isAuthenticated: boolean;
  onSelectVendor: (vendorId: string) => void;
  onSelectRateCard: (rateCardId: string) => void;
  onChangeInvoiceNumber: (value: string) => void;
  onChangeInvoiceDate: (value: string) => void;
  onChangeInvoiceLines: (lines: InvoiceLineInput[]) => void;
  onLoadSampleForActiveRateCard: () => void;
  onLoadBaselineForActiveRateCard?: () => void;
  onSaveSettings: (next: WorkspaceSettingsRecord) => Promise<void>;
  onLogDispute: (
    dispute: Omit<DisputeRecord, 'id' | 'ownerId' | 'updatedAtIso'>
  ) => Promise<string | void>;
  onOpenDisputes: (disputeId?: string) => void;
  auditHistory?: InvoiceAuditHistoryRecord[];
  onSaveAuditToLedger?: (record: InvoiceAuditHistoryRecord) => void;
  onUpdateAuditStatus?: (id: string, status: InvoiceAuditHistoryRecord['status']) => void;
  onDeleteAuditFromLedger?: (id: string) => void;
  onReloadAuditLines?: (record: InvoiceAuditHistoryRecord) => void;
  onAiExtractionComplete?: () => void;
  fxRatesToUsd?: Record<string, number>;
  googleWorkspaceConnected?: boolean;
  onOpenGoogleImport?: (onFilePicked: (file: File) => void) => void;
  onSendGmailMessage?: (params: { to: string; subject: string; body: string }) => Promise<void>;
  onOpenSettings?: () => void;
  onNavigateCompare?: () => void;
  syncedBills?: SyncedBillRecord[];
  qboConnected?: boolean;
  qboSyncing?: boolean;
  qboSyncNotice?: string | null;
  onRunQbo90DayAudit?: () => Promise<void>;
  onAuditSyncedBill?: (bill: SyncedBillRecord) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function InvoiceGuardWorkspace({
  vendors,
  snapshotsByVendor,
  liveDiffRateCard,
  liveDiffLabel,
  selectedVendorId,
  selectedRateCardId,
  invoiceNumber,
  invoiceDate,
  invoiceLines,
  settings,
  isAuthenticated,
  onSelectVendor,
  onSelectRateCard,
  onChangeInvoiceNumber,
  onChangeInvoiceDate,
  onChangeInvoiceLines,
  onLoadSampleForActiveRateCard,
  onLoadBaselineForActiveRateCard,
  onSaveSettings,
  onLogDispute,
  onOpenDisputes,
  auditHistory = [],
  onSaveAuditToLedger,
  onUpdateAuditStatus,
  onDeleteAuditFromLedger,
  onReloadAuditLines,
  onAiExtractionComplete,
  fxRatesToUsd,
  googleWorkspaceConnected = false,
  onOpenGoogleImport,
  onSendGmailMessage,
  onOpenSettings,
  onNavigateCompare,
  syncedBills = [],
  qboConnected = false,
  qboSyncing = false,
  qboSyncNotice = null,
  onRunQbo90DayAudit,
  onAuditSyncedBill,
}: InvoiceGuardWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ledgerRef = useRef<HTMLDivElement | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'active' | 'ledger' | 'webhooks'>('active');
  const [showGuidedStepper, setShowGuidedStepper] = useState(false);
  const [guidedStep, setGuidedStep] = useState(1);
  const [templatesMenuOpen, setTemplatesMenuOpen] = useState(false);
  const [gmailRecipient, setGmailRecipient] = useState('');
  const [confirmGmailOpen, setConfirmGmailOpen] = useState(false);
  const [sendingGmail, setSendingGmail] = useState(false);
  const [gmailNotice, setGmailNotice] = useState<string | null>(null);
  const [gmailError, setGmailError] = useState<string | null>(null);

  const isLiveDiffSelected = selectedVendorId === LIVE_DIFF_RATECARD_ID && Boolean(liveDiffRateCard);

  const vendorSnapshots = useMemo(() => {
    if (isLiveDiffSelected && liveDiffRateCard) return [liveDiffRateCard];
    return snapshotsByVendor[selectedVendorId] ?? [];
  }, [isLiveDiffSelected, liveDiffRateCard, snapshotsByVendor, selectedVendorId]);

  const activeRateCard = useMemo(() => {
    if (isLiveDiffSelected && liveDiffRateCard) return liveDiffRateCard;
    if (vendorSnapshots.length === 0) return null;
    return (
      vendorSnapshots.find((s) => s.id === selectedRateCardId) ??
      vendorSnapshots[vendorSnapshots.length - 1]
    );
  }, [isLiveDiffSelected, liveDiffRateCard, vendorSnapshots, selectedRateCardId]);

  const activeVendorName = useMemo(() => {
    if (isLiveDiffSelected) return liveDiffLabel || 'Active Compare Catalog';
    return vendors.find((v) => v.id === selectedVendorId)?.name ?? vendors[0]?.name ?? 'Supplier';
  }, [isLiveDiffSelected, liveDiffLabel, vendors, selectedVendorId]);

  const [toleranceAmount, setToleranceAmount] = useState<number>(
    settings.invoiceToleranceAmount ?? 0.05
  );
  const [tolerancePct, setTolerancePct] = useState<number>(
    settings.invoiceTolerancePct ?? 0
  );
  const [statedSubtotal, setStatedSubtotal] = useState<number | null>(null);
  const [invoiceCurrency, setInvoiceCurrency] = useState<string | null>(null);
  const [activeLedgerFilter, setActiveLedgerFilter] = useState<
    'all' | 'verified' | 'disputed' | 'credited' | 'on_hold'
  >('all');
  const [savedLedgerNotice, setSavedLedgerNotice] = useState<string | null>(null);

  useEffect(() => {
    setToleranceAmount(settings.invoiceToleranceAmount ?? 0.05);
    setTolerancePct(settings.invoiceTolerancePct ?? 0);
  }, [settings.invoiceToleranceAmount, settings.invoiceTolerancePct]);

  const scrollToAuditLedger = () => {
    setActiveSubTab('ledger');
    setTimeout(() => {
      ledgerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const [uploadingInvoice, setUploadingInvoice] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pendingInvoiceMapping, setPendingInvoiceMapping] = useState<{
    fileName: string;
    rows: string[][];
    headers: string[];
    skuCol: number;
    descCol: number;
    qtyCol: number;
    priceCol: number;
    packCol: number;
  } | null>(null);

  const [showCreditMemo, setShowCreditMemo] = useState(false);
  const [copiedMemo, setCopiedMemo] = useState(false);
  const [loggedDisputeInfo, setLoggedDisputeInfo] = useState<{ id?: string; msg: string } | null>(
    null
  );
  const [loggingDispute, setLoggingDispute] = useState(false);

  const [alertDraft, setAlertDraft] = useState<WorkspaceSettingsRecord>(settings);
  useEffect(() => {
    setAlertDraft(settings);
  }, [settings]);

  const [copiedInbox, setCopiedInbox] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [showCurl, setShowCurl] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [alertDigestPreview, setAlertDigestPreview] = useState<InboundAlertDigest | null>(null);
  const [webhookStatus, setWebhookStatus] = useState<string | null>(null);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [inboundEvents, setInboundEvents] = useState<InboundAuditEventRecord[]>([]);
  const [loadingInbound, setLoadingInbound] = useState(false);

  const workspaceKey = useMemo(() => {
    const alias = alertDraft.inboundAlias || 'audit-demo@inbound.ratebook.app';
    return alias.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'default';
  }, [alertDraft.inboundAlias]);

  const workspaceToken = useMemo(
    () => getOrCreateWorkspaceToken(workspaceKey, settings.inboundWebhookToken),
    [workspaceKey, settings.inboundWebhookToken]
  );

  const webhookEndpointUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/api/inbound-email';
    return `${window.location.origin}/api/inbound-email`;
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadingInbound(true);
    void fetchInboundEvents(workspaceKey, workspaceToken)
      .then((events) => {
        if (!cancelled) setInboundEvents(events);
      })
      .finally(() => {
        if (!cancelled) setLoadingInbound(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceKey, workspaceToken]);

  const auditResult = useMemo(() => {
    if (!activeRateCard || invoiceLines.length === 0) return null;
    return auditInvoiceAgainstRateCard({
      invoiceNumber,
      invoiceDate,
      vendorName: activeVendorName,
      rateCard: activeRateCard,
      lines: invoiceLines,
      currency: invoiceCurrency || activeRateCard.currency,
      statedSubtotal,
      toleranceAmount,
      tolerancePct,
      fxRatesToUsd,
    });
  }, [
    activeRateCard,
    activeVendorName,
    invoiceNumber,
    invoiceDate,
    invoiceLines,
    invoiceCurrency,
    statedSubtotal,
    toleranceAmount,
    tolerancePct,
    fxRatesToUsd,
  ]);

  const creditMemo = useMemo(
    () => (auditResult ? generateCreditMemoEmail(auditResult) : null),
    [auditResult]
  );

  const handleInvoiceUpload = async (file: File) => {
    setUploadError(null);
    setPendingInvoiceMapping(null);
    setUploadingInvoice(true);
    setLoggedDisputeInfo(null);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf')) {
        const base64 = await fileToBase64(file);
        const headers = await getOptionalAuthHeaders();
        const resp = await fetch('/api/extract-invoice', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ filename: file.name, base64Data: base64 }),
          signal: AbortSignal.timeout(30000),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Could not extract invoice PDF.');
        }
        if (!Array.isArray(data.lines) || data.lines.length === 0) {
          throw new Error('No invoice line items detected in that PDF.');
        }
        onChangeInvoiceNumber(data.invoiceNumber || file.name.replace(/\.[^.]+$/, ''));
        onChangeInvoiceDate(data.invoiceDate || new Date().toISOString().slice(0, 10));
        setStatedSubtotal(
          typeof data.statedSubtotal === 'number' && Number.isFinite(data.statedSubtotal)
            ? data.statedSubtotal
            : null
        );
        setInvoiceCurrency(
          typeof data.currency === 'string' && /^[A-Z]{3}$/i.test(data.currency.trim())
            ? data.currency.trim().toUpperCase()
            : null
        );
        onChangeInvoiceLines(
          data.lines.map((l: Partial<InvoiceLineInput>, idx: number) => ({
            id: `pdf_inv_${idx}`,
            sku: String(l.sku ?? `LINE-${idx + 1}`),
            description: String(l.description ?? 'Billed Item'),
            qtyBilled: Number(l.qtyBilled) || 1,
            billedLinePrice: Number(l.billedLinePrice) || 0,
            packQty: Number(l.packQty) || 1,
            packUnit: String(l.packUnit ?? 'unit'),
            isSurcharge: Boolean(l.isSurcharge),
          }))
        );
        onAiExtractionComplete?.();
      } else {
        setStatedSubtotal(null);
        setInvoiceCurrency(null);
        const XLSX = await import('xlsx');
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<string[]>(firstSheet, { header: 1, raw: false });
        if (rows.length < 2) {
          throw new Error('Spreadsheet must include a header row and at least one invoice line.');
        }
        const headers = (rows[0] ?? []).map((cell, idx) => String(cell ?? '').trim() || `Column ${idx + 1}`);
        const inferred = inferInvoiceColumnMapping(rows[0] ?? []);
        const parsed = parseInvoiceRows(rows, activeRateCard?.currency ?? 'USD');
        if (!inferred.matchedHeaders || parsed.lines.length === 0) {
          setPendingInvoiceMapping({
            fileName: file.name,
            rows,
            headers,
            skuCol: inferred.skuCol ?? 0,
            descCol: inferred.descCol ?? (headers.length > 1 ? 1 : 0),
            qtyCol: inferred.qtyCol ?? (headers.length > 2 ? 2 : 0),
            priceCol: inferred.priceCol ?? (headers.length > 3 ? 3 : 0),
            packCol: inferred.packCol ?? -1,
          });
          return;
        }
        onChangeInvoiceNumber(file.name.replace(/\.[^.]+$/, '').toUpperCase());
        onChangeInvoiceDate(new Date().toISOString().slice(0, 10));
        onChangeInvoiceLines(parsed.lines);
      }
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Failed to parse vendor invoice.');
    } finally {
      setUploadingInvoice(false);
    }
  };

  const handleApplyPendingInvoiceMapping = () => {
    if (!pendingInvoiceMapping) return;
    setUploadError(null);
    const parsed = parseInvoiceRows(
      pendingInvoiceMapping.rows,
      activeRateCard?.currency ?? 'USD',
      {
        skuCol: pendingInvoiceMapping.skuCol,
        descCol: pendingInvoiceMapping.descCol,
        qtyCol: pendingInvoiceMapping.qtyCol,
        priceCol: pendingInvoiceMapping.priceCol,
        packCol: pendingInvoiceMapping.packCol >= 0 ? pendingInvoiceMapping.packCol : null,
      }
    );
    if (parsed.lines.length === 0) {
      setUploadError(
        'No valid invoice price lines were extracted with those columns. Verify your Billed Price column.'
      );
      return;
    }
    onChangeInvoiceNumber(pendingInvoiceMapping.fileName.replace(/\.[^.]+$/, '').toUpperCase());
    onChangeInvoiceDate(new Date().toISOString().slice(0, 10));
    onChangeInvoiceLines(parsed.lines);
    setPendingInvoiceMapping(null);
  };

  const handleUpdateLine = (
    lineId: string,
    patch: Partial<Pick<InvoiceLineInput, 'qtyBilled' | 'billedLinePrice' | 'packQty'>>
  ) => {
    onChangeInvoiceLines(invoiceLines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)));
  };

  const handleRemoveLine = (lineId: string) => {
    if (invoiceLines.length <= 1) return;
    onChangeInvoiceLines(invoiceLines.filter((l) => l.id !== lineId));
  };

  const handleAddSurchargeLine = () => {
    const newLine: InvoiceLineInput = {
      id: `manual_fee_${Date.now()}`,
      sku: 'FEE-SURCHARGE',
      description: 'Unapproved Pallet / Handling Fee',
      qtyBilled: 1,
      billedLinePrice: activeRateCard?.currency === 'EUR' ? 45 : 55,
      packQty: 1,
      packUnit: 'fee',
      isSurcharge: true,
    };
    onChangeInvoiceLines([...invoiceLines, newLine]);
  };

  const handleCopyCreditMemo = async () => {
    if (!creditMemo) return;
    try {
      await navigator.clipboard.writeText(`Subject: ${creditMemo.subject}\n\n${creditMemo.body}`);
      setCopiedMemo(true);
      setTimeout(() => setCopiedMemo(false), 2000);
    } catch {
      // Clipboard blocked by browser policy
    }
  };

  const handleLogCreditDispute = async () => {
    if (!auditResult || !creditMemo) return;
    setLoggingDispute(true);
    try {
      const createdId = await onLogDispute({
        vendorId: isLiveDiffSelected ? 'live_compare_diff' : selectedVendorId,
        vendorName: activeVendorName,
        type: 'invoice_overcharge',
        referenceLabel: `Invoice #${auditResult.invoiceNumber} vs ${auditResult.rateCardLabel}`,
        currency: auditResult.currency,
        claimedAmount: auditResult.totalOvercharge,
        recoveredAmount: 0,
        status: 'sent',
        approvalStatus: 'pending',
        counterOfferNote: `${auditResult.overchargeLineCount} overbilled line(s) + ${auditResult.surchargeLineCount} unapproved surcharge(s).`,
        emailSubject: creditMemo.subject,
        emailBody: creditMemo.body,
      });
      setLoggedDisputeInfo({
        id: typeof createdId === 'string' ? createdId : undefined,
        msg: `Logged ${formatCurrencyValue(auditResult.totalOvercharge, auditResult.currency)} claim for #${auditResult.invoiceNumber} in Disputes.`,
      });
    } finally {
      setLoggingDispute(false);
    }
  };

  const handleDownloadAuditCsv = () => {
    if (!auditResult) return;
    const headers = [
      'SKU',
      'Description',
      'Qty Billed',
      'Billed Pack Qty',
      'Agreed Unit Cost',
      'Billed Price',
      'Agreed Line Total',
      'Billed Extended Total',
      'Variance',
      'Status',
      'Note',
    ];
    const rows = auditResult.lines.map((l) => [
      escapeCsvCell(l.sku),
      escapeCsvCell(l.description),
      escapeCsvCell(l.qtyBilled),
      escapeCsvCell(l.billedPackQty),
      escapeCsvCell(l.agreedUnitCost !== null ? l.agreedUnitCost.toFixed(2) : ''),
      escapeCsvCell(l.billedLinePrice.toFixed(2)),
      escapeCsvCell(l.agreedExtendedTotal !== null ? l.agreedExtendedTotal.toFixed(2) : ''),
      escapeCsvCell(l.billedExtendedTotal.toFixed(2)),
      escapeCsvCell(l.varianceTotal.toFixed(2)),
      escapeCsvCell(l.status),
      escapeCsvCell(l.note),
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Invoice_Audit_${auditResult.invoiceNumber}_${auditResult.invoiceDate}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveToAuditLedger = () => {
    if (!auditResult || !onSaveAuditToLedger) return;
    const record: InvoiceAuditHistoryRecord = {
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      invoiceNumber: auditResult.invoiceNumber,
      invoiceDate: auditResult.invoiceDate,
      vendorId: isLiveDiffSelected ? 'live_compare_diff' : selectedVendorId,
      vendorName: activeVendorName,
      rateCardId: activeRateCard?.id ?? 'snapshot',
      rateCardLabel: activeRateCard?.label ?? 'Approved Baseline',
      currency: auditResult.currency,
      totalBilled: auditResult.totalBilled,
      totalAgreed: auditResult.totalAgreed,
      totalOvercharge: auditResult.totalOvercharge,
      overchargeLineCount: auditResult.overchargeLineCount,
      surchargeLineCount: auditResult.surchargeLineCount,
      status: auditResult.totalOvercharge > 0.05 ? 'disputed' : 'verified',
      note:
        auditResult.totalOvercharge > 0.05
          ? `${auditResult.overchargeLineCount} overcharged line(s), ${auditResult.surchargeLineCount} surcharge(s)`
          : 'Reconciled within tolerance against approved rate card.',
      auditedAtIso: new Date().toISOString(),
      lines: invoiceLines,
    };
    onSaveAuditToLedger(record);
    setSavedLedgerNotice(`Saved #${record.invoiceNumber} to your Audit History Ledger.`);
    setTimeout(() => setSavedLedgerNotice(null), 4000);
  };

  const handleSaveAlertSettings = async () => {
    setSavingSettings(true);
    setWebhookStatus(null);
    try {
      await onSaveSettings(alertDraft);
      setWebhookStatus(
        isAuthenticated
          ? 'Alert rules saved to your cloud workspace.'
          : 'Alert rules saved locally in your browser. Sign in with Google to sync across devices.'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSendLiveInboundTest = async () => {
    setTestingWebhook(true);
    setWebhookStatus(null);
    try {
      const digest = evaluateInboundAlertRules(
        {
          vendorName: activeVendorName,
          documentType: 'invoice',
          currency: auditResult?.currency ?? 'USD',
          overchargeDollars: auditResult?.totalOvercharge ?? 360.5,
          surchargeCount: auditResult?.surchargeLineCount ?? 1,
          annualizedImpact: (auditResult?.totalOvercharge ?? 360.5) * 12,
        },
        {
          minHikePct: alertDraft.alertMinHikePct,
          minOverchargeDollars: alertDraft.alertMinOvercharge,
          alertOnShrinkflation: alertDraft.alertOnShrinkflation,
          alertOnSurcharges: alertDraft.alertOnSurcharges,
        }
      );
      setAlertDigestPreview(digest);

      const testInvoiceNum = `INV-INB-${String(Date.now()).slice(-4)}`;
      const payloadLines =
        invoiceLines.length > 0
          ? invoiceLines.map((l) => ({
              sku: l.sku,
              description: l.description,
              qtyBilled: l.qtyBilled,
              billedLinePrice: l.billedLinePrice,
              packQty: l.packQty,
              packUnit: l.packUnit,
              isSurcharge: Boolean(l.isSurcharge),
            }))
          : [
              {
                sku: 'NSF-0014',
                description: 'Organic Cold-Brew Coffee Concentrate 32oz',
                qtyBilled: 18,
                billedLinePrice: 24.0,
                packQty: 10,
                packUnit: 'bottle',
                isSurcharge: false,
              },
              {
                sku: 'FUEL-FEE',
                description: 'Unapproved Diesel Freight Surcharge',
                qtyBilled: 1,
                billedLinePrice: 68.5,
                packQty: 1,
                packUnit: 'fee',
                isSurcharge: true,
              },
            ];

      const event = await postInboundEmailEvent({
        workspaceKey,
        workspaceToken,
        senderEmail: `billing@${activeVendorName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'supplier'}.com`,
        subject: `Invoice ${testInvoiceNum} — ${activeVendorName}`,
        vendorName: activeVendorName,
        invoiceNumber: testInvoiceNum,
        invoiceDate: new Date().toISOString().slice(0, 10),
        currency: auditResult?.currency ?? activeRateCard?.currency ?? 'USD',
        sourceChannel: 'live_webhook_test',
        lines: payloadLines,
        webhookUrl: alertDraft.slackWebhookUrl.trim() || undefined,
        alertSummaryText: digest.slackBlocksPreview,
      });

      setInboundEvents((prev) => [event, ...prev.filter((e) => e.id !== event.id)].slice(0, 20));
      setWebhookStatus(
        event.webhookDelivered
          ? `Received #${event.invoiceNumber} via POST /api/inbound-email and delivered live alert to your webhook.`
          : `Received #${event.invoiceNumber} via POST /api/inbound-email and logged to your live inbound feed below.`
      );
    } catch (err: unknown) {
      setWebhookStatus(err instanceof Error ? err.message : 'Inbound webhook test failed.');
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleLoadInboundEvent = (ev: InboundAuditEventRecord) => {
    setLoggedDisputeInfo(null);
    onChangeInvoiceNumber(ev.invoiceNumber);
    onChangeInvoiceDate(ev.invoiceDate);
    onChangeInvoiceLines(
      ev.lines.map((l, idx) => ({
        id: `inb_${ev.id}_${idx}`,
        sku: l.sku,
        description: l.description,
        qtyBilled: l.qtyBilled,
        billedLinePrice: l.billedLinePrice,
        packQty: l.packQty,
        packUnit: l.packUnit,
        isSurcharge: Boolean(l.isSurcharge),
      }))
    );
    setWebhookStatus(
      `Loaded inbound invoice #${ev.invoiceNumber} (${ev.lines.length} lines) into the 3-way verifier above.`
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderLineBadge = (status: string) => {
    switch (status) {
      case 'overcharge':
        return (
          <span className="font-mono text-xs font-semibold text-[#BE123C]">▲ Overcharged</span>
        );
      case 'pack_mismatch':
        return (
          <span className="font-mono text-xs font-semibold text-[#BE123C]">▲ Pack Shrink</span>
        );
      case 'unapproved_surcharge':
        return (
          <span className="font-mono text-xs font-semibold text-[#9F1239] bg-[#FFF1F2] px-2 py-0.5 rounded">
            Unapproved Fee
          </span>
        );
      case 'unlisted_sku':
        return <span className="text-xs font-medium text-[#B45309]">Unlisted SKU</span>;
      case 'undercharge':
        return (
          <span className="font-mono text-xs font-semibold text-[#15803D]">▼ Credit/Drop</span>
        );
      default:
        return <span className="text-xs text-[#15803D]">✓ Verified</span>;
    }
  };

  return (
    <section className="py-7 space-y-5 rb-fade-in">
      {/* Page Header */}
      <div className="space-y-4 pb-4 border-b border-[#E2E6EE]">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#0D6E66]">
              Invoice Overcharge Guard
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] mt-1">
              Audit Vendor Invoices
            </h1>
            <p className="text-sm text-[#475569] mt-1.5 max-w-2xl">
              Verify every billed invoice line against your supplier&apos;s approved rate card before
              releasing payment, catch hidden surcharges, and generate credit memo claims.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setActiveSubTab('active');
                  void handleInvoiceUpload(file);
                }
                e.target.value = '';
              }}
            />

            {onOpenGoogleImport && (
              <button
                type="button"
                onClick={() =>
                  onOpenGoogleImport((file) => {
                    setActiveSubTab('active');
                    void handleInvoiceUpload(file);
                  })
                }
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
              >
                <CloudDownload className="w-3.5 h-3.5 text-[#0D6E66]" />
                Import from Google
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setTemplatesMenuOpen((v) => !v)}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
              >
                Templates
                <ChevronDown className="w-3.5 h-3.5 text-[#475569]" />
              </button>
              {templatesMenuOpen && (
                <div
                  className="absolute right-0 mt-1.5 w-56 bg-white border border-[#E2E6EE] rounded-xl shadow-lg py-1.5 z-20 text-xs"
                  onMouseLeave={() => setTemplatesMenuOpen(false)}
                >
                  <a
                    href={DOWNLOADABLE_SAMPLE_FILES.invoiceCsv}
                    download="NorthStar_INV-2026-8841_Invoice.csv"
                    onClick={() => setTemplatesMenuOpen(false)}
                    className="flex items-center gap-2 px-3.5 py-2 text-[#111318] hover:bg-[#F1F4F8]"
                  >
                    <Download className="w-3.5 h-3.5 text-[#475569]" />
                    Download Sample CSV
                  </a>
                  {onLoadBaselineForActiveRateCard && (
                    <button
                      type="button"
                      onClick={() => {
                        setTemplatesMenuOpen(false);
                        setActiveSubTab('active');
                        setLoggedDisputeInfo(null);
                        setStatedSubtotal(null);
                        setInvoiceCurrency(null);
                        onLoadBaselineForActiveRateCard();
                      }}
                      className="w-full text-left flex items-center gap-2 px-3.5 py-2 text-[#111318] hover:bg-[#F1F4F8] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#15803D]" />
                      Reset to Clean Baseline
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setTemplatesMenuOpen(false);
                      setActiveSubTab('active');
                      setLoggedDisputeInfo(null);
                      setStatedSubtotal(null);
                      setInvoiceCurrency(null);
                      onLoadSampleForActiveRateCard();
                    }}
                    className="w-full text-left flex items-center gap-2 px-3.5 py-2 text-[#111318] hover:bg-[#F1F4F8] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#BE123C]" />
                    Load Simulated Overcharge Demo
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={uploadingInvoice}
              onClick={() => fileInputRef.current?.click()}
              className="rb-btn-ink inline-flex items-center gap-2 px-4 py-2 text-xs font-medium disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              {uploadingInvoice ? 'Extracting...' : 'Upload Invoice'}
            </button>
          </div>
        </div>

        {/* Clean 3-Tab Sub-Navigation + Guided Stepper Trigger */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Invoice Guard sections"
            className="flex flex-wrap sm:inline-flex max-w-full items-center gap-1 p-1 bg-[#E2E6EE]/70 rounded-lg text-xs"
          >
            {[
              { id: 'active' as const, label: 'Active Audit' },
              { id: 'ledger' as const, label: `Audit Ledger (${auditHistory.length})` },
              { id: 'webhooks' as const, label: `Webhooks & Alerts (${inboundEvents.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeSubTab === tab.id}
                onClick={() => setActiveSubTab(tab.id)}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeSubTab === tab.id
                    ? 'bg-white text-[#111318] shadow-xs'
                    : 'text-[#475569] hover:text-[#111318]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="invoice-guided-stepper-toggle"
            onClick={() => {
              const nextOpen = !showGuidedStepper;
              if (nextOpen) {
                setActiveSubTab('active');
                setGuidedStep(
                  deriveInvoiceGuardWorkflowStep({
                    hasRateCard: Boolean(activeRateCard),
                    hasInvoiceLines: invoiceLines.length > 0,
                    hasOvercharges: Boolean(auditResult && auditResult.totalOvercharge > 0.05),
                    hasDisputeLogged: Boolean(loggedDisputeInfo),
                  })
                );
              }
              setShowGuidedStepper(nextOpen);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              showGuidedStepper
                ? 'bg-[#0D6E66] text-white border-[#0D6E66]'
                : 'bg-white text-[#111318] border-[#E2E6EE] hover:border-[#0D6E66] hover:text-[#0D6E66]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {showGuidedStepper ? 'Hide Guided Audit' : 'Guided 3-Step Audit'}
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {showGuidedStepper && activeSubTab === 'active' && (
          <motion.div
            key="invoice-guided-stepper"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            data-testid="invoice-guided-stepper"
          >
            <AnimatedStepper
              variant="workbench"
              compact
              currentStep={guidedStep}
              onStepChange={setGuidedStep}
              onFinalStepCompleted={() => setShowGuidedStepper(false)}
              backButtonText="Back"
              nextButtonText="Continue"
              completeButtonText="Done · View Variance Table"
            >
              <Step label="Rate Card & QBO" title="Step 1 · Confirm Approved Rate Card or Sync QBO">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#475569]">
                  <div className="space-y-1">
                    <p>
                      Active rate card:{' '}
                      <span className="font-semibold text-[#111318]">
                        {activeVendorName} ({activeRateCard?.label ?? 'None selected'})
                      </span>
                    </p>
                    <p>
                      Run a 90-day QuickBooks Online bill sweep or continue to upload an invoice CSV / PDF.
                    </p>
                  </div>
                  {onRunQbo90DayAudit && (
                    <button
                      type="button"
                      disabled={qboSyncing}
                      onClick={() => void onRunQbo90DayAudit()}
                      className="rb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${qboSyncing ? 'animate-spin' : ''}`} />
                      {qboSyncing ? 'Auditing...' : 'Sync 90-Day Bills'}
                    </button>
                  )}
                </div>
              </Step>

              <Step label="Load Invoice" title="Step 2 · Upload Invoice PDF/CSV or Load Specimen">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#475569]">
                  <div className="space-y-1">
                    <p>
                      Currently reviewing{' '}
                      <span className="font-mono font-semibold text-[#111318]">
                        #{invoiceNumber || 'Draft'}
                      </span>{' '}
                      ({invoiceLines.length} line items).
                    </p>
                    <p>
                      Upload a supplier PDF/spreadsheet or test overcharge detection with simulated drift.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="rb-btn-ink inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Invoice
                    </button>
                    <button
                      type="button"
                      onClick={onLoadSampleForActiveRateCard}
                      className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      Load Overcharge Sample
                    </button>
                  </div>
                </div>
              </Step>

              <Step label="Recover Credit" title="Step 3 · Verify Overcharges & Issue Credit Claim">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#475569]">
                  <div className="space-y-1">
                    <p>
                      Detected variance:{' '}
                      <span
                        className={`font-mono font-bold ${
                          auditResult && auditResult.totalOvercharge > 0.05
                            ? 'text-[#BE123C]'
                            : 'text-[#15803D]'
                        }`}
                      >
                        {auditResult
                          ? formatCurrencyValue(auditResult.totalOvercharge, auditResult.currency)
                          : '$0.00'}
                      </span>
                    </p>
                    <p>
                      Save this audit to your compliance ledger or log a pushback dispute for VendorCredit recovery.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {auditResult && auditResult.totalOvercharge > 0.05 && (
                      <button
                        type="button"
                        disabled={loggingDispute}
                        onClick={() => void handleLogCreditDispute()}
                        className="rb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        Log Dispute Claim
                      </button>
                    )}
                    {onSaveAuditToLedger && (
                      <button
                        type="button"
                        onClick={handleSaveToAuditLedger}
                        className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        Save to Ledger
                      </button>
                    )}
                  </div>
                </div>
              </Step>
            </AnimatedStepper>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
      {activeSubTab === 'active' && (
        <motion.div
          key="invoice-tab-active"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-5"
        >
      {/* QuickBooks Online 90-Day Bill Sync & Automated Bills Inbox */}
      <div
        data-testid="qbo-audit-panel"
        className="rb-surface rounded-xl overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="font-display font-semibold text-[#111318]">
                QuickBooks Online &amp; Automated Bills Inbox
              </span>
              <span className="text-[#CBD2DE]" aria-hidden="true">
                ·
              </span>
              <span
                className={`font-mono text-[11px] font-medium ${
                  qboConnected ? 'text-[#15803D]' : 'text-[#0D6E66]'
                }`}
              >
                {qboConnected ? 'Live QBO Connected' : '90-Day Audit Ready'}
              </span>
              <span className="text-[#CBD2DE]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-[11px] text-[#475569] truncate">
                {alertDraft.inboundAlias}
              </span>
            </div>
            <p className="text-xs text-[#475569]">
              Pull the last 90 days of supplier bills from QuickBooks Online or scan Gmail
              attachments to catch silent price hikes before payment release.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onRunQbo90DayAudit && (
              <button
                type="button"
                data-testid="qbo-sync-bills-btn"
                disabled={qboSyncing}
                onClick={() => void onRunQbo90DayAudit()}
                className="rb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${qboSyncing ? 'animate-spin' : ''}`} />
                {qboSyncing
                  ? 'Auditing 90-Day Bills...'
                  : qboConnected
                    ? 'Sync 90-Day QBO Bills'
                    : 'Run 90-Day QBO Bill Audit'}
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              >
                <Settings className="w-3.5 h-3.5 text-[#475569]" />
                {qboConnected ? 'Manage QBO' : 'Connect QBO'}
              </button>
            )}
          </div>
        </div>

        {qboSyncNotice && (
          <div
            data-testid="qbo-sync-notice"
            className="px-4 sm:px-5 py-2.5 bg-[#F0FDFA] border-t border-[#CCFBF1] text-xs text-[#0D6E66] flex flex-wrap items-center justify-between gap-2"
          >
            <span>{qboSyncNotice}</span>
            {!qboConnected && onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="font-semibold underline underline-offset-2 whitespace-nowrap cursor-pointer"
              >
                Connect QuickBooks Online →
              </button>
            )}
          </div>
        )}

        {syncedBills.length > 0 && (
          <div className="border-t border-[#E2E6EE] overflow-x-auto bg-white">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E2E6EE] bg-[#F8F9FB] text-[11px] font-medium text-[#475569]">
                  <th className="py-2 pl-4 sm:pl-5 pr-3">Bill # &amp; Source</th>
                  <th className="py-2 px-3">Vendor</th>
                  <th className="py-2 px-3 whitespace-nowrap">Bill Date</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Billed Total</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Overcharge Caught</th>
                  <th className="py-2 pl-3 pr-4 sm:pr-5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F4F8]">
                {syncedBills.map((bill) => (
                  <tr key={bill.id} className="hover:bg-[#F8F9FB]">
                    <td className="py-2.5 pl-4 sm:pl-5 pr-3 whitespace-nowrap">
                      <span className="font-mono font-semibold text-[#111318]">
                        {bill.invoiceNumber}
                      </span>
                      <span className="text-[#CBD2DE] mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[11px] text-[#475569]">
                        {bill.source === 'quickbooks'
                          ? qboConnected
                            ? 'QuickBooks Live'
                            : 'Guided Demo Audit'
                          : bill.source === 'gmail'
                            ? 'Gmail Inbox'
                            : bill.source === 'inbox_webhook'
                              ? 'Webhook Inbox'
                              : 'Manual Upload'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[#111318]">{bill.vendorName}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#475569] whitespace-nowrap">
                      {bill.billDate}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111318] whitespace-nowrap">
                      {formatCurrencyValue(bill.totalBilled, bill.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      {bill.overchargeAmount > 0.01 ? (
                        <span className="text-[#BE123C]">
                          +{formatCurrencyValue(bill.overchargeAmount, bill.currency)}
                        </span>
                      ) : (
                        <span className="text-[#15803D]">✓ Verified</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 sm:pr-5 text-right whitespace-nowrap">
                      {onAuditSyncedBill && (
                        <button
                          type="button"
                          data-testid={`audit-synced-bill-${bill.id}`}
                          onClick={() => onAuditSyncedBill(bill)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#0D6E66] bg-[#F0FDFA] border border-[#99F6E4] hover:bg-[#CCFBF1] rounded-md cursor-pointer"
                        >
                          Audit Lines
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Controls Bar: Pick Vendor + Approved Rate Card Snapshot + Tolerances */}
      <div className="rb-surface rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
        <div className="lg:col-span-3 min-w-0">
          <label
            htmlFor="invoice-vendor-select"
            className="block text-xs font-medium text-[#475569] mb-1"
          >
            Supplier Rate Card Source
          </label>
          <select
            id="invoice-vendor-select"
            value={selectedVendorId}
            onChange={(e) => {
              setLoggedDisputeInfo(null);
              onSelectVendor(e.target.value);
            }}
            className="w-full min-w-0 px-3 py-2 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66]"
          >
            {liveDiffRateCard && (
              <option value={LIVE_DIFF_RATECARD_ID}>
                ★ Live Compare: {liveDiffLabel || 'Uploaded Catalog'} ({liveDiffRateCard.currency})
              </option>
            )}
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.currency})
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-3 min-w-0">
          <label
            htmlFor="invoice-ratecard-select"
            className="block text-xs font-medium text-[#475569] mb-1"
          >
            Approved Rate Card Baseline
          </label>
          <select
            id="invoice-ratecard-select"
            value={activeRateCard?.id ?? ''}
            onChange={(e) => {
              setLoggedDisputeInfo(null);
              onSelectRateCard(e.target.value);
            }}
            className="w-full min-w-0 px-3 py-2 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66]"
          >
            {vendorSnapshots.length === 0 ? (
              <option value="">No saved rate cards for vendor</option>
            ) : (
              vendorSnapshots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} ({s.effectiveDate})
                </option>
              ))
            )}
          </select>
        </div>

        <div className="lg:col-span-2 min-w-0">
          <label
            htmlFor="invoice-number-input"
            className="block text-xs font-medium text-[#475569] mb-1"
          >
            Invoice #
          </label>
          <input
            id="invoice-number-input"
            type="text"
            value={invoiceNumber}
            onChange={(e) => onChangeInvoiceNumber(e.target.value)}
            className="w-full min-w-0 px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66]"
          />
        </div>

        <div className="lg:col-span-2 min-w-0">
          <label
            htmlFor="invoice-date-input"
            className="block text-xs font-medium text-[#475569] mb-1"
          >
            Invoice Date
          </label>
          <input
            id="invoice-date-input"
            type="date"
            value={invoiceDate}
            onChange={(e) => onChangeInvoiceDate(e.target.value)}
            className="w-full min-w-0 px-3 py-2 text-xs font-mono bg-white border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66]"
          />
        </div>

        <div className="sm:col-span-2 lg:col-span-2 min-w-0">
          <label className="block text-xs font-medium text-[#475569] mb-1">
            Tolerances ($ / %)
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            <div className="relative min-w-0">
              <input
                type="number"
                aria-label="Dollar tolerance threshold"
                step="0.01"
                min="0"
                title="Dollar tolerance threshold"
                value={toleranceAmount}
                onChange={(e) => setToleranceAmount(Math.max(0, parseFloat(e.target.value) || 0))}
                onBlur={() =>
                  void onSaveSettings({
                    ...settings,
                    invoiceToleranceAmount: toleranceAmount,
                    invoiceTolerancePct: tolerancePct,
                  }).catch(() => {})
                }
                className="w-full min-w-0 pl-2 pr-5 py-2 text-xs font-mono tabular-nums bg-white border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66]"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#475569]">
                $
              </span>
            </div>
            <div className="relative min-w-0">
              <input
                type="number"
                aria-label="Percentage tolerance threshold"
                step="0.1"
                min="0"
                title="Percentage tolerance threshold"
                value={tolerancePct}
                onChange={(e) => setTolerancePct(Math.max(0, parseFloat(e.target.value) || 0))}
                onBlur={() =>
                  void onSaveSettings({
                    ...settings,
                    invoiceToleranceAmount: toleranceAmount,
                    invoiceTolerancePct: tolerancePct,
                  }).catch(() => {})
                }
                className="w-full min-w-0 pl-2 pr-5 py-2 text-xs font-mono tabular-nums bg-white border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66]"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#475569]">
                %
              </span>
            </div>
          </div>
        </div>
      </div>

      {pendingInvoiceMapping && (
        <div className="rb-surface rounded-xl p-5 border border-[#0D6E66]/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111318]">
                Map Invoice Columns — {pendingInvoiceMapping.fileName}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Assign the SKU and Price columns from your spreadsheet so RateBook can run the
                3-way rate card check.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPendingInvoiceMapping(null)}
              className="text-xs text-[#475569] hover:text-[#111318] cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: 'SKU / Code *', key: 'skuCol' as const, optional: false },
              { label: 'Description', key: 'descCol' as const, optional: false },
              { label: 'Qty Billed', key: 'qtyCol' as const, optional: false },
              { label: 'Billed Price *', key: 'priceCol' as const, optional: false },
              { label: 'Pack Size', key: 'packCol' as const, optional: true },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-[#111318] mb-1">
                  {field.label}
                </label>
                <select
                  value={pendingInvoiceMapping[field.key]}
                  onChange={(e) =>
                    setPendingInvoiceMapping((prev) =>
                      prev ? { ...prev, [field.key]: Number(e.target.value) } : null
                    )
                  }
                  className="w-full px-2.5 py-2 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318]"
                >
                  {field.optional && <option value={-1}>Not mapped</option>}
                  {pendingInvoiceMapping.headers.map((h, idx) => (
                    <option key={idx} value={idx}>
                      Col {idx + 1}: {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleApplyPendingInvoiceMapping}
              className="rb-btn-primary px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              Apply Column Mapping &amp; Audit
            </button>
          </div>
        </div>
      )}

      {uploadError && (
        <div
          role="alert"
          className="px-4 py-3 bg-[#FFF1F2] border border-[#FECDD3] rounded-lg text-xs text-[#9F1239]"
        >
          {uploadError}
        </div>
      )}

      {!auditResult && (
        <div className="rb-surface rounded-xl p-8 sm:p-10 text-center space-y-4">
          <ShieldAlert className="w-6 h-6 text-[#BE123C] mx-auto" strokeWidth={1.75} />
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="font-display text-lg font-semibold text-[#111318]">
              {!activeRateCard
                ? 'Step 1: Add an approved supplier rate card'
                : 'Step 2: Upload a supplier invoice to verify'}
            </h2>
            <p className="text-xs text-[#475569] leading-relaxed">
              {!activeRateCard
                ? 'Save a supplier catalog from Price Compare or create a vendor snapshot first, then upload any PDF, Excel, or CSV invoice to catch overcharges automatically.'
                : 'Drop a PDF, Excel, or CSV invoice — or import an attachment directly from Gmail or Google Drive.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {!activeRateCard && onNavigateCompare && (
              <button
                type="button"
                onClick={onNavigateCompare}
                className="rb-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                Go to Price Compare
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rb-btn-ink inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Invoice File
            </button>
            {onOpenGoogleImport && (
              <button
                type="button"
                onClick={() =>
                  onOpenGoogleImport((file) => {
                    void handleInvoiceUpload(file);
                  })
                }
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer"
              >
                <CloudDownload className="w-3.5 h-3.5 text-[#0D6E66]" />
                Import from Gmail / Drive
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4-KPI Overcharge Summary Strip */}
      {auditResult && (
        <>
          {((auditResult.statedSubtotal !== undefined && auditResult.statedSubtotal !== null) ||
            auditResult.fxRateUsed) && (
            <div
              className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
                auditResult.headerReconDelta && Math.abs(auditResult.headerReconDelta) > 0.01
                  ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#9F1239]'
                  : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
              }`}
            >
              {auditResult.statedSubtotal !== undefined && auditResult.statedSubtotal !== null && (
                <div className="flex items-center gap-2">
                  {Math.abs(auditResult.headerReconDelta ?? 0) <= 0.01 ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                      <span className="font-semibold">Math Reconciled:</span>
                      <span>
                        Invoice stated subtotal ({formatCurrencyValue(auditResult.statedSubtotal, auditResult.currency)}) matches the exact sum of {auditResult.lines.length} parsed lines.
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-4 h-4 text-[#BE123C] shrink-0" />
                      <span className="font-semibold text-[#BE123C]">Arithmetic Discrepancy Caught:</span>
                      <span className="text-[#9F1239]">
                        Invoice stated {formatCurrencyValue(auditResult.statedSubtotal, auditResult.currency)} but lines sum to {formatCurrencyValue(auditResult.totalBilled, auditResult.currency)} (Δ {formatCurrencyValue(Math.abs(auditResult.headerReconDelta ?? 0), auditResult.currency)} difference).
                      </span>
                    </>
                  )}
                </div>
              )}
              {auditResult.fxRateUsed && (
                <div className="text-[11px] font-mono text-[#15803D]">
                  FX Reference: Approved baseline ({auditResult.rateCardCurrency}) converted to invoice ({auditResult.currency}) @ {auditResult.fxRateUsed.toFixed(4)}
                </div>
              )}
            </div>
          )}

          <div className="rb-surface grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E6EE] rounded-xl overflow-hidden">
            <div className="bg-white p-4">
              <div className="text-xs font-medium text-[#475569]">Total Billed on Invoice</div>
              <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
                {formatCurrencyValue(auditResult.totalBilled, auditResult.currency)}
              </div>
              <div className="text-xs text-[#475569] mt-0.5">
                {auditResult.lines.length} invoice lines parsed
              </div>
            </div>

            <div className="bg-white p-4">
              <div className="text-xs font-medium text-[#475569]">Approved Rate Card Value</div>
              <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#111318]">
                {formatCurrencyValue(auditResult.totalAgreed, auditResult.currency)}
              </div>
              <div className="text-xs text-[#475569] mt-0.5 truncate">
                {auditResult.rateCardLabel}
              </div>
            </div>

            <div className="bg-white p-4">
              <div className="text-xs font-medium text-[#475569]">Overcharges &amp; Fees Caught</div>
              <div
                data-testid="invoice-total-overcharge"
                className={`mt-1 font-mono tabular-nums text-2xl font-semibold ${
                  auditResult.totalOvercharge > 0 ? 'text-[#BE123C]' : 'text-[#15803D]'
                }`}
              >
                {auditResult.totalOvercharge > 0 ? '+' : ''}
                {formatCurrencyValue(auditResult.totalOvercharge, auditResult.currency)}
              </div>
              <div className="text-xs text-[#475569] mt-0.5">
                {auditResult.overchargeLineCount} price/pack · {auditResult.surchargeLineCount} fee
              </div>
            </div>

            <div className="bg-white p-4">
              <div className="text-xs font-medium text-[#475569]">Clean Rate Matches</div>
              <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#15803D]">
                {auditResult.cleanMatchCount}
                <span className="text-sm font-normal text-[#475569] ml-1">
                  / {auditResult.lines.length}
                </span>
              </div>
              <div className="text-xs text-[#475569] mt-0.5">
                {auditResult.unlistedLineCount} unlisted SKUs
              </div>
            </div>
          </div>

          {/* Line-by-Line Audit Ledger */}
          <div className="rb-surface rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E6EE] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <InitialsAvatar name={activeVendorName} size="sm" />
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldAlert className="w-4 h-4 text-[#BE123C] shrink-0" />
                  <h2 className="font-display text-sm font-semibold text-[#111318] truncate">
                    3-Way Rate Card Verification — #{auditResult.invoiceNumber}
                  </h2>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadAuditCsv}
                  className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#475569]" />
                  Export Audit CSV
                </button>

                {onSaveAuditToLedger && (
                  <button
                    type="button"
                    onClick={handleSaveToAuditLedger}
                    className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer text-[#0D6E66] border-[#99F6E4] hover:bg-[#F0FDFA]"
                  >
                    <History className="w-3.5 h-3.5" />
                    Save to Audit Ledger
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleAddSurchargeLine}
                  className="rb-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Add Fee Line
                </button>

                <button
                  type="button"
                  onClick={() => setShowCreditMemo((v) => !v)}
                  className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5 text-[#475569]" />
                  {showCreditMemo ? 'Hide Credit Memo' : 'Draft Credit Memo'}
                </button>

                <button
                  type="button"
                  disabled={loggingDispute || auditResult.totalOvercharge <= 0}
                  onClick={() => void handleLogCreditDispute()}
                  className="rb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  {loggingDispute ? 'Logging...' : 'Log Dispute & Track Recovery'}
                </button>
              </div>
            </div>

            {savedLedgerNotice && (
              <div className="px-5 py-2.5 bg-[#F0FDFA] border-b border-[#99F6E4] flex items-center justify-between gap-2 text-xs text-[#0D6E66] font-medium">
                <span>✓ {savedLedgerNotice}</span>
                <button
                  type="button"
                  onClick={scrollToAuditLedger}
                  className="underline cursor-pointer"
                >
                  View in Ledger
                </button>
              </div>
            )}

            {loggedDisputeInfo && (
              <div className="px-5 py-2.5 bg-[#F0FDF4] border-b border-[#BBF7D0] flex flex-wrap items-center justify-between gap-2 text-xs text-[#15803D] font-medium">
                <span>✓ {loggedDisputeInfo.msg}</span>
                <button
                  type="button"
                  onClick={() => onOpenDisputes(loggedDisputeInfo.id)}
                  className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-lg cursor-pointer"
                >
                  Open in Disputes
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            )}

            {showCreditMemo && creditMemo && (
              <div className="p-5 bg-[#F8F9FB] border-b border-[#E2E6EE] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#111318]">
                    Subject: <span className="font-mono font-normal">{creditMemo.subject}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyCreditMemo()}
                      className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                    >
                      {copiedMemo ? (
                        <Check className="w-3.5 h-3.5 text-[#15803D]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedMemo ? 'Copied Email' : 'Copy Credit Memo'}
                    </button>
                    {onSendGmailMessage && (
                      <button
                        type="button"
                        onClick={() => {
                          setGmailError(null);
                          setGmailNotice(null);
                          const vendorEmail =
                            vendors.find((v) => v.id === selectedVendorId)?.contactEmail ?? '';
                          if (!gmailRecipient && vendorEmail) setGmailRecipient(vendorEmail);
                          setConfirmGmailOpen(true);
                        }}
                        className="rb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {googleWorkspaceConnected ? 'Send via Gmail' : 'Connect Gmail & Send'}
                      </button>
                    )}
                  </div>
                </div>

                {gmailNotice && (
                  <div className="px-3 py-2 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg text-xs text-[#15803D] font-medium">
                    ✓ {gmailNotice}
                  </div>
                )}
                {gmailError && (
                  <div className="px-3 py-2 bg-[#FFF1F2] border border-[#FECDD3] rounded-lg text-xs text-[#9F1239]">
                    {gmailError}
                  </div>
                )}

                {confirmGmailOpen && onSendGmailMessage && (
                  <div className="p-4 bg-white border border-[#0D6E66]/35 rounded-xl space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-xs font-semibold text-[#111318]">
                        Confirm Gmail Credit Memo Dispatch
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmGmailOpen(false)}
                        className="text-xs text-[#475569] hover:text-[#111318] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                    <p className="text-xs text-[#475569]">
                      Review recipient and subject carefully. RateBook will send this email from your
                      connected Gmail account only after you confirm.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="email"
                        value={gmailRecipient}
                        onChange={(e) => setGmailRecipient(e.target.value)}
                        placeholder="billing@supplier.com"
                        aria-label="Supplier billing email address"
                        className="flex-1 px-3 py-2 text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66]"
                      />
                      <button
                        type="button"
                        disabled={sendingGmail || !gmailRecipient.includes('@')}
                        onClick={async () => {
                          setSendingGmail(true);
                          setGmailError(null);
                          try {
                            await onSendGmailMessage({
                              to: gmailRecipient.trim(),
                              subject: creditMemo.subject,
                              body: creditMemo.body,
                            });
                            setGmailNotice(`Sent credit memo via Gmail to ${gmailRecipient.trim()}.`);
                            setConfirmGmailOpen(false);
                          } catch (err: unknown) {
                            setGmailError(
                              err instanceof Error ? err.message : 'Failed to send email via Gmail.'
                            );
                          } finally {
                            setSendingGmail(false);
                          }
                        }}
                        className="rb-btn-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {sendingGmail ? 'Sending...' : 'Confirm & Send Email'}
                      </button>
                    </div>
                  </div>
                )}

                <pre className="p-4 bg-white border border-[#E2E6EE] rounded-lg text-xs text-[#111318] font-mono whitespace-pre-wrap leading-relaxed overflow-x-auto">
                  {creditMemo.body}
                </pre>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E6EE] bg-[#F8F9FB] text-xs font-medium text-[#475569]">
                    <th className="py-2.5 pl-5 pr-3">SKU &amp; Line Description</th>
                    <th className="py-2.5 px-3 text-right">Qty × Pack</th>
                    <th className="py-2.5 px-3 text-right">Agreed vs Billed</th>
                    <th className="py-2.5 px-3 text-right">Line Total</th>
                    <th className="py-2.5 px-3 text-right">Variance</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Audit Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F4F8] text-sm">
                  {auditResult.lines.map((line) => {
                    const isBad =
                      line.status === 'overcharge' ||
                      line.status === 'pack_mismatch' ||
                      line.status === 'unapproved_surcharge';
                    return (
                      <tr
                        key={line.id}
                        className={isBad ? 'bg-[#FFF1F2]/50' : 'hover:bg-[#F8F9FB]'}
                      >
                        <td className="py-3 pl-5 pr-3">
                          <div className="font-mono text-xs font-semibold text-[#111318]">
                            {line.sku}
                          </div>
                          <div className="text-xs text-[#111318] mt-0.5">{line.description}</div>
                          <div className="text-[11px] text-[#475569] mt-0.5">{line.note}</div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#475569] whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              aria-label={`Quantity billed for ${line.sku}`}
                              min={0.01}
                              step="any"
                              value={line.qtyBilled}
                              onChange={(e) =>
                                handleUpdateLine(line.id, {
                                  qtyBilled: Math.max(0.01, Number.parseFloat(e.target.value) || 0.01),
                                })
                              }
                              className="w-12 px-1.5 py-0.5 text-right font-mono text-xs bg-white border border-[#CBD2DE] rounded text-[#111318]"
                            />
                            <span>× {line.billedPackQty}</span>
                          </div>
                          {line.agreedPackQty && line.agreedPackQty !== line.billedPackQty && (
                            <div className="text-[11px] text-[#BE123C] mt-0.5">
                              agreed pk {line.agreedPackQty}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <span className="text-[#475569]">
                              {line.agreedLinePrice !== null
                                ? formatCurrencyValue(line.agreedLinePrice, line.currency)
                                : '—'}
                            </span>
                            <span>→</span>
                            <input
                              type="number"
                              aria-label={`Billed line price for ${line.sku}`}
                              min={0}
                              step="0.01"
                              value={line.billedLinePrice}
                              onChange={(e) =>
                                handleUpdateLine(line.id, {
                                  billedLinePrice: Math.max(0, parseFloat(e.target.value) || 0),
                                })
                              }
                              className="w-20 px-1.5 py-0.5 text-right font-mono font-semibold text-xs bg-white border border-[#CBD2DE] rounded text-[#111318]"
                            />
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#111318] whitespace-nowrap">
                          {formatCurrencyValue(line.billedExtendedTotal, line.currency)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap">
                          <span
                            className={
                              line.varianceTotal > 0.05
                                ? 'text-[#BE123C]'
                                : line.varianceTotal < -0.05
                                  ? 'text-[#15803D]'
                                  : 'text-[#475569]'
                            }
                          >
                            {line.varianceTotal > 0 ? '+' : ''}
                            {formatCurrencyValue(line.varianceTotal, line.currency)}
                          </span>
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            {renderLineBadge(line.status)}
                            {invoiceLines.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveLine(line.id)}
                                aria-label={`Remove line ${line.sku}`}
                                className="p-1 text-[#475569] hover:text-[#BE123C] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <ProcessTimeline
            compact
            testId="invoice-process-timeline"
            title={`Deterministic Verification Trail · #${auditResult.invoiceNumber}`}
            subtitle="Step-by-step accounting checks run locally against your approved supplier rate card"
            items={buildInvoiceAuditTimelineItems({
              hasRateCard: Boolean(activeRateCard),
              rateCardLabel: auditResult.rateCardLabel,
              vendorName: activeVendorName,
              invoiceNumber: auditResult.invoiceNumber,
              lineCount: auditResult.lines.length,
              overchargeTotal: auditResult.totalOvercharge,
              formattedOvercharge: formatCurrencyValue(
                auditResult.totalOvercharge,
                auditResult.currency
              ),
              hasDisputeOrMemo: Boolean(loggedDisputeInfo || savedLedgerNotice),
            })}
            footerText="Rule-based line arithmetic · Zero AI hallucination risk"
          />
        </>
      )}
        </motion.div>
      )}

      {/* Audit History Ledger Panel */}
      {activeSubTab === 'ledger' && (
      <motion.div
        key="invoice-tab-ledger"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        id="invoice-audit-ledger"
        ref={ledgerRef}
        className="rb-surface rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#E2E6EE] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#0D6E66]" />
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111318]">
                Audit History Ledger ({auditHistory.length})
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Past audited invoices verified against supplier rate cards.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(['all', 'verified', 'disputed', 'credited', 'on_hold'] as const).map((tab) => {
              const count =
                tab === 'all'
                  ? auditHistory.length
                  : auditHistory.filter((a) => a.status === tab).length;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveLedgerFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    activeLedgerFilter === tab
                      ? 'bg-white text-[#111318] shadow-xs ring-1 ring-[#CBD2DE]'
                      : 'text-[#475569] hover:text-[#111318]'
                  }`}
                >
                  <span className="capitalize">{tab.replace('_', ' ')}</span>{' '}
                  <span className="font-mono text-[11px] text-[#475569]">({count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {auditHistory.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#475569]">
            No audited invoices saved yet. Audit an invoice above and click &quot;Save to Audit Ledger&quot; to build your compliance audit trail.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E2E6EE] bg-[#F8F9FB] text-[#475569] font-medium">
                  <th className="py-2.5 pl-5 pr-3">Invoice &amp; Date</th>
                  <th className="py-2.5 px-3">Supplier &amp; Rate Card</th>
                  <th className="py-2.5 px-3 text-right">Billed Amount</th>
                  <th className="py-2.5 px-3 text-right">Agreed Value</th>
                  <th className="py-2.5 px-3 text-right">Overcharge Variance</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F4F8]">
                {auditHistory
                  .filter((a) => activeLedgerFilter === 'all' || a.status === activeLedgerFilter)
                  .map((record) => (
                    <tr key={record.id} className="hover:bg-[#F8F9FB]">
                      <td className="py-3 pl-5 pr-3 font-mono">
                        <div className="font-semibold text-[#111318]">#{record.invoiceNumber}</div>
                        <div className="text-[11px] text-[#475569]">{record.invoiceDate}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-[#111318]">{record.vendorName}</div>
                        <div className="text-[11px] text-[#475569] truncate max-w-[180px]">
                          {record.rateCardLabel}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-medium text-[#111318]">
                        {formatCurrencyValue(record.totalBilled, record.currency)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[#475569]">
                        {formatCurrencyValue(record.totalAgreed, record.currency)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold">
                        <span
                          className={
                            record.totalOvercharge > 0.05
                              ? 'text-[#BE123C]'
                              : 'text-[#15803D]'
                          }
                        >
                          {record.totalOvercharge > 0 ? '+' : ''}
                          {formatCurrencyValue(record.totalOvercharge, record.currency)}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        {onUpdateAuditStatus ? (
                          <select
                            aria-label={`Audit status for #${record.invoiceNumber}`}
                            value={record.status}
                            onChange={(e) =>
                              onUpdateAuditStatus(
                                record.id,
                                e.target.value as InvoiceAuditHistoryRecord['status']
                              )
                            }
                            className={`px-2 py-0.5 rounded text-[11px] font-medium capitalize cursor-pointer border ${
                              record.status === 'verified'
                                ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                                : record.status === 'disputed'
                                  ? 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
                                  : record.status === 'credited'
                                    ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                                    : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                            }`}
                          >
                            <option value="verified">Verified</option>
                            <option value="disputed">Disputed</option>
                            <option value="credited">Credited</option>
                            <option value="on_hold">On Hold</option>
                          </select>
                        ) : (
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium capitalize ${
                              record.status === 'verified'
                                ? 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                                : record.status === 'disputed'
                                  ? 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]'
                                  : record.status === 'credited'
                                    ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]'
                                    : 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                            }`}
                          >
                            {record.status.replace('_', ' ')}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {onReloadAuditLines && (
                            <button
                              type="button"
                              onClick={() => {
                                onReloadAuditLines(record);
                                setActiveSubTab('active');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="text-[#0D6E66] hover:underline cursor-pointer font-medium"
                            >
                              Reload Lines
                            </button>
                          )}
                          {onDeleteAuditFromLedger && (
                            <button
                              type="button"
                              onClick={() => onDeleteAuditFromLedger(record.id)}
                              aria-label={`Delete record #${record.invoiceNumber}`}
                              className="p-1 text-[#475569] hover:text-[#BE123C] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </motion.div>
      )}

      {/* Webhook Receiver (JSON POST) & Automated Hike/Overcharge Alerts */}
      {activeSubTab === 'webhooks' && (
      <motion.div
        key="invoice-tab-webhooks"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="rb-surface rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#E2E6EE] bg-[#F1F4F8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Inbox className="w-4 h-4 text-[#0D6E66]" />
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111318]">
                Inbound Webhook Receiver &amp; Alert Rules
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                POST parsed invoice JSON from Postmark, SendGrid, Zapier, or Make directly to{' '}
                <span className="font-mono">/api/inbound-email</span> and trigger Slack/Teams alerts.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="rb-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Settings className="w-3.5 h-3.5" />
                Full Integrations Hub
              </button>
            )}
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveAlertSettings()}
              className="rb-btn-ink px-4 py-2 text-xs font-medium disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
            >
              {savingSettings ? 'Saving...' : 'Save Alert Rules'}
            </button>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="inbound-forwarding-alias"
                  className="block text-xs font-medium text-[#111318] mb-1"
                >
                  Workspace Reference Key (Webhook Tag)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="inbound-forwarding-alias"
                    type="text"
                    readOnly
                    value={alertDraft.inboundAlias}
                    className="flex-1 min-w-0 px-3 py-2 font-mono text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg text-[#111318]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(alertDraft.inboundAlias);
                        setCopiedInbox(true);
                        setTimeout(() => setCopiedInbox(false), 2000);
                      } catch {
                        // Clipboard blocked by browser policy
                      }
                    }}
                    className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg cursor-pointer shrink-0"
                  >
                    {copiedInbox ? (
                      <Check className="w-3.5 h-3.5 text-[#15803D]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#475569]" />
                    )}
                    {copiedInbox ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="inbound-webhook-token" className="block text-xs font-medium text-[#111318]">
                    Inbound Webhook Bearer Token
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextToken = rotateWorkspaceToken(workspaceKey);
                      void onSaveSettings({ ...settings, inboundWebhookToken: nextToken });
                      setWebhookStatus(`Rotated inbound webhook token: ${nextToken.slice(0, 10)}...`);
                    }}
                    className="text-[11px] text-[#0D6E66] hover:underline cursor-pointer"
                  >
                    Rotate Token
                  </button>
                </div>
                <input
                  id="inbound-webhook-token"
                  type="text"
                  readOnly
                  value={workspaceToken}
                  className="w-full px-3 py-2 font-mono text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg text-[#111318]"
                />
              </div>

              <div>
                <label
                  htmlFor="inbound-webhook-endpoint"
                  className="block text-xs font-medium text-[#111318] mb-1"
                >
                  Live Webhook Endpoint (POST JSON)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="inbound-webhook-endpoint"
                    type="text"
                    readOnly
                    value={webhookEndpointUrl}
                    className="flex-1 min-w-0 px-3 py-2 font-mono text-xs bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg text-[#111318]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(webhookEndpointUrl);
                        setCopiedWebhookUrl(true);
                        setTimeout(() => setCopiedWebhookUrl(false), 2000);
                      } catch {
                        // Clipboard blocked by browser policy
                      }
                    }}
                    className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg cursor-pointer shrink-0"
                  >
                    {copiedWebhookUrl ? (
                      <Check className="w-3.5 h-3.5 text-[#15803D]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#475569]" />
                    )}
                    {copiedWebhookUrl ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowCurl((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#111318] cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                {showCurl
                  ? 'Hide Postmark / Zapier cURL example'
                  : 'Show Postmark / Zapier cURL example'}
              </button>
              {showCurl && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        buildInboundWebhookCurl(
                          webhookEndpointUrl.replace(/\/api\/inbound-email$/, ''),
                          workspaceKey,
                          workspaceToken
                        )
                      );
                      setCopiedCurl(true);
                      setTimeout(() => setCopiedCurl(false), 2000);
                    } catch {
                      // Clipboard blocked by browser policy
                    }
                  }}
                  className="text-xs font-medium text-[#0D6E66] hover:underline cursor-pointer"
                >
                  {copiedCurl ? '✓ Copied cURL' : 'Copy cURL'}
                </button>
              )}
            </div>

            {showCurl && (
              <pre className="p-3 bg-[#111318] text-[#F8F9FB] rounded-lg text-[11px] font-mono overflow-x-auto leading-relaxed">
                {buildInboundWebhookCurl(
                  webhookEndpointUrl.replace(/\/api\/inbound-email$/, ''),
                  workspaceKey,
                  workspaceToken
                )}
              </pre>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="alert-min-hike"
                  className="block text-xs font-medium text-[#111318] mb-1"
                >
                  Trigger Price-List Alert Above (%)
                </label>
                <input
                  id="alert-min-hike"
                  type="number"
                  min={0}
                  max={100}
                  value={alertDraft.alertMinHikePct}
                  onChange={(e) =>
                    setAlertDraft((prev) => ({
                      ...prev,
                      alertMinHikePct: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full px-3 py-2 font-mono text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
                />
              </div>

              <div>
                <label
                  htmlFor="alert-min-overcharge"
                  className="block text-xs font-medium text-[#111318] mb-1"
                >
                  Trigger Invoice Alert Above ($)
                </label>
                <input
                  id="alert-min-overcharge"
                  type="number"
                  min={0}
                  value={alertDraft.alertMinOvercharge}
                  onChange={(e) =>
                    setAlertDraft((prev) => ({
                      ...prev,
                      alertMinOvercharge: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full px-3 py-2 font-mono text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="slack-webhook-input"
                className="block text-xs font-medium text-[#111318] mb-1"
              >
                Slack / Discord / Teams Webhook URL (optional — receives real POST alerts)
              </label>
              <input
                id="slack-webhook-input"
                type="url"
                value={alertDraft.slackWebhookUrl}
                onChange={(e) =>
                  setAlertDraft((prev) => ({ ...prev, slackWebhookUrl: e.target.value }))
                }
                placeholder="https://hooks.slack.com/services/..."
                className="w-full px-3 py-2 font-mono text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs text-[#111318]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alertDraft.alertOnShrinkflation}
                  onChange={(e) =>
                    setAlertDraft((prev) => ({ ...prev, alertOnShrinkflation: e.target.checked }))
                  }
                  className="accent-[#0D6E66]"
                />
                Always alert on hidden pack shrinkflation
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alertDraft.alertOnSurcharges}
                  onChange={(e) =>
                    setAlertDraft((prev) => ({ ...prev, alertOnSurcharges: e.target.checked }))
                  }
                  className="accent-[#0D6E66]"
                />
                Always alert on unapproved fuel/freight fees
              </label>
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#F1F4F8] border border-[#E2E6EE] rounded-xl p-4 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-display text-xs font-semibold text-[#111318]">
                  <Bell className="w-3.5 h-3.5 text-[#0D6E66]" />
                  Live Inbound Feed ({inboundEvents.length})
                </span>
                <button
                  type="button"
                  data-testid="send-live-inbound-btn"
                  disabled={testingWebhook}
                  onClick={() => void handleSendLiveInboundTest()}
                  className="rb-btn-ink inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  {testingWebhook ? 'Sending...' : 'Send Live Inbound Test'}
                </button>
              </div>

              {alertDigestPreview && (
                <pre
                  data-testid="inbound-alert-digest-preview"
                  className="p-3 bg-white border border-[#E2E6EE] rounded-lg text-[11px] font-mono text-[#111318] whitespace-pre-wrap leading-relaxed"
                >
                  {alertDigestPreview.slackBlocksPreview}
                </pre>
              )}

              {loadingInbound ? (
                <p className="text-xs text-[#475569]">Checking inbound webhook queue...</p>
              ) : inboundEvents.length === 0 ? (
                <p className="text-xs text-[#475569] leading-relaxed">
                  No inbound invoices received yet. Click <strong>Send Live Inbound Test</strong>{' '}
                  or POST JSON to <span className="font-mono">/api/inbound-email</span> to test
                  end-to-end automated ingestion.
                </p>
              ) : (
                <div
                  data-testid="inbound-events-feed"
                  className="space-y-2 max-h-56 overflow-y-auto pr-0.5"
                >
                  {inboundEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 bg-white border border-[#E2E6EE] rounded-lg flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#111318] truncate">
                          #{ev.invoiceNumber} · {ev.vendorName}
                        </div>
                        <div className="text-[11px] font-mono text-[#475569] truncate">
                          {ev.lines.length} lines · {ev.currency} ·{' '}
                          {ev.receivedAt.slice(0, 16).replace('T', ' ')}
                          {ev.webhookDelivered ? ' · Webhook ✓' : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="load-inbound-event-btn"
                        onClick={() => {
                          handleLoadInboundEvent(ev);
                          setActiveSubTab('active');
                        }}
                        className="rb-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md shrink-0 cursor-pointer"
                      >
                        <ArrowDownToLine className="w-3 h-3" />
                        Load into Audit
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {webhookStatus && (
              <div className="text-xs font-medium text-[#15803D] bg-white border border-[#BBF7D0] rounded-lg px-3 py-2">
                {webhookStatus}
              </div>
            )}
          </div>
        </div>
      </motion.div>
      )}
      </AnimatePresence>
    </section>
  );
}
