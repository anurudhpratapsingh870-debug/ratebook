import { getOptionalAuthHeaders } from './firebase';
import { DEFAULT_FX_TO_USD } from './rfqLeveling';

export interface LiveFxState {
  ratesToUsd: Record<string, number>;
  source: 'ecb_live' | 'reference_fallback';
  date: string;
}

export interface InboundEventLine {
  sku: string;
  description: string;
  qtyBilled: number;
  billedLinePrice: number;
  packQty: number;
  packUnit: string;
  isSurcharge?: boolean;
}

export interface InboundAuditEventRecord {
  id: string;
  workspaceKey: string;
  receivedAt: string;
  senderEmail: string;
  subject: string;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  currency: string;
  sourceChannel: string;
  lines: InboundEventLine[];
  webhookDelivered: boolean;
}

export interface AiNegotiationResponse {
  subject: string;
  body: string;
  talkingPoints: string[];
}

export interface ExtractedRfqQuotePayload {
  vendorName: string;
  currency: string;
  paymentTerms: string;
  shippingPct: number;
  dutyPct: number;
  lines: Array<{
    sku: string;
    description: string;
    unitPrice: number;
    packQty: number;
    moqUnits: number;
    leadDays: number;
  }>;
  diagnostics?: {
    model: string;
    durationMs: number;
    rowCount: number;
    missingSkuCount: number;
  };
}

export const INITIAL_FX_STATE: LiveFxState = {
  ratesToUsd: { ...DEFAULT_FX_TO_USD },
  source: 'reference_fallback',
  date: new Date().toISOString().slice(0, 10),
};

/**
 * Pure parser for `/api/fx-rates` response with defensive numeric checks.
 */
export function normalizeFxResponse(payload: unknown): LiveFxState {
  const fallbackDate = new Date().toISOString().slice(0, 10);
  if (!payload || typeof payload !== 'object') {
    return {
      ratesToUsd: { ...DEFAULT_FX_TO_USD },
      source: 'reference_fallback',
      date: fallbackDate,
    };
  }
  const obj = payload as Record<string, unknown>;
  const merged: Record<string, number> = { ...DEFAULT_FX_TO_USD, USD: 1 };
  if (obj.ratesToUsd && typeof obj.ratesToUsd === 'object') {
    for (const [ccy, val] of Object.entries(obj.ratesToUsd as Record<string, unknown>)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        merged[ccy.toUpperCase()] = val;
      }
    }
  }
  return {
    ratesToUsd: merged,
    source: obj.source === 'ecb_live' ? 'ecb_live' : 'reference_fallback',
    date: typeof obj.date === 'string' && obj.date ? obj.date : fallbackDate,
  };
}

export async function fetchLiveFxRates(forceRefresh = false): Promise<LiveFxState> {
  const res = await fetch(`/api/fx-rates${forceRefresh ? '?refresh=1' : ''}`);
  if (!res.ok) {
    throw new Error(`FX feed returned HTTP ${res.status}`);
  }
  const data = await res.json();
  return normalizeFxResponse(data);
}

const WORKSPACE_TOKENS_STORAGE_KEY = 'ratebook_workspace_tokens_v1';
const GUEST_ALIAS_STORAGE_KEY = 'ratebook_guest_alias_v1';

export const LEGACY_SHARED_INBOUND_ALIAS = 'audit+buyer@inbound.ratebook.app';

export function isLegacySharedAlias(alias: string | undefined | null): boolean {
  const normalized = (alias ?? '').trim().toLowerCase();
  return !normalized || normalized === LEGACY_SHARED_INBOUND_ALIAS;
}

export function generateUniqueGuestAlias(): string {
  let suffix = '';
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(4);
    window.crypto.getRandomValues(bytes);
    suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    suffix = Math.random().toString(16).slice(2, 10).padEnd(8, '0');
  }
  return `audit+ws_${suffix}@inbound.ratebook.app`;
}

/**
 * Ensures every guest browser session gets its own isolated inbound alias so
 * fresh sessions never collide with another session's token hash (HTTP 401).
 */
