import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type PaidTierId = 'pro' | 'growth' | 'team';
export type BillingCadence = 'monthly' | 'annual';

const PLACEHOLDER_RE = /^MY_|^YOUR_|^sk_test_placeholder|^whsec_placeholder/i;

function readEnvSecret(name: string): string {
  const val = (process.env[name] ?? '').trim();
  if (!val || PLACEHOLDER_RE.test(val)) return '';
  return val;
}

export function isPaidTierId(val: unknown): val is PaidTierId {
  return val === 'pro' || val === 'growth' || val === 'team';
}

export function isBillingCadence(val: unknown): val is BillingCadence {
  return val === 'monthly' || val === 'annual';
}

const PRICE_ENV_MAP: Record<PaidTierId, Record<BillingCadence, string>> = {
  pro: {
    monthly: 'STRIPE_PRICE_PRO_MONTHLY',
    annual: 'STRIPE_PRICE_PRO_ANNUAL',
  },
  growth: {
    monthly: 'STRIPE_PRICE_GROWTH_MONTHLY',
    annual: 'STRIPE_PRICE_GROWTH_ANNUAL',
  },
  team: {
    monthly: 'STRIPE_PRICE_TEAM_MONTHLY',
    annual: 'STRIPE_PRICE_TEAM_ANNUAL',
  },
};

const MOR_CHECKOUT_PREFIXES = ['DODO_CHECKOUT_URL', 'PADDLE_CHECKOUT_URL', 'LEMONSQUEEZY_CHECKOUT_URL'] as const;

export function getHostedMorCheckoutUrl(params: {
  tier: PaidTierId;
  cadence: BillingCadence;
  workspaceId: string;
  customerEmail?: string;
}): string | null {
  const tierKey = params.tier.toUpperCase();
  const cadenceKey = params.cadence.toUpperCase();

  for (const prefix of MOR_CHECKOUT_PREFIXES) {
    const rawUrl =
      readEnvSecret(`${prefix}_${tierKey}_${cadenceKey}`) ||
      readEnvSecret(`${prefix}_${tierKey}`);
    if (rawUrl && /^https:\/\//i.test(rawUrl)) {
      try {
        const parsed = new URL(rawUrl);
        parsed.searchParams.set('workspaceId', params.workspaceId.slice(0, 128));
        parsed.searchParams.set('cadence', params.cadence);
        if (params.customerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(params.customerEmail)) {
          parsed.searchParams.set('email', params.customerEmail);
        }
        return parsed.toString();
      } catch {
        // Ignore malformed URL
      }
    }
  }
  return null;
}

export interface BillingConfigStatus {
  stripeConfigured: boolean;
  morConfigured: boolean;
  webhookSecretConfigured: boolean;
  configuredPrices: Record<PaidTierId, Record<BillingCadence, boolean>>;
  missingEnvVars: string[];
}

export function getBillingConfigStatus(): BillingConfigStatus {
  const secretKey = readEnvSecret('STRIPE_SECRET_KEY');
  const webhookSecret = readEnvSecret('STRIPE_WEBHOOK_SECRET');
  const missing: string[] = [];
  if (!secretKey) missing.push('STRIPE_SECRET_KEY');
  if (!webhookSecret) missing.push('STRIPE_WEBHOOK_SECRET');

  const configuredPrices: Record<PaidTierId, Record<BillingCadence, boolean>> = {
    pro: {
      monthly: Boolean(readEnvSecret(PRICE_ENV_MAP.pro.monthly)),
      annual: Boolean(readEnvSecret(PRICE_ENV_MAP.pro.annual)),
    },
    growth: {
      monthly: Boolean(readEnvSecret(PRICE_ENV_MAP.growth.monthly)),
      annual: Boolean(readEnvSecret(PRICE_ENV_MAP.growth.annual)),
    },
    team: {
      monthly: Boolean(readEnvSecret(PRICE_ENV_MAP.team.monthly)),
      annual: Boolean(readEnvSecret(PRICE_ENV_MAP.team.annual)),
    },
  };

  if (!configuredPrices.pro.monthly) missing.push(PRICE_ENV_MAP.pro.monthly);

  const morConfigured = (['pro', 'growth', 'team'] as PaidTierId[]).some(
    (t) =>
      Boolean(getHostedMorCheckoutUrl({ tier: t, cadence: 'monthly', workspaceId: 'probe' })) ||
      Boolean(getHostedMorCheckoutUrl({ tier: t, cadence: 'annual', workspaceId: 'probe' }))
  );

  return {
    stripeConfigured: Boolean(secretKey),
    morConfigured,
    webhookSecretConfigured: Boolean(webhookSecret),
    configuredPrices,
    missingEnvVars: missing,
  };
}

