import 'dotenv/config';
import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildProviderAuthUrl,
  consumeOAuthState,
  createOAuthState,
  deleteProviderConnection,
  exchangeAuthorizationCode,
  getAppUrl,
  getOAuthCallbackUrl,
  getOrCreateSessionId,
  getProviderConnection,
  getProviderCredentials,
  getSessionId,
  isAllowedRequestOrigin,
  isOAuthProviderId,
  listPublicProviderStatuses,
  normalizeShopifyDomain,
  OAUTH_COOKIE_OPTIONS,
  OAUTH_NONCE_COOKIE,
  renderOAuthCallbackHtml,
  setProviderConnection,
  testProviderConnection,
} from './server/oauthHelpers.ts';
import { dispatchSignedWebhook } from './server/outboundWebhook.ts';
import {
  createLiveStripeCheckoutSession,
  createLiveStripePortalSession,
  getBillingConfigStatus,
  getVerifiedBillingEvent,
  isBillingCadence,
  isPaidTierId,
  recordVerifiedBillingEvent,
  verifyStripeWebhookSignature,
} from './server/billing.ts';
import { checkAndConsumeAiQuota, getRuntimeHmacKey, verifyFirebaseBearerRequest } from './server/authQuota.ts';
import {
  contributeToBenchmarkPool,
  hashContributorId,
  isValidBenchmarkRegion,
  isValidBenchmarkVertical,
  purgeFromBenchmarkPool,
  queryAggregatedPeerBenchmarks,
  type ServerBenchmarkContributionInput,
  type ServerBenchmarkSkuQueryInput,
} from './server/benchmarkPool.ts';
import {
  fetchQuickBooksBills90Days,
  postQuickBooksVendorCredit,
  pushShopifyVariantCosts,
} from './server/quickbooksApi.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface WaitlistRecord {
  id: string;
  email: string;
  role: string;
  topFeature: string;
  monthlySuppliers: string;
  createdAt: string;
}

interface InboundWebhookLine {
  sku: string;
  description: string;
  qtyBilled: number;
  billedLinePrice: number;
  packQty: number;
  packUnit: string;
  isSurcharge?: boolean;
}

interface InboundAuditEvent {
  id: string;
  workspaceKey: string;
  tokenHash: string;
  receivedAt: string;
  senderEmail: string;
  subject: string;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  currency: string;
  sourceChannel: string;
  lines: InboundWebhookLine[];
  webhookDelivered: boolean;
}

type PublicInboundAuditEvent = Omit<InboundAuditEvent, 'tokenHash'>;

interface FxCacheEntry {
  ratesToUsd: Record<string, number>;
  source: 'ecb_live' | 'reference_fallback';
  date: string;
  fetchedAt: number;
}

const REFERENCE_FX_TO_USD: Record<string, number> = {
  USD: 1,
  EUR: 1.09,
  GBP: 1.27,
  CAD: 0.73,
  AUD: 0.66,
  CHF: 1.13,
  JPY: 0.0066,
  INR: 0.012,
};

let fxCache: FxCacheEntry | null = null;
const FX_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const memoryWaitlist: WaitlistRecord[] = [];
const WAITLIST_FILE = path.join(__dirname, '.ratebook-waitlist.json');

interface WorkspaceInboundBucket {
  tokenHash: string;
  events: InboundAuditEvent[];
}

interface InboundStoreFile {
  version: 2;
  workspaces: Record<string, WorkspaceInboundBucket>;
}

const memoryInboundWorkspaces = new Map<string, WorkspaceInboundBucket>();
const INBOUND_FILE = path.join(__dirname, '.ratebook-inbound.json');

let inboundStoreLock: Promise<void> = Promise.resolve();
let waitlistStoreLock: Promise<void> = Promise.resolve();

function withInboundLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = inboundStoreLock.then(fn, fn);
  inboundStoreLock = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function withWaitlistLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = waitlistStoreLock.then(fn, fn);
  waitlistStoreLock = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

// Sliding-window in-memory rate limiter for /api/* routes
const rateBuckets = new Map<string, number[]>();