export function getOrCreateGuestInboundAlias(): string {
  if (typeof window === 'undefined') {
    return generateUniqueGuestAlias();
  }
  try {
    const existing = window.localStorage.getItem(GUEST_ALIAS_STORAGE_KEY);
    if (existing && !isLegacySharedAlias(existing) && existing.includes('@inbound.ratebook.app')) {
      return existing;
    }
    const fresh = generateUniqueGuestAlias();
    window.localStorage.setItem(GUEST_ALIAS_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateUniqueGuestAlias();
  }
}

export function setWorkspaceToken(workspaceKey: string, token: string): void {
  const safeKey = workspaceKey.trim() || 'buyer-workspace';
  if (typeof window === 'undefined' || token.length < 12) return;
  try {
    const raw = window.localStorage.getItem(WORKSPACE_TOKENS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[safeKey] = token;
    window.localStorage.setItem(WORKSPACE_TOKENS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function rotateWorkspaceToken(workspaceKey: string): string {
  const safeKey = workspaceKey.trim() || 'buyer-workspace';
  if (typeof window === 'undefined') {
    return `rb_tok_${safeKey.replace(/[^a-zA-Z0-9_-]/g, '')}_rotated_${Date.now()}`;
  }
  try {
    const bytes = new Uint8Array(18);
    window.crypto.getRandomValues(bytes);
    const token =
      'rb_' +
      Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    setWorkspaceToken(safeKey, token);
    return token;
  } catch {
    return `rb_rot_${Date.now().toString(36)}_${safeKey.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  }
}

export function getOrCreateWorkspaceToken(workspaceKey: string, syncedToken?: string): string {
  const safeKey = workspaceKey.trim() || 'buyer-workspace';
  if (syncedToken && syncedToken.trim().length >= 12) {
    setWorkspaceToken(safeKey, syncedToken.trim());
    return syncedToken.trim();
  }
  if (typeof window === 'undefined') {
    return `rb_tok_${safeKey.replace(/[^a-zA-Z0-9_-]/g, '')}_server`;
  }
  try {
    const raw = window.localStorage.getItem(WORKSPACE_TOKENS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (typeof map[safeKey] === 'string' && map[safeKey].length >= 12) {
      return map[safeKey];
    }
    const bytes = new Uint8Array(18);
    window.crypto.getRandomValues(bytes);
    const token =
      'rb_' +
      Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    map[safeKey] = token;
    window.localStorage.setItem(WORKSPACE_TOKENS_STORAGE_KEY, JSON.stringify(map));
    return token;
  } catch {
    return `rb_fallback_${safeKey.replace(/[^a-zA-Z0-9_-]/g, '')}_localtoken`;
  }
}

export async function fetchInboundEvents(
  workspaceKey: string,
  workspaceToken?: string
): Promise<InboundAuditEventRecord[]> {
  if (!workspaceKey || workspaceKey === 'auditbuyer') {
    return [];
  }
  const token = workspaceToken || getOrCreateWorkspaceToken(workspaceKey);
  try {
    const res = await fetch(
      `/api/inbound-events?workspaceKey=${encodeURIComponent(workspaceKey)}`,
      {
        headers: {
          'x-workspace-token': token,
        },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { events?: InboundAuditEventRecord[] };
    return Array.isArray(data.events) ? data.events : [];
  } catch {
    return [];
  }
}

export interface OutboundWebhookDeliveryResult {
  ok: boolean;
  statusCode: number;
  eventType: string;
  deliveredAt: string;
  signaturePreview?: string;
  error?: string;
}

export async function testOutboundWebhook(params: {
  webhookUrl: string;
  secret?: string;
}): Promise<OutboundWebhookDeliveryResult> {
  const res = await fetch('/api/outbound-webhook/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(10000),
  });
  const data = (await res.json()) as Partial<OutboundWebhookDeliveryResult> & { error?: string };
  if (!res.ok) {
    return {
      ok: false,
      statusCode: data.statusCode ?? res.status,
      eventType: 'ratebook.test',
      deliveredAt: new Date().toISOString(),
      error: data.error || `Webhook endpoint returned HTTP ${res.status}`,
    };
  }
  return {
    ok: Boolean(data.ok),
    statusCode: data.statusCode ?? 200,
    eventType: data.eventType ?? 'ratebook.test',
    deliveredAt: data.deliveredAt ?? new Date().toISOString(),
    signaturePreview: data.signaturePreview,
    error: data.error,
  };
}

export async function dispatchOutboundWebhook(params: {
  webhookUrl: string;
  secret?: string;
  eventType: string;
  payload: Record<string, unknown>;
}): Promise<OutboundWebhookDeliveryResult> {
  const res = await fetch('/api/outbound-webhook/dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(10000),
  });
  const data = (await res.json()) as Partial<OutboundWebhookDeliveryResult> & { error?: string };
  return {
    ok: res.ok && Boolean(data.ok),
    statusCode: data.statusCode ?? res.status,
    eventType: params.eventType,
    deliveredAt: data.deliveredAt ?? new Date().toISOString(),
    signaturePreview: data.signaturePreview,
    error: data.error,
  };
}

export async function postInboundEmailEvent(payload: {
  workspaceKey: string;
  workspaceToken?: string;
  senderEmail: string;
  subject: string;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  currency: string;
  sourceChannel: string;
  lines: InboundEventLine[];
  webhookUrl?: string;
  alertSummaryText?: string;
}): Promise<InboundAuditEventRecord> {
  const token = payload.workspaceToken || getOrCreateWorkspaceToken(payload.workspaceKey);
  const res = await fetch('/api/inbound-email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-workspace-token': token,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  const data = (await res.json()) as { event?: InboundAuditEventRecord; error?: string };
  if (!res.ok || !data.event) {
    throw new Error(data.error || 'Could not deliver inbound webhook event.');
  }
  return data.event;
}

export async function requestAiNegotiationDraft(params: {
  supplierLabel: string;
  currency: string;
  tone: 'collaborative' | 'firm_audit' | 'executive_escalation';
  items: Array<{
    sku: string;
    name: string;
    status: string;
    oldUnitCost: number;
    newUnitCost: number;
    deltaPct: number;
    oldPackQty: number;
    newPackQty: number;
  }>;
}): Promise<AiNegotiationResponse> {
  const headers = await getOptionalAuthHeaders();
  const res = await fetch('/api/draft-negotiation', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(20000),
  });
  const data = (await res.json()) as Partial<AiNegotiationResponse> & { error?: string };
  if (!res.ok || !data.subject || !data.body) {
    throw new Error(data.error || 'AI negotiation strategist failed to generate a draft.');
  }
  return {
    subject: data.subject,
    body: data.body,
    talkingPoints: Array.isArray(data.talkingPoints) ? data.talkingPoints : [],
  };
}

export async function extractRfqPdfWithAi(file: File): Promise<ExtractedRfqQuotePayload> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64Data = btoa(binary);

  const headers = await getOptionalAuthHeaders();
  const res = await fetch('/api/extract-rfq-pdf', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ filename: file.name, base64Data }),
    signal: AbortSignal.timeout(30000),
  });
  const data = (await res.json()) as Partial<ExtractedRfqQuotePayload> & { error?: string };
  if (!res.ok || !Array.isArray(data.lines) || data.lines.length === 0) {
    throw new Error(data.error || 'Could not extract quote lines from this PDF.');
  }
  return {
    vendorName: data.vendorName || file.name.replace(/\.[^.]+$/, ''),
    currency: (data.currency || 'USD').toUpperCase(),
    paymentTerms: data.paymentTerms || 'Net 30',
    shippingPct: typeof data.shippingPct === 'number' ? data.shippingPct : 0,
    dutyPct: typeof data.dutyPct === 'number' ? data.dutyPct : 0,
    lines: data.lines,
    diagnostics: data.diagnostics,
  };
}

export function buildInboundWebhookCurl(
  origin: string,
  workspaceKey: string,
  workspaceToken?: string
): string {
  const safeOrigin = origin.replace(/\/$/, '');
  const token = workspaceToken || '<WORKSPACE_TOKEN>';
  return `curl -X POST "${safeOrigin}/api/inbound-email" \\
  -H "Content-Type: application/json" \\
  -H "x-workspace-token: ${token}" \\
  -d '{"workspaceKey":"${workspaceKey}","vendorName":"NorthStar Specialty Wholesale","invoiceNumber":"INV-2026-9012","currency":"USD","lines":[{"sku":"NSF-0014","description":"Organic Cold-Brew Coffee 32oz","qtyBilled":18,"billedLinePrice":24.00,"packQty":10,"packUnit":"bottle"},{"sku":"SURCHARGE","description":"Unapproved Fuel Fee","qtyBilled":1,"billedLinePrice":68.50,"packQty":1,"packUnit":"fee","isSurcharge":true}]}'`;
}