export function getStripePriceId(tier: PaidTierId, cadence: BillingCadence): string {
  return readEnvSecret(PRICE_ENV_MAP[tier][cadence]);
}

export function signStripeWebhookPayload(
  rawBody: string | Buffer,
  webhookSecret: string,
  timestampSec = Math.floor(Date.now() / 1000)
): string {
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const sig = crypto
    .createHmac('sha256', webhookSecret)
    .update(`${timestampSec}.${bodyStr}`, 'utf8')
    .digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}

export function verifyStripeWebhookSignature(params: {
  rawBody: string | Buffer;
  signatureHeader: string;
  webhookSecret: string;
  nowSec?: number;
  toleranceSec?: number;
}): { valid: boolean; reason?: string; timestamp?: number } {
  const { rawBody, signatureHeader, webhookSecret } = params;
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const toleranceSec = params.toleranceSec ?? 300;

  if (!webhookSecret) {
    return { valid: false, reason: 'STRIPE_WEBHOOK_SECRET is not configured on the server.' };
  }
  if (!signatureHeader || typeof signatureHeader !== 'string') {
    return { valid: false, reason: 'Missing Stripe-Signature header.' };
  }

  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of signatureHeader.split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 't') {
      const parsed = Number(v);
      if (Number.isFinite(parsed) && parsed > 0) timestamp = parsed;
    } else if (k === 'v1' && v && /^[a-f0-9]{64}$/i.test(v)) {
      signatures.push(v.toLowerCase());
    }
  }

  if (timestamp === null || signatures.length === 0) {
    return { valid: false, reason: 'Malformed Stripe-Signature header.' };
  }

  if (Math.abs(nowSec - timestamp) > toleranceSec) {
    return { valid: false, reason: 'Stripe webhook timestamp outside replay tolerance window.' };
  }

  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(`${timestamp}.${bodyStr}`, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const matched = signatures.some((sig) => {
    const candidate = Buffer.from(sig, 'hex');
    return candidate.length === expectedBuf.length && crypto.timingSafeEqual(candidate, expectedBuf);
  });

  if (!matched) {
    return { valid: false, reason: 'Stripe webhook HMAC signature verification failed.' };
  }

  return { valid: true, timestamp };
}

export async function createLiveStripeCheckoutSession(params: {
  tier: PaidTierId;
  cadence: BillingCadence;
  customerEmail?: string;
  workspaceId: string;
  appOrigin: string;
}): Promise<
  | { ok: true; sessionId: string; url: string; provider: 'stripe' | 'mor' }
  | { ok: false; code: 'setup_required' | 'stripe_error'; error: string; missingEnvVars?: string[] }
> {
  // Check Merchant-of-Record (Dodo Payments / Paddle / Lemon Squeezy) hosted checkout URLs first
  const morUrl = getHostedMorCheckoutUrl({
    tier: params.tier,
    cadence: params.cadence,
    workspaceId: params.workspaceId,
    customerEmail: params.customerEmail,
  });
  if (morUrl) {
    return { ok: true, sessionId: `mor_${Date.now().toString(36)}`, url: morUrl, provider: 'mor' };
  }

  const secretKey = readEnvSecret('STRIPE_SECRET_KEY');
  const priceEnvName = PRICE_ENV_MAP[params.tier][params.cadence];
  const priceId = readEnvSecret(priceEnvName);

  if (!secretKey || !priceId) {
    const missing: string[] = [];
    if (!secretKey) missing.push('STRIPE_SECRET_KEY');
    if (!priceId) missing.push(priceEnvName);
    return {
      ok: false,
      code: 'setup_required',
      error:
        'Direct card checkout is being finalized for this plan. Explore limits immediately with Interactive Tier Preview or reserve priority invoice onboarding.',
      missingEnvVars: missing,
    };
  }

  const successUrl = `${params.appOrigin}/?view=billing&checkout=success&tier=${encodeURIComponent(params.tier)}&cadence=${encodeURIComponent(params.cadence)}`;
  const cancelUrl = `${params.appOrigin}/?view=billing&checkout=canceled`;

  const form = new URLSearchParams();
  form.set('mode', 'subscription');
  form.set('line_items[0][price]', priceId);
  form.set('line_items[0][quantity]', '1');
  form.set('success_url', successUrl);
  form.set('cancel_url', cancelUrl);
  form.set('allow_promotion_codes', 'true');
  form.set('client_reference_id', params.workspaceId.slice(0, 128));
  form.set('metadata[tier]', params.tier);
  form.set('metadata[cadence]', params.cadence);
  form.set('metadata[workspaceId]', params.workspaceId.slice(0, 128));
  if (params.customerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(params.customerEmail)) {
    form.set('customer_email', params.customerEmail);
  }

  try {
    const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await resp.json()) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };

    if (!resp.ok || !data.url || !data.id) {
      return {
        ok: false,
        code: 'stripe_error',
        error: data.error?.message || `Stripe returned HTTP ${resp.status}.`,
      };
    }

    return { ok: true, sessionId: data.id, url: data.url, provider: 'stripe' };
  } catch (err: unknown) {
    return {
      ok: false,
      code: 'stripe_error',
      error: err instanceof Error ? err.message : 'Unable to reach Stripe Checkout API.',
    };
  }
}