function createRateLimiter(options: { windowMs: number; maxRequests: number; bucketPrefix: string }) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'local';
    const key = `${options.bucketPrefix}:${ip}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (rateBuckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= options.maxRequests) {
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait a few seconds before retrying.',
      });
      return;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    if (rateBuckets.size > 2000) {
      for (const [k, stamps] of rateBuckets.entries()) {
        if (stamps.every((t) => t <= cutoff)) rateBuckets.delete(k);
      }
    }
    next();
  };
}

class RequestTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RequestTimeoutError';
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new RequestTimeoutError(timeoutMessage)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function hashWorkspaceToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function extractWorkspaceToken(req: express.Request): string {
  const headerToken = req.header('x-workspace-token');
  if (typeof headerToken === 'string' && headerToken.trim().length >= 12) {
    return headerToken.trim().slice(0, 128);
  }
  const bodyToken = (req.body as Record<string, unknown> | undefined)?.workspaceToken;
  if (typeof bodyToken === 'string' && bodyToken.trim().length >= 12) {
    return bodyToken.trim().slice(0, 128);
  }
  return '';
}

function toPublicInboundEvent(event: InboundAuditEvent): PublicInboundAuditEvent {
  const { tokenHash: _omit, ...rest } = event;
  return rest;
}

function validateAllowedWebhookUrl(rawUrl: string): URL | null {
  if (!rawUrl) return null;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = parsedUrl.hostname.toLowerCase();
  const isAllowed =
    parsedUrl.protocol === 'https:' &&
    (host === 'hooks.slack.com' ||
      host === 'discord.com' ||
      host === 'discordapp.com' ||
      host.endsWith('.webhook.office.com'));
  return isAllowed ? parsedUrl : null;
}

function validatePdfPayload(
  rawBase64: unknown
): { ok: true; cleanedBase64: string } | { ok: false; status: number; error: string } {
  if (typeof rawBase64 !== 'string' || rawBase64.trim().length < 20) {
    return { ok: false, status: 400, error: 'Missing or invalid PDF file payload.' };
  }
  const cleanedBase64 = rawBase64.replace(/^data:application\/pdf;base64,/i, '').trim();
  if (cleanedBase64.length > 18_000_000) {
    return {
      ok: false,
      status: 413,
      error: 'PDF exceeds the 12 MB extraction limit. Split large catalogs or upload Excel/CSV.',
    };
  }
  const headerBytes = Buffer.from(cleanedBase64.slice(0, 16), 'base64').toString('latin1');
  if (!headerBytes.startsWith('%PDF-')) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid PDF header. Upload an uncorrupted PDF document or CSV/Excel file.',
    };
  }
  return { ok: true, cleanedBase64 };
}

function mapAiRouteError(err: unknown, fallbackMessage: string): { status: number; error: string } {
  if (err instanceof RequestTimeoutError) {
    return { status: 504, error: err.message };
  }
  const message = err instanceof Error ? err.message : '';
  if (message === 'AI_UNCONFIGURED' || message.includes('GEMINI_API_KEY')) {
    return {
      status: 503,
      error: 'Document AI extraction is temporarily unavailable. Upload CSV or Excel spreadsheets directly for instant local comparison.',
    };
  }
  if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
    return { status: 429, error: 'AI extractor rate limit reached. Please retry in a few seconds.' };
  }
  if (
    message.includes('INVALID_ARGUMENT') ||
    message.includes('Unable to process input') ||
    message.includes('no pages')
  ) {
    return {
      status: 400,
      error: 'The uploaded PDF could not be decoded as a valid document. Try saving a fresh PDF or uploading CSV/Excel.',
    };
  }
  console.error('[RateBook AI Error]', message || err);
  return { status: 500, error: fallbackMessage };
}

async function readInboundStore(): Promise<InboundStoreFile> {
  try {
    const raw = await fs.readFile(INBOUND_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      'version' in parsed &&
      (parsed as { version?: number }).version === 2 &&
      typeof (parsed as { workspaces?: unknown }).workspaces === 'object'
    ) {
      return parsed as InboundStoreFile;
    }
    if (Array.isArray(parsed)) {
      // Migrate legacy v1 flat array safely into isolated workspace buckets
      const workspaces: Record<string, WorkspaceInboundBucket> = {};
      for (const item of parsed as InboundAuditEvent[]) {
        if (!item?.workspaceKey || !item?.tokenHash) continue;
        if (!workspaces[item.workspaceKey]) {
          workspaces[item.workspaceKey] = { tokenHash: item.tokenHash, events: [] };
        }
        if (
          timingSafeHexEqual(workspaces[item.workspaceKey].tokenHash, item.tokenHash) &&
          workspaces[item.workspaceKey].events.length < 60
        ) {
          workspaces[item.workspaceKey].events.push(item);
        }
      }
      return { version: 2, workspaces };
    }
  } catch {
    // File not created yet; fall back to in-memory cache
  }
  const workspaces: Record<string, WorkspaceInboundBucket> = {};
  for (const [key, bucket] of memoryInboundWorkspaces.entries()) {
    workspaces[key] = bucket;
  }
  return { version: 2, workspaces };
}

async function recordInboundEventForWorkspace(
  workspaceKey: string,
  tokenHash: string,
  event: InboundAuditEvent
): Promise<{ ok: true } | { ok: false; error: string }> {
  return withInboundLock(async () => {
    const store = await readInboundStore();
    const existingBucket =
      store.workspaces[workspaceKey] ?? memoryInboundWorkspaces.get(workspaceKey);

    if (existingBucket && !timingSafeHexEqual(existingBucket.tokenHash, tokenHash)) {
      return {
        ok: false,
        error: 'Workspace token does not match the registered token for this workspaceKey.',
      };
    }

    const updatedBucket: WorkspaceInboundBucket = {
      tokenHash: existingBucket?.tokenHash || tokenHash,
      events: [event, ...(existingBucket?.events ?? []).filter((e) => e.id !== event.id)].slice(
        0,
        60
      ),
    };

    memoryInboundWorkspaces.set(workspaceKey, updatedBucket);
    store.workspaces[workspaceKey] = updatedBucket;

    // Keep workspace map bounded to 500 active workspaces
    const keys = Object.keys(store.workspaces);
    if (keys.length > 500) {
      delete store.workspaces[keys[0]];
    }

    try {
      await fs.writeFile(INBOUND_FILE, JSON.stringify(store, null, 2), 'utf8');
    } catch {
      // Read-only container filesystem fallback uses memoryInboundWorkspaces
    }
    return { ok: true };
  });
}

async function readInboundEventsForWorkspace(
  workspaceKey: string,
  tokenHash: string
): Promise<{ authorized: boolean; events: InboundAuditEvent[] }> {
  const store = await readInboundStore();
  const bucket = store.workspaces[workspaceKey] ?? memoryInboundWorkspaces.get(workspaceKey);
  if (!bucket) {
    return { authorized: true, events: [] };
  }
  if (!timingSafeHexEqual(bucket.tokenHash, tokenHash)) {
    return { authorized: false, events: [] };
  }
  return { authorized: true, events: bucket.events };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    console.warn('[RateBook] GEMINI_API_KEY is not configured in the server environment.');
    throw new Error('AI_UNCONFIGURED');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());

  // Stripe Webhook MUST receive the exact raw Buffer body BEFORE express.json() parses it
  app.post(
    '/api/billing/webhook',
    express.raw({ type: 'application/json', limit: '2mb' }),
    (req, res) => {
      const signatureHeader = String(req.header('stripe-signature') || '');
      const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}));

      const check = verifyStripeWebhookSignature({
        rawBody,
        signatureHeader,
        webhookSecret,
      });

      if (!check.valid) {
        res.status(400).json({ ok: false, error: check.reason || 'Invalid webhook signature.' });
        return;
      }

      try {
        const event = JSON.parse(rawBody.toString('utf8')) as {
          id?: string;
          type?: string;
          data?: {
            object?: {
              client_reference_id?: string;
              customer?: string;
              status?: string;
              metadata?: { tier?: string; cadence?: string; workspaceId?: string };
            };
          };
        };

        const obj = event.data?.object;
        const workspaceId = String(
          obj?.client_reference_id || obj?.metadata?.workspaceId || ''
        ).slice(0, 128);
        if (workspaceId && event.type) {
          recordVerifiedBillingEvent({
            id: String(event.id || `evt_${Date.now()}`),
            type: event.type,
            workspaceId,
            tier: isPaidTierId(obj?.metadata?.tier) ? obj?.metadata?.tier : undefined,
            cadence: isBillingCadence(obj?.metadata?.cadence) ? obj?.metadata?.cadence : undefined,
            stripeCustomerId: typeof obj?.customer === 'string' ? obj.customer : undefined,
            status: String(obj?.status || 'active'),
            receivedAt: new Date().toISOString(),
          });
        }
        res.json({ received: true, type: event.type || 'unknown' });
      } catch {
        res.status(400).json({ ok: false, error: 'Malformed Stripe webhook JSON payload.' });
      }
    }
  );

  app.use(express.json({ limit: '20mb' }));
  app.use('/api', createRateLimiter({ windowMs: 60_000, maxRequests: 120, bucketPrefix: 'api' }));

  const aiRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20, bucketPrefix: 'ai' });

  const requireAiQuota: express.RequestHandler = async (req, res, next) => {
    try {
      const decision = await checkAndConsumeAiQuota({ req, res });
      if (!decision.allowed) {
        res.status(decision.status).json({ error: decision.error, code: decision.code });
        return;
      }
      next();
    } catch {
      next();
    }
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ratebook' });
  });

  // Live European Central Bank (ECB) FX Rates via Frankfurter API (cached 6h)
  app.get('/api/fx-rates', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const now = Date.now();
    if (!forceRefresh && fxCache && now - fxCache.fetchedAt < FX_CACHE_TTL_MS) {
      res.json({
        ratesToUsd: fxCache.ratesToUsd,
        source: fxCache.source,
        date: fxCache.date,
        cached: true,
      });
      return;
    }

    try {
      const upstream = await fetch(
        'https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,CAD,AUD,CHF,JPY,INR',
        {
          headers: { Accept: 'application/json', 'User-Agent': 'RateBook/1.0' },
          signal: AbortSignal.timeout(5000),
        }
      );

      if (!upstream.ok) {
        throw new Error(`ECB FX feed returned HTTP ${upstream.status}`);
      }

      const payload = (await upstream.json()) as {
        date?: string;
        rates?: Record<string, number>;
      };

      const ratesToUsd: Record<string, number> = { ...REFERENCE_FX_TO_USD, USD: 1 };
      if (payload.rates && typeof payload.rates === 'object') {
        for (const [ccy, unitsPerUsd] of Object.entries(payload.rates)) {
          if (typeof unitsPerUsd === 'number' && Number.isFinite(unitsPerUsd) && unitsPerUsd > 0) {
            // Convert (1 USD = X CCY) into (1 CCY = Y USD)
            ratesToUsd[ccy.toUpperCase()] = Math.round((1 / unitsPerUsd) * 100000) / 100000;
          }
        }
      }

      const dateStr =
        typeof payload.date === 'string' && payload.date
          ? payload.date
          : new Date().toISOString().slice(0, 10);

      fxCache = {
        ratesToUsd,
        source: 'ecb_live',
        date: dateStr,
        fetchedAt: now,
      };

      res.json({
        ratesToUsd,
        source: 'ecb_live',
        date: dateStr,
        cached: false,
      });
    } catch {
      const fallbackDate = new Date().toISOString().slice(0, 10);
      res.json({
        ratesToUsd: { ...REFERENCE_FX_TO_USD },
        source: 'reference_fallback',
        date: fallbackDate,
        cached: false,
      });
    }
  });

  app.post('/api/extract-pdf', aiRateLimiter, requireAiQuota, async (req, res) => {
    const startedAt = Date.now();
    try {
      const { filename, base64Data } = req.body ?? {};
      const pdfCheck = validatePdfPayload(base64Data);
      if (!pdfCheck.ok) {
        res.status(pdfCheck.status).json({ error: pdfCheck.error });
        return;
      }

      const ai = getGeminiClient();

      const pdfPart = {
        inlineData: {
          mimeType: 'application/pdf',
          data: pdfCheck.cleanedBase64,
        },
      };

      const promptPart = {
        text: `Extract every product line item from this supplier price list PDF (${typeof filename === 'string' ? filename : 'price-list.pdf'}).
Rules:
- Ignore company headers, addresses, terms & conditions, page numbers, and subtotals.
- Extract every product row accurately even across multiple pages or multi-column tables.
- Preserve the exact SKU/item code as printed. If no SKU exists, return an empty string for sku.
- Extract the numeric line price as a string (e.g. "24.50" or "1,240.00") and detect the 3-letter currency code (USD, EUR, GBP, CAD, AUD, etc.).
- Extract pack size / case quantity if present either in its own column or inside the description (e.g. "12", "24", "6"). If sold as a single unit with no pack count, return "1".
- Extract unit label if present (e.g. "case", "pack", "each", "kg", "lb", "500ml").`,
      };

      const response = await withTimeout(
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts: [pdfPart, promptPart] },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'You are a precision procurement data extractor. Return strictly valid JSON matching the schema with zero hallucinated items.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                supplierName: {
                  type: Type.STRING,
                  description: 'Supplier or vendor company name if printed on the document, else empty string.',
                },
                detectedCurrency: {
                  type: Type.STRING,
                  description: 'Primary 3-letter ISO currency code detected (e.g. USD, EUR, GBP).',
                },
                items: {
                  type: Type.ARRAY,
                  description: 'Every product price line extracted from the catalog.',
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sku: { type: Type.STRING, description: 'Exact SKU or item code.' },
                      name: { type: Type.STRING, description: 'Product title or description.' },
                      price: { type: Type.STRING, description: 'Raw printed line price.' },
                      currency: { type: Type.STRING, description: '3-letter currency code for this line.' },
                      packQty: { type: Type.STRING, description: 'Numeric pack or case count, default 1.' },
                      unit: { type: Type.STRING, description: 'Unit of measure or packaging label.' },
                    },
                    required: ['sku', 'name', 'price', 'currency', 'packQty', 'unit'],
                  },
                },
              },
              required: ['supplierName', 'detectedCurrency', 'items'],
            },
          },
        }),
        25_000,
        'AI PDF extraction timed out after 25s. Try splitting large PDFs or uploading Excel/CSV.'
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'AI extraction returned an empty response for this PDF.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        supplierName?: string;
        detectedCurrency?: string;
        items?: Array<{
          sku?: string;
          name?: string;
          price?: string;
          currency?: string;
          packQty?: string;
          unit?: string;
        }>;
      };

      const items = Array.isArray(parsed.items) ? parsed.items : [];
      if (items.length === 0) {
        res.status(422).json({
          error: 'No product pricing rows were detected in this PDF. Confirm the file contains a readable price table.',
        });
        return;
      }

      const missingSkuCount = items.filter((it) => !String(it?.sku ?? '').trim()).length;
      const warnings: string[] = [];
      if (missingSkuCount > 0) {
        warnings.push(`${missingSkuCount} row(s) had no printed SKU and will match by product name.`);
      }

      res.json({
        supplierName: parsed.supplierName || '',
        detectedCurrency: parsed.detectedCurrency || '',
        items,
        diagnostics: {
          model: 'gemini-4-hydrogen',
          durationMs: Date.now() - startedAt,
          rowCount: items.length,
          missingSkuCount,
          warnings,
        },
      });
    } catch (err: unknown) {
      const mapped = mapAiRouteError(
        err,
        'PDF extraction could not complete. Verify the PDF is readable or upload Excel/CSV.'
      );
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/extract-invoice', aiRateLimiter, requireAiQuota, async (req, res) => {
    const startedAt = Date.now();
    try {
      const { filename, base64Data } = req.body ?? {};
      const pdfCheck = validatePdfPayload(base64Data);
      if (!pdfCheck.ok) {
        res.status(pdfCheck.status).json({ error: pdfCheck.error });
        return;
      }

      const ai = getGeminiClient();
      const response = await withTimeout(
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: 'application/pdf',
                  data: pdfCheck.cleanedBase64,
                },
              },
              {
                text: `Extract invoice metadata and every billed line item (including any fuel, freight, pallet, or handling surcharges) from this supplier invoice PDF (${typeof filename === 'string' ? filename : 'invoice.pdf'}).