export async function createLiveStripePortalSession(params: {
  stripeCustomerId: string;
  appOrigin: string;
}): Promise<
  | { ok: true; url: string }
  | { ok: false; code: 'setup_required' | 'stripe_error'; error: string }
> {
  const secretKey = readEnvSecret('STRIPE_SECRET_KEY');
  if (!secretKey) {
    return {
      ok: false,
      code: 'setup_required',
      error: 'Self-serve billing portal is unavailable for this workspace yet. Contact support@ratebook.app for invoice adjustments.',
    };
  }
  if (!params.stripeCustomerId || !/^cus_[a-zA-Z0-9]+$/.test(params.stripeCustomerId)) {
    return {
      ok: false,
      code: 'stripe_error',
      error: 'No Stripe customer ID is linked to this workspace yet.',
    };
  }

  const form = new URLSearchParams();
  form.set('customer', params.stripeCustomerId);
  form.set('return_url', `${params.appOrigin}/?view=billing`);

  try {
    const resp = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await resp.json()) as { url?: string; error?: { message?: string } };
    if (!resp.ok || !data.url) {
      return {
        ok: false,
        code: 'stripe_error',
        error: data.error?.message || `Stripe Customer Portal returned HTTP ${resp.status}.`,
      };
    }
    return { ok: true, url: data.url };
  } catch (err: unknown) {
    return {
      ok: false,
      code: 'stripe_error',
      error: err instanceof Error ? err.message : 'Unable to open Stripe Customer Portal.',
    };
  }
}

export interface VerifiedWebhookEventRecord {
  id: string;
  type: string;
  workspaceId: string;
  tier?: PaidTierId;
  cadence?: BillingCadence;
  stripeCustomerId?: string;
  status: string;
  receivedAt: string;
}

const gBilling = globalThis as typeof globalThis & {
  __ratebookBillingEvents?: Map<string, VerifiedWebhookEventRecord>;
  __ratebookBillingHydrated?: boolean;
};

const BILLING_STORE_FILE = path.join(process.cwd(), '.ratebook-billing.json');

function hydrateBillingEventsFromDisk(storeFile = BILLING_STORE_FILE): Map<string, VerifiedWebhookEventRecord> {
  if (!gBilling.__ratebookBillingEvents) {
    gBilling.__ratebookBillingEvents = new Map();
  }
  if (gBilling.__ratebookBillingHydrated && storeFile === BILLING_STORE_FILE) {
    return gBilling.__ratebookBillingEvents;
  }
  if (storeFile === BILLING_STORE_FILE) {
    gBilling.__ratebookBillingHydrated = true;
  }
  try {
    const raw = fs.readFileSync(storeFile, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, VerifiedWebhookEventRecord>;
    if (parsed && typeof parsed === 'object') {
      for (const [wsId, rec] of Object.entries(parsed)) {
        if (rec && typeof rec === 'object' && typeof rec.workspaceId === 'string') {
          gBilling.__ratebookBillingEvents.set(wsId, rec);
        }
      }
    }
  } catch {
    // Store not created yet
  }
  return gBilling.__ratebookBillingEvents;
}

export function recordVerifiedBillingEvent(
  event: VerifiedWebhookEventRecord,
  storeFile = BILLING_STORE_FILE
): void {
  const map = hydrateBillingEventsFromDisk(storeFile);
  map.set(event.workspaceId, event);
  try {
    const serialized = Object.fromEntries(Array.from(map.entries()).slice(-1000));
    fs.writeFileSync(storeFile, JSON.stringify(serialized, null, 2), {
      mode: 0o600,
      encoding: 'utf8',
    });
  } catch {
    // Non-fatal on read-only FS
  }
}

export function getVerifiedBillingEvent(
  workspaceId: string,
  storeFile = BILLING_STORE_FILE
): VerifiedWebhookEventRecord | null {
  const map = hydrateBillingEventsFromDisk(storeFile);
  return map.get(workspaceId) ?? null;
}