Rules:
- Extract invoiceNumber, invoiceDate (YYYY-MM-DD), vendorName, 3-letter ISO currency, and statedSubtotal / statedTotal if printed on the invoice summary (0 if omitted).
- For each line item extract sku (or "SURCHARGE" for fees), description, qtyBilled (numeric), billedLinePrice (price per single case/line unit, NOT extended total), packQty (numeric pack/case count if stated, default 1), packUnit, and isSurcharge (true for freight/fuel/pallet/admin fees).`,
              },
            ],
          },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'You are a precision accounts-payable invoice auditor. Return strictly valid JSON matching the schema with zero invented line items.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                invoiceNumber: { type: Type.STRING },
                invoiceDate: { type: Type.STRING },
                vendorName: { type: Type.STRING },
                currency: { type: Type.STRING },
                statedSubtotal: { type: Type.NUMBER },
                statedTotal: { type: Type.NUMBER },
                lines: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sku: { type: Type.STRING },
                      description: { type: Type.STRING },
                      qtyBilled: { type: Type.NUMBER },
                      billedLinePrice: { type: Type.NUMBER },
                      packQty: { type: Type.NUMBER },
                      packUnit: { type: Type.STRING },
                      isSurcharge: { type: Type.BOOLEAN },
                    },
                    required: [
                      'sku',
                      'description',
                      'qtyBilled',
                      'billedLinePrice',
                      'packQty',
                      'packUnit',
                      'isSurcharge',
                    ],
                  },
                },
              },
              required: ['invoiceNumber', 'invoiceDate', 'vendorName', 'currency', 'lines'],
            },
          },
        }),
        25_000,
        'AI invoice PDF extraction timed out after 25s. Upload a CSV invoice or retry.'
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'AI invoice extraction returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        invoiceNumber?: string;
        invoiceDate?: string;
        vendorName?: string;
        currency?: string;
        statedSubtotal?: number;
        statedTotal?: number;
        lines?: Array<{
          sku?: string;
          qtyBilled?: number;
          billedLinePrice?: number;
        }>;
      };
      const lines = Array.isArray(parsed.lines) ? parsed.lines : [];
      const calculatedSubtotal =
        Math.round(
          lines.reduce(
            (acc, l) => acc + Math.max(0, Number(l?.qtyBilled ?? 0)) * Math.max(0, Number(l?.billedLinePrice ?? 0)),
            0
          ) * 100
        ) / 100;
      const rawStated =
        typeof parsed.statedSubtotal === 'number' && parsed.statedSubtotal > 0
          ? parsed.statedSubtotal
          : typeof parsed.statedTotal === 'number' && parsed.statedTotal > 0
            ? parsed.statedTotal
            : null;
      const delta = rawStated !== null ? Math.round((calculatedSubtotal - rawStated) * 100) / 100 : null;
      const subtotalMatches = delta === null ? true : Math.abs(delta) <= 0.1;
      const missingSkuCount = lines.filter((l) => !String(l?.sku ?? '').trim()).length;
      const warnings: string[] = [];
      if (delta !== null && !subtotalMatches) {
        warnings.push(
          `Extracted lines sum to ${calculatedSubtotal.toFixed(2)} vs PDF stated ${rawStated?.toFixed(2)} (delta ${delta >= 0 ? '+' : ''}${delta.toFixed(2)}). Review line prices before sending a credit memo.`
        );
      }

      res.json({
        ...parsed,
        statedSubtotal: rawStated,
        verification: {
          model: 'gemini-4-hydrogen',
          durationMs: Date.now() - startedAt,
          rowCount: lines.length,
          missingSkuCount,
          calculatedSubtotal,
          statedSubtotal: rawStated,
          delta,
          subtotalMatches,
          warnings,
        },
      });
    } catch (err: unknown) {
      const mapped = mapAiRouteError(
        err,
        'Invoice PDF extraction failed. Verify the PDF or upload a CSV/Excel invoice.'
      );
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  // Live Gemini AI RFQ Quote PDF Extractor
  app.post('/api/extract-rfq-pdf', aiRateLimiter, requireAiQuota, async (req, res) => {
    const startedAt = Date.now();
    try {
      const { filename, base64Data } = req.body ?? {};
      const pdfCheck = validatePdfPayload(base64Data);
      if (!pdfCheck.ok) {
        res.status(pdfCheck.status).json({ error: pdfCheck.error });
        return;
      }

      const ai = getGeminiClient();
      const response = await withTimeout(
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: 'application/pdf',
                  data: pdfCheck.cleanedBase64,
                },
              },
              {
                text: `Extract this competing supplier RFQ quote PDF (${typeof filename === 'string' ? filename : 'rfq-quote.pdf'}) for multi-vendor bid leveling.
Rules:
- Extract vendorName, 3-letter ISO currency (USD, EUR, GBP, etc.), paymentTerms (e.g. "Net 30"), estimated shippingPct (numeric percentage, 0 if freight included), dutyPct (numeric percentage, 0 if domestic/DDP).
- For every quoted item extract sku, description, unitPrice (price per single base unit — divide case price by packQty if quoted per case), packQty (default 1), moqUnits (minimum order quantity in units, default 1), and leadDays (delivery lead time in days, default 14).`,
              },
            ],
          },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'You are a precision strategic sourcing analyst. Extract supplier RFQ quote lines strictly from the PDF with zero fabricated items.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                vendorName: { type: Type.STRING },
                currency: { type: Type.STRING },
                paymentTerms: { type: Type.STRING },
                shippingPct: { type: Type.NUMBER },
                dutyPct: { type: Type.NUMBER },
                lines: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sku: { type: Type.STRING },
                      description: { type: Type.STRING },
                      unitPrice: { type: Type.NUMBER },
                      packQty: { type: Type.NUMBER },
                      moqUnits: { type: Type.NUMBER },
                      leadDays: { type: Type.NUMBER },
                    },
                    required: ['sku', 'description', 'unitPrice', 'packQty', 'moqUnits', 'leadDays'],
                  },
                },
              },
              required: ['vendorName', 'currency', 'paymentTerms', 'shippingPct', 'dutyPct', 'lines'],
            },
          },
        }),
        25_000,
        'AI RFQ PDF extraction timed out after 25s. Upload a CSV quote or retry.'
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'AI RFQ extraction returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        lines?: Array<{ sku?: string }>;
      };
      const lines = Array.isArray(parsed.lines) ? parsed.lines : [];
      const missingSkuCount = lines.filter((l) => !String(l?.sku ?? '').trim()).length;

      res.json({
        ...parsed,
        diagnostics: {
          model: 'gemini-4-hydrogen',
          durationMs: Date.now() - startedAt,
          rowCount: lines.length,
          missingSkuCount,
        },
      });
    } catch (err: unknown) {
      const mapped = mapAiRouteError(
        err,
        'RFQ PDF extraction failed. Verify the PDF or upload a CSV quote.'
      );
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  // Live Gemini AI Supplier Negotiation & Pushback Strategist
  app.post('/api/draft-negotiation', aiRateLimiter, requireAiQuota, async (req, res) => {
    try {
      const { supplierLabel, currency, tone, items } = req.body ?? {};
      const safeSupplier =
        typeof supplierLabel === 'string' && supplierLabel.trim()
          ? supplierLabel.trim().slice(0, 120)
          : 'Supplier Account Team';
      const safeCurrency =
        typeof currency === 'string' && /^[A-Z]{3}$/i.test(currency.trim())
          ? currency.trim().toUpperCase()
          : 'USD';
      const safeTone =
        tone === 'collaborative' || tone === 'executive_escalation' ? tone : 'firm_audit';

      const safeItems = Array.isArray(items) ? items.slice(0, 25) : [];
      if (safeItems.length === 0) {
        res.status(400).json({ error: 'At least one flagged SKU item is required to draft a negotiation.' });
        return;
      }

      const itemSummary = safeItems
        .map((it: Record<string, unknown>) => {
          const sku = String(it.sku ?? '').slice(0, 40);
          const name = String(it.name ?? '').slice(0, 80);
          const status = String(it.status ?? 'hike').slice(0, 30);
          const oldUnit = Number(it.oldUnitCost ?? 0);
          const newUnit = Number(it.newUnitCost ?? 0);
          const deltaPct = Number(it.deltaPct ?? 0);
          const oldPack = Number(it.oldPackQty ?? 1);
          const newPack = Number(it.newPackQty ?? 1);
          return `- ${sku} | ${name} | ${status} | unit ${oldUnit.toFixed(2)} -> ${newUnit.toFixed(2)} ${safeCurrency} (${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%) | pack ${oldPack} -> ${newPack}`;
        })
        .join('\n');

      const toneGuidance =
        safeTone === 'collaborative'
          ? 'Warm, partnership-oriented, seeking a 90-day phased rollout or volume rebate.'
          : safeTone === 'executive_escalation'
            ? 'Direct executive notice referencing competitive RFQ re-bidding and pausing non-essential POs until pricing is reconciled.'
            : 'Firm, audit-grade procurement tone citing exact unit-cost and pack-size variances and requesting written confirmation or rollback before next PO.';

      const ai = getGeminiClient();
      const response = await withTimeout(
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Draft a supplier price-increase pushback email for ${safeSupplier} (${safeCurrency}).
Tone: ${toneGuidance}
Flagged line items from our automated price-list audit:
${itemSummary}

Return a crisp, realistic email subject, a concise ready-to-send email body referencing the exact SKUs and pack-size/unit math, and 3 short negotiation talking points (under 14 words each) for the buyer's follow-up call.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'You are a seasoned VP of Procurement writing crisp, factual supplier negotiation emails. Never invent SKUs or numbers not provided in the prompt.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                subject: { type: Type.STRING },
                body: { type: Type.STRING },
                talkingPoints: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['subject', 'body', 'talkingPoints'],
            },
          },
        }),
        18_000,
        'AI negotiation strategist timed out after 18s. Using deterministic audit draft instead.'
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'AI negotiation draft returned empty output.' });
        return;
      }

      res.json(JSON.parse(rawText));
    } catch (err: unknown) {
      const mapped = mapAiRouteError(err, 'AI negotiation drafting failed temporarily.');
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  // Real Inbound Email / Webhook Receiver (Postmark, SendGrid, Mailgun, Zapier, Make)
  app.post('/api/inbound-email', async (req, res) => {
    try {
      const body = req.body ?? {};
      const workspaceKeyRaw =
        typeof body.workspaceKey === 'string' &&
        /^[a-zA-Z0-9._-]{3,64}$/.test(body.workspaceKey.trim()) &&
        !body.workspaceKey.includes('..')
          ? body.workspaceKey.trim()
          : '';

      if (!workspaceKeyRaw) {
        res.status(400).json({ error: 'Valid workspaceKey (3–64 alphanumeric, dot, hyphen, or underscore chars) is required.' });
        return;
      }

      const workspaceToken = extractWorkspaceToken(req);
      if (!workspaceToken) {
        res.status(401).json({
          error: 'Workspace authentication required. Include x-workspace-token header (min 12 chars).',
        });
        return;
      }

      const senderEmail =
        typeof body.senderEmail === 'string' && body.senderEmail.trim()
          ? body.senderEmail.trim().slice(0, 160)
          : typeof body.From === 'string'
            ? body.From.trim().slice(0, 160)
            : 'billing@northstarwholesale.example';

      const subject =
        typeof body.subject === 'string' && body.subject.trim()
          ? body.subject.trim().slice(0, 200)
          : typeof body.Subject === 'string'
            ? body.Subject.trim().slice(0, 200)
            : 'Forwarded Supplier Invoice';

      const vendorName =
        typeof body.vendorName === 'string' && body.vendorName.trim()
          ? body.vendorName.trim().slice(0, 120)
          : 'NorthStar Specialty Wholesale';

      const invoiceNumber =
        typeof body.invoiceNumber === 'string' && body.invoiceNumber.trim()
          ? body.invoiceNumber.trim().slice(0, 60)
          : `INB-${Date.now().toString(36).toUpperCase().slice(-6)}`;

      const invoiceDate =
        typeof body.invoiceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.invoiceDate.trim())
          ? body.invoiceDate.trim()
          : new Date().toISOString().slice(0, 10);

      const currency =
        typeof body.currency === 'string' && /^[A-Z]{3}$/i.test(body.currency.trim())
          ? body.currency.trim().toUpperCase()
          : 'USD';

      const sourceChannel =
        typeof body.sourceChannel === 'string' && body.sourceChannel.trim()
          ? body.sourceChannel.trim().slice(0, 40)
          : 'inbound_webhook';

      const rawLines = Array.isArray(body.lines) ? body.lines.slice(0, 50) : [];
      const lines: InboundWebhookLine[] = rawLines
        .map((line: Record<string, unknown>) => ({
          sku: String(line.sku ?? '').trim().slice(0, 60),
          description: String(line.description ?? '').trim().slice(0, 160),
          qtyBilled: Math.max(0, Number(line.qtyBilled ?? 1) || 1),
          billedLinePrice: Math.max(0, Number(line.billedLinePrice ?? 0) || 0),
          packQty: Math.max(1, Number(line.packQty ?? 1) || 1),
          packUnit: String(line.packUnit ?? 'unit').trim().slice(0, 24) || 'unit',
          isSurcharge: Boolean(line.isSurcharge),
        }))
        .filter((l: InboundWebhookLine) => l.sku || l.description);

      let webhookDelivered = false;
      const alertWebhookUrl =
        typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
      const alertSummaryText =
        typeof body.alertSummaryText === 'string' ? body.alertSummaryText.trim().slice(0, 1800) : '';

      if (alertWebhookUrl && alertSummaryText) {
        const safeUrl = validateAllowedWebhookUrl(alertWebhookUrl);
        if (safeUrl) {
          try {
            const resp = await fetch(safeUrl.toString(), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text: alertSummaryText, content: alertSummaryText }),
              signal: AbortSignal.timeout(5000),
            });
            webhookDelivered = resp.ok;
          } catch {
            webhookDelivered = false;
          }
        }
      }

      const tokenHash = hashWorkspaceToken(workspaceToken);
      const event: InboundAuditEvent = {
        id: `inb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        workspaceKey: workspaceKeyRaw,
        tokenHash,
        receivedAt: new Date().toISOString(),
        senderEmail,
        subject,
        vendorName,
        invoiceNumber,
        invoiceDate,
        currency,
        sourceChannel,
        lines,
        webhookDelivered,
      };

      const persisted = await recordInboundEventForWorkspace(workspaceKeyRaw, tokenHash, event);
      if (!persisted.ok) {
        res.status(401).json({ error: persisted.error });
        return;
      }
      res.status(201).json({ ok: true, event: toPublicInboundEvent(event) });
    } catch (err: unknown) {
      console.error('[RateBook Inbound Error]', err);
      res.status(500).json({ error: 'Failed to process inbound webhook payload.' });
    }
  });

  app.get('/api/inbound-events', async (req, res) => {
    const workspaceKey =
      typeof req.query.workspaceKey === 'string' &&
      /^[a-zA-Z0-9._-]{3,64}$/.test(req.query.workspaceKey.trim()) &&
      !req.query.workspaceKey.includes('..')
        ? req.query.workspaceKey.trim()
        : '';

    const workspaceToken = extractWorkspaceToken(req);
    if (!workspaceKey || !workspaceToken) {
      res.status(401).json({
        error: 'Both workspaceKey and x-workspace-token header are required to read workspace events.',
      });
      return;
    }

    const expectedHash = hashWorkspaceToken(workspaceToken);
    const result = await readInboundEventsForWorkspace(workspaceKey, expectedHash);
    if (!result.authorized) {
      res.status(401).json({
        error: 'Workspace token does not match the registered token for this workspaceKey.',
      });
      return;
    }

    res.json({
      events: result.events.slice(0, 15).map(toPublicInboundEvent),
    });
  });

  app.post('/api/inbound-alert-test', async (req, res) => {
    const workspaceToken = extractWorkspaceToken(req);
    if (!workspaceToken) {
      res.status(401).json({
        error: 'Workspace authentication required. Include x-workspace-token header (min 12 chars).',
      });
      return;
    }

    const { webhookUrl, text, workspaceKey } = req.body ?? {};
    if (typeof workspaceKey === 'string' && workspaceKey.trim()) {
      const check = await readInboundEventsForWorkspace(
        workspaceKey.trim(),
        hashWorkspaceToken(workspaceToken)
      );
      if (!check.authorized) {
        res.status(401).json({
          error: 'Workspace token does not match the registered token for this workspaceKey.',
        });
        return;
      }
    }

    const messageText = typeof text === 'string' ? text.trim().slice(0, 2000) : '';
    if (!messageText) {
      res.status(400).json({ error: 'Alert message body is required.' });
      return;
    }

    const rawUrl = typeof webhookUrl === 'string' ? webhookUrl.trim() : '';
    if (!rawUrl) {
      res.json({ ok: true, delivered: false, mode: 'preview_only' });
      return;
    }

    const parsedUrl = validateAllowedWebhookUrl(rawUrl);
    if (!parsedUrl) {
      res.status(400).json({
        error:
          'Only HTTPS Slack (hooks.slack.com), Discord, or Microsoft Teams webhook URLs are permitted.',
      });
      return;
    }

    try {
      const resp = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: messageText, content: messageText }),
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) {
        res.status(502).json({ error: `Webhook returned HTTP ${resp.status}.` });
        return;
      }
      res.json({ ok: true, delivered: true, mode: 'webhook_sent' });
    } catch {
      res.status(502).json({ error: 'Failed to deliver webhook alert.' });
    }
  });

  // Signed Outbound Automation Webhooks (Zapier, Make, n8n, Custom ERP) with SSRF guard
  app.post('/api/outbound-webhook/test', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin webhook test blocked.' });
      return;
    }
    const { webhookUrl, secret } = req.body ?? {};
    const result = await dispatchSignedWebhook({
      webhookUrl: typeof webhookUrl === 'string' ? webhookUrl : '',
      secret: typeof secret === 'string' ? secret : '',
      eventType: 'ratebook.test',
      workspaceKey: 'settings_test',
      payload: {
        message: 'RateBook outbound webhook connectivity test',
        sampleMetric: {
          vendorName: 'NorthStar Specialty Wholesale',
          hikeCount: 4,
          shrinkflationCount: 2,
          flaggedAnnualExposureUsd: 4820,
        },
      },
    });

    const status = result.ok ? 200 : result.statusCode === null ? 400 : 502;
    res.status(status).json({
      ok: result.ok,
      statusCode: result.statusCode ?? status,
      eventType: result.event,
      deliveredAt: result.deliveredAt,
      signaturePreview: result.signatureApplied ? 'X-RateBook-Signature: sha256=***' : undefined,
      error: result.error,
    });
  });

  app.post('/api/outbound-webhook/dispatch', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin webhook dispatch blocked.' });
      return;
    }
    const { webhookUrl, secret, eventType, payload } = req.body ?? {};
    const safeEvent =
      typeof eventType === 'string' && /^[a-z0-9._-]{2,64}$/i.test(eventType.trim())
        ? eventType.trim()
        : 'ratebook.event';
    const safePayload =
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)
        : {};

    const result = await dispatchSignedWebhook({
      webhookUrl: typeof webhookUrl === 'string' ? webhookUrl : '',
      secret: typeof secret === 'string' ? secret : '',
      eventType: safeEvent,
      payload: safePayload,
    });

    const status = result.ok ? 200 : result.statusCode === null ? 400 : 502;
    res.status(status).json({
      ok: result.ok,
      statusCode: result.statusCode ?? status,
      eventType: result.event,
      deliveredAt: result.deliveredAt,
      signaturePreview: result.signatureApplied ? 'X-RateBook-Signature: sha256=***' : undefined,
      error: result.error,
    });
  });

  // Third-Party OAuth 2.0 Connectors (Shopify, QuickBooks Online, Xero, Slack)
  app.get('/api/oauth/status', (req, res) => {
    const sessionId = getSessionId(req);
    const activeUrl = getOAuthCallbackUrl(req);
    const appOrigin = getAppUrl(req);
    const devCallback = appOrigin.includes('ais-pre-')
      ? `${appOrigin.replace('ais-pre-', 'ais-dev-')}/auth/callback`
      : activeUrl;
    const sharedCallback = appOrigin.includes('ais-dev-')
      ? `${appOrigin.replace('ais-dev-', 'ais-pre-')}/auth/callback`
      : activeUrl;

    const providers = listPublicProviderStatuses(sessionId).map((p) => ({
      provider: p.provider,
      label: p.label,
      category: p.category,
      configured: p.configured,
      connected: p.connected,
      accountLabel: p.accountLabel ?? undefined,
      connectedAt: p.connectedAt ?? undefined,
      requiresShopDomain: p.requiresShopDomain,
    }));

    res.json({
      callbackUrls: {
        active: activeUrl,
        development: devCallback,
        shared: sharedCallback,
      },
      providers,
    });
  });

  app.get('/api/oauth/:provider/url', (req, res) => {
    const providerParam = String(req.params.provider || '').toLowerCase();
    if (!isOAuthProviderId(providerParam)) {
      res.status(400).json({ error: `Unsupported OAuth provider "${providerParam}".` });
      return;
    }

    const creds = getProviderCredentials(providerParam);
    if (!creds.configured) {
      res.status(400).json({
        error: `${providerParam} OAuth connection is awaiting administrator setup on this environment.`,
      });
      return;
    }

    let shopDomain: string | undefined;
    if (providerParam === 'shopify') {
      const normalized = normalizeShopifyDomain(String(req.query.shop || ''));
      if (!normalized) {
        res.status(400).json({
          error: 'Enter a valid Shopify store domain (e.g. your-store.myshopify.com).',
        });
        return;
      }
      shopDomain = normalized;
    }

    getOrCreateSessionId(req, res);
    const browserNonce = crypto.randomBytes(24).toString('hex');
    res.cookie(OAUTH_NONCE_COOKIE, browserNonce, {
      ...OAUTH_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });

    const state = createOAuthState(providerParam, browserNonce, shopDomain);
    const redirectUri = getOAuthCallbackUrl(req);
    const url = buildProviderAuthUrl({
      provider: providerParam,
      clientId: creds.clientId,
      redirectUri,
      state,
      shopDomain,
    });

    res.json({ url });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const realmId = typeof req.query.realmId === 'string' ? req.query.realmId : undefined;

    const browserNonce =
      typeof req.cookies?.[OAUTH_NONCE_COOKIE] === 'string' ? req.cookies[OAUTH_NONCE_COOKIE] : '';
    res.clearCookie(OAUTH_NONCE_COOKIE, OAUTH_COOKIE_OPTIONS);

    if (oauthError) {
      res
        .status(200)
        .type('html')
        .send(
          renderOAuthCallbackHtml({
            ok: false,
            error: `Authorization declined: ${oauthError}`,
          })
        );
      return;
    }

    const stateRecord = consumeOAuthState(state, browserNonce);
    if (!stateRecord || !code) {
      res
        .status(200)
        .type('html')
        .send(
          renderOAuthCallbackHtml({
            ok: false,
            error: 'Invalid or expired OAuth state. Please click Connect again.',
          })
        );
      return;
    }

    try {
      const redirectUri = getOAuthCallbackUrl(req);
      const connection = await exchangeAuthorizationCode({
        provider: stateRecord.provider,
        code,
        redirectUri,
        shopDomain: stateRecord.shopDomain,
        realmId,
      });

      const sessionId = getOrCreateSessionId(req, res);
      setProviderConnection(sessionId, connection);

      res
        .status(200)
        .type('html')
        .send(renderOAuthCallbackHtml({ ok: true, provider: stateRecord.provider }));
    } catch (err: unknown) {
      res
        .status(200)
        .type('html')
        .send(
          renderOAuthCallbackHtml({
            ok: false,
            provider: stateRecord.provider,
            error:
              err instanceof Error
                ? err.message
                : 'OAuth token exchange failed. Please retry.',
          })
        );
    }
  });

  app.post('/api/oauth/:provider/disconnect', (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin disconnect request blocked.' });
      return;
    }
    const providerParam = String(req.params.provider || '').toLowerCase();
    if (!isOAuthProviderId(providerParam)) {
      res.status(400).json({ error: `Unsupported OAuth provider "${providerParam}".` });
      return;
    }
    const sessionId = getSessionId(req);
    deleteProviderConnection(sessionId, providerParam);
    res.json({ ok: true, provider: providerParam });
  });

  app.post('/api/oauth/:provider/sync-test', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin sync check blocked.' });
      return;
    }
    const providerParam = String(req.params.provider || '').toLowerCase();
    if (!isOAuthProviderId(providerParam)) {
      res.status(400).json({ error: `Unsupported OAuth provider "${providerParam}".` });
      return;
    }
    const sessionId = getSessionId(req);
    const conn = getProviderConnection(sessionId, providerParam);
    if (!conn) {
      res.status(401).json({
        ok: false,
        error: `${providerParam} is not connected in this session.`,
      });
      return;
    }

    try {
      const check = await testProviderConnection(conn);
      res.status(check.ok ? 200 : 502).json({
        ok: check.ok,
        provider: providerParam,
        summary: check.summary,
        checkedAt: new Date().toISOString(),
        error: check.ok ? undefined : check.summary,
      });
    } catch {
      res.status(502).json({
        ok: false,
        provider: providerParam,
        error: `Could not verify ${providerParam} connection right now.`,
      });
    }
  });

  // Live QuickBooks Online 90-Day Bill Sync & VendorCredit Write-Back
  app.post('/api/qbo/sync-bills', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin QuickBooks sync blocked.' });
      return;
    }
    const sessionId = getSessionId(req);
    const conn = getProviderConnection(sessionId, 'quickbooks');
    if (!sessionId || !conn) {
      res.status(200).json({
        ok: false,
        mode: 'not_connected',
        error: 'QuickBooks Online is not connected in this session.',
      });
      return;
    }

    const daysBack = Number(req.body?.daysBack ?? req.body?.days ?? 90);
    try {
      const result = await fetchQuickBooksBills90Days({
        sessionId,
        connection: conn,
        daysBack: Number.isFinite(daysBack) ? daysBack : 90,
      });
      res.json({
        ok: true,
        mode: 'qbo_live',
        environment: result.environment,
        vendorCount: result.vendorCount,
        bills: result.bills,
        syncedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      res.status(500).json({
        ok: false,
        mode: 'error',
        error: err instanceof Error ? err.message : 'QuickBooks Online bill sync failed.',
      });
    }
  });

  app.post('/api/qbo/vendor-credit', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin VendorCredit write blocked.' });
      return;
    }
    const sessionId = getSessionId(req);
    const conn = getProviderConnection(sessionId, 'quickbooks');
    if (!sessionId || !conn) {
      res.status(200).json({
        ok: false,
        mode: 'not_connected',
        error: 'Connect QuickBooks Online first to post live Vendor Credits.',
      });
      return;
    }

    const payload =
      req.body?.payload ??
      (req.body && typeof req.body === 'object' && 'VendorRef' in req.body ? req.body : null);
    if (!payload || typeof payload !== 'object' || !payload.VendorRef?.value || !Array.isArray(payload.Line)) {
      res.status(400).json({
        ok: false,
        mode: 'error',
        error: 'Invalid QuickBooks VendorCredit payload.',
      });
      return;
    }

    try {
      const result = await postQuickBooksVendorCredit({
        sessionId,
        connection: conn,
        payload,
      });
      res.json({
        ok: true,
        mode: 'qbo_live',
        vendorCreditId: result.vendorCreditId,
        docNumber: result.docNumber,
        environment: result.environment,
      });
    } catch (err: unknown) {
      res.status(500).json({
        ok: false,
        mode: 'error',
        error: err instanceof Error ? err.message : 'Failed to post VendorCredit to QuickBooks Online.',
      });
    }
  });

  // Live Shopify Admin Variant Cost Write-Back (Labs Margin & Shopify Bridge)
  app.post('/api/shopify/push-costs', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin Shopify cost push blocked.' });
      return;
    }
    const sessionId = getSessionId(req);
    const conn = getProviderConnection(sessionId, 'shopify');
    if (!sessionId || !conn) {
      res.status(200).json({
        ok: false,
        mode: 'not_connected',
        error: 'Connect Shopify Admin first to push verified unit costs live.',
      });
      return;
    }

    const items = Array.isArray(req.body?.items)
      ? req.body.items
      : Array.isArray(req.body?.updates)
        ? req.body.updates
        : [];
    const safeItems = items
      .filter(
        (it: unknown): it is { sku: string; newUnitCost: number } =>
          Boolean(it) &&
          typeof it === 'object' &&
          typeof (it as { sku?: unknown }).sku === 'string' &&
          Number.isFinite(Number((it as { newUnitCost?: unknown }).newUnitCost)) &&
          Number((it as { newUnitCost?: unknown }).newUnitCost) > 0
      )
      .slice(0, 50);

    if (safeItems.length === 0) {
      res.status(400).json({ ok: false, mode: 'error', error: 'No valid SKU cost items provided.' });
      return;
    }

    try {
      const result = await pushShopifyVariantCosts({
        connection: conn,
        items: safeItems,
      });
      res.json({
        ok: true,
        mode: 'shopify_live',
        updatedCount: result.updatedCount,
        unmatchedSkus: result.unmatchedSkus,
        shopDomain: result.shopDomain,
      });
    } catch (err: unknown) {
      res.status(500).json({
        ok: false,
        mode: 'error',
        error: err instanceof Error ? err.message : 'Shopify cost sync failed.',
      });
    }
  });

  // Live Stripe Billing Status, Checkout Session & Customer Portal
  const buildBillingWebhookUrls = (req: express.Request) => {
    const appOrigin = getAppUrl(req);
    const active = `${appOrigin}/api/billing/webhook`;
    const development = appOrigin.includes('ais-pre-')
      ? `${appOrigin.replace('ais-pre-', 'ais-dev-')}/api/billing/webhook`
      : active;
    const shared = appOrigin.includes('ais-dev-')
      ? `${appOrigin.replace('ais-dev-', 'ais-pre-')}/api/billing/webhook`
      : active;
    return { active, development, shared };
  };

  app.get('/api/billing/status', (req, res) => {
    const status = getBillingConfigStatus();
    res.json({
      stripeConfigured: status.stripeConfigured,
      morConfigured: status.morConfigured,
      webhookSecretConfigured: status.webhookSecretConfigured,
      configuredPrices: status.configuredPrices,
      webhookUrls: buildBillingWebhookUrls(req),
    });
  });

  app.get('/api/billing/entitlement', (req, res) => {
    const workspaceId =
      typeof req.query.workspaceId === 'string' ? req.query.workspaceId.trim().slice(0, 128) : '';
    const event = workspaceId ? getVerifiedBillingEvent(workspaceId) : null;
    res.json({ ok: true, entitlement: event });
  });

  app.post('/api/billing/checkout', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, mode: 'error', error: 'Cross-origin checkout request blocked.' });
      return;
    }

    const { tier, cadence, workspaceId, customerEmail } = req.body ?? {};
    if (!isPaidTierId(tier)) {
      res.status(400).json({ ok: false, mode: 'error', error: 'Select Pro, Growth, or Team plan.' });
      return;
    }
    const safeCadence = isBillingCadence(cadence) ? cadence : 'monthly';
    const safeWorkspaceId =
      typeof workspaceId === 'string' && workspaceId.trim()
        ? workspaceId.trim().slice(0, 128)
        : 'ratebook_workspace';
    const safeEmail = typeof customerEmail === 'string' ? customerEmail.trim().slice(0, 254) : undefined;

    const result = await createLiveStripeCheckoutSession({
      tier,
      cadence: safeCadence,
      workspaceId: safeWorkspaceId,
      customerEmail: safeEmail,
      appOrigin: getAppUrl(req),
    });

    if (!result.ok) {
      if (result.code === 'setup_required') {
        res.status(200).json({
          ok: false,
          mode: 'setup_required',
          error: result.error,
        });
        return;
      }
      res.status(502).json({ ok: false, mode: 'error', error: result.error });
      return;
    }

    res.json({
      ok: true,
      mode: result.provider === 'mor' ? 'mor_live' : 'stripe_live',
      sessionId: result.sessionId,
      url: result.url,
    });
  });

  app.post('/api/billing/portal', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin billing portal request blocked.' });
      return;
    }
    const stripeCustomerId = String((req.body ?? {}).stripeCustomerId || '').trim();
    const result = await createLiveStripePortalSession({
      stripeCustomerId,
      appOrigin: getAppUrl(req),
    });
    if (!result.ok) {
      res.status(result.code === 'setup_required' ? 400 : 502).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true, url: result.url });
  });

  // Server-Side Peer Benchmarking (k-Anonymity Aggregated Give-to-Get Index)
  app.post('/api/benchmarks/contribute', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin benchmark contribution blocked.' });
      return;
    }
    const user = await verifyFirebaseBearerRequest(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({
        ok: false,
        error: 'Verified Google sign-in required to contribute anonymized benchmark signals.',
      });
      return;
    }

    const { vertical, region, items } = req.body ?? {};
    if (!isValidBenchmarkVertical(vertical) || !isValidBenchmarkRegion(region) || !Array.isArray(items)) {
      res.status(400).json({ ok: false, error: 'Invalid benchmark vertical, region, or items payload.' });
      return;
    }

    const hmacKey = await getRuntimeHmacKey();
    const contributorHash = hashContributorId(user.uid, hmacKey);
    const result = await contributeToBenchmarkPool({
      contributorHash,
      vertical,
      region,
      items: items as ServerBenchmarkContributionInput[],
    });

    res.json({ ok: true, contributedCount: result.contributedCount });
  });

  app.post('/api/benchmarks/query', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin benchmark query blocked.' });
      return;
    }
    const user = await verifyFirebaseBearerRequest(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({
        ok: false,
        error: 'Verified Google sign-in required to query live peer benchmarks.',
      });
      return;
    }

    const { vertical, region, vendorName, skus, minCohortRequired } = req.body ?? {};
    if (!isValidBenchmarkVertical(vertical) || !isValidBenchmarkRegion(region) || !Array.isArray(skus)) {
      res.status(400).json({ ok: false, error: 'Invalid benchmark query parameters.' });
      return;
    }

    const hmacKey = await getRuntimeHmacKey();
    const contributorHash = hashContributorId(user.uid, hmacKey);
    const summary = await queryAggregatedPeerBenchmarks({
      contributorHash,
      vertical,
      region,
      vendorName: typeof vendorName === 'string' ? vendorName : '',
      skus: skus as ServerBenchmarkSkuQueryInput[],
      minCohortRequired: typeof minCohortRequired === 'number' ? minCohortRequired : undefined,
    });

    res.json({ ok: true, summary });
  });

  app.post('/api/benchmarks/purge', async (req, res) => {
    if (!isAllowedRequestOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin benchmark purge blocked.' });
      return;
    }
    const user = await verifyFirebaseBearerRequest(req);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Authentication required to purge benchmark signals.' });
      return;
    }

    const hmacKey = await getRuntimeHmacKey();
    const contributorHash = hashContributorId(user.uid, hmacKey);
    const result = await purgeFromBenchmarkPool(contributorHash);

    res.json({ ok: true, purgedCount: result.purgedCount });
  });

  app.post('/api/waitlist', async (req, res) => {
    const { email, role, topFeature, monthlySuppliers } = req.body ?? {};
    const trimmedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      res.status(400).json({ error: 'Please enter a valid work email address.' });
      return;
    }

    const record: WaitlistRecord = {
      id: `rb_${Date.now().toString(36)}`,
      email: trimmedEmail,
      role: typeof role === 'string' && role.trim() ? role.trim().slice(0, 80) : 'E-commerce / Wholesale Buyer',
      topFeature:
        typeof topFeature === 'string' && topFeature.trim()
          ? topFeature.trim().slice(0, 120)
          : 'Saved supplier catalog history',
      monthlySuppliers:
        typeof monthlySuppliers === 'string' && monthlySuppliers.trim()
          ? monthlySuppliers.trim().slice(0, 40)
          : '5-20',
      createdAt: new Date().toISOString(),
    };

    const existingIdx = memoryWaitlist.findIndex((item) => item.email === trimmedEmail);
    if (existingIdx >= 0) {
      memoryWaitlist[existingIdx] = record;
    } else {
      memoryWaitlist.push(record);
    }

    await withWaitlistLock(async () => {
      try {
        let persisted: WaitlistRecord[] = [];
        try {
          const existingRaw = await fs.readFile(WAITLIST_FILE, 'utf8');
          const parsed = JSON.parse(existingRaw);
          if (Array.isArray(parsed)) persisted = parsed;
        } catch {
          // File does not exist yet
        }
        const fileIdx = persisted.findIndex((item) => item.email === trimmedEmail);
        if (fileIdx >= 0) {
          persisted[fileIdx] = record;
        } else {
          persisted.push(record);
        }
        await fs.writeFile(WAITLIST_FILE, JSON.stringify(persisted, null, 2), 'utf8');
      } catch {
        // Fall back to in-memory storage if filesystem is read-only
      }
    });

    res.json({ ok: true, id: record.id });
  });

  // Ensure /api/* errors (including malformed JSON bodies) return clean JSON instead of HTML stack traces
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api')) {
      if (
        err instanceof SyntaxError &&
        'status' in err &&
        (err as { status?: number }).status === 400
      ) {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
      console.error('[RateBook API Error]', err);
      res.status(500).json({ error: 'Unexpected error processing API request.' });
      return;
    }
    next(err);
  });

  if (IS_PROD) {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RateBook server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RateBook server:', err);
  process.exit(1);
});
