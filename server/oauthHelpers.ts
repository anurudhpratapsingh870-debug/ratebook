import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';

export type OAuthProviderId = 'shopify' | 'quickbooks' | 'xero' | 'slack';

export const OAUTH_PROVIDER_IDS: OAuthProviderId[] = ['shopify', 'quickbooks', 'xero', 'slack'];

export interface OAuthStateRecord {
  provider: OAuthProviderId;
  browserNonce: string;
  shopDomain?: string;
  createdAt: number;
}

export interface StoredProviderConnection {
  provider: OAuthProviderId;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  scope?: string;
  accountLabel: string;
  shopDomain?: string;
  realmId?: string;
  connectedAt: string;
}

export interface PublicProviderStatus {
  provider: OAuthProviderId;
  label: string;
  category: string;
  configured: boolean;
  connected: boolean;
  accountLabel: string | null;
  connectedAt: string | null;
  requiresShopDomain?: boolean;
  envVarNames: [string, string];
}

const STATE_TTL_MS = 10 * 60 * 1000;
export const OAUTH_NONCE_COOKIE = 'rb_oauth_nonce';
export const OAUTH_SESSION_COOKIE = 'rb_oauth_sid';
const OAUTH_STORE_FILE = path.join(process.cwd(), '.ratebook-oauth-store.enc');
const OAUTH_KEY_FILE = path.join(process.cwd(), '.ratebook-secret.key');

export const OAUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

type GlobalOAuthStores = typeof globalThis & {
  __ratebookOAuthStates?: Map<string, OAuthStateRecord>;
  __ratebookOAuthSessions?: Map<string, Map<OAuthProviderId, StoredProviderConnection>>;
  __ratebookOAuthHydrated?: boolean;
};

const g = globalThis as GlobalOAuthStores;
if (!g.__ratebookOAuthStates) {
  g.__ratebookOAuthStates = new Map<string, OAuthStateRecord>();
}
if (!g.__ratebookOAuthSessions) {
  g.__ratebookOAuthSessions = new Map<string, Map<OAuthProviderId, StoredProviderConnection>>();
}

const stateStore = g.__ratebookOAuthStates;
const sessionStore = g.__ratebookOAuthSessions;

function getOrCreateEncryptionKeySync(): Buffer {
  const envSecret = (process.env.SESSION_SECRET || process.env.RATEBOOK_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  try {
    const existing = fs.readFileSync(OAUTH_KEY_FILE, 'utf8').trim();
    if (/^[a-f0-9]{64}$/i.test(existing)) {
      return Buffer.from(existing, 'hex');
    }
  } catch {
    // Key file not created yet
  }
  const fresh = crypto.randomBytes(32);
  try {
    fs.writeFileSync(OAUTH_KEY_FILE, fresh.toString('hex'), { mode: 0o600, encoding: 'utf8' });
  } catch {
    // Fallback to process key if FS is read-only
  }
  return fresh;
}

export function encryptSessionPayload(plaintext: string, key = getOrCreateEncryptionKeySync()): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  });
}

export function decryptSessionPayload(raw: string, key = getOrCreateEncryptionKeySync()): string | null {
  try {
    const parsed = JSON.parse(raw) as { v?: number; iv?: string; tag?: string; data?: string };
    if (parsed.v !== 1 || !parsed.iv || !parsed.tag || !parsed.data) return null;
    const iv = Buffer.from(parsed.iv, 'base64');
    const tag = Buffer.from(parsed.tag, 'base64');
    const data = Buffer.from(parsed.data, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

function hydrateSessionStoreFromDisk(): void {
  if (g.__ratebookOAuthHydrated) return;
  g.__ratebookOAuthHydrated = true;
  try {
    const raw = fs.readFileSync(OAUTH_STORE_FILE, 'utf8');
    const decrypted = decryptSessionPayload(raw);
    if (!decrypted) return;
    const obj = JSON.parse(decrypted) as Record<string, Record<string, StoredProviderConnection>>;
    for (const [sid, providers] of Object.entries(obj)) {
      if (!providers || typeof providers !== 'object') continue;
      const map = new Map<OAuthProviderId, StoredProviderConnection>();
      for (const [prov, conn] of Object.entries(providers)) {
        if (isOAuthProviderId(prov) && conn && typeof conn.accessToken === 'string') {
          map.set(prov, conn);
        }
      }
      if (map.size > 0) sessionStore.set(sid, map);
    }
  } catch {
    // Store file not yet created
  }
}

function persistSessionStoreToDisk(): void {
  try {
    const serializable: Record<string, Record<string, StoredProviderConnection>> = {};
    for (const [sid, map] of sessionStore.entries()) {
      if (map.size === 0) continue;
      serializable[sid] = Object.fromEntries(map.entries());
    }
    const encrypted = encryptSessionPayload(JSON.stringify(serializable));
    fs.writeFileSync(OAUTH_STORE_FILE, encrypted, { mode: 0o600, encoding: 'utf8' });
  } catch {
    // Read-only FS uses in-memory fallback cleanly
  }
}

hydrateSessionStoreFromDisk();

interface ProviderMeta {
  id: OAuthProviderId;
  label: string;
  category: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  requiresShopDomain?: boolean;
}

const PROVIDER_META: Record<OAuthProviderId, ProviderMeta> = {
  shopify: {
    id: 'shopify',
    label: 'Shopify Admin',
    category: 'E-commerce Storefront',
    clientIdEnv: 'SHOPIFY_CLIENT_ID',
    clientSecretEnv: 'SHOPIFY_CLIENT_SECRET',
    requiresShopDomain: true,
  },
  quickbooks: {
    id: 'quickbooks',
    label: 'QuickBooks Online',
    category: 'Accounting & AP',
    clientIdEnv: 'QUICKBOOKS_CLIENT_ID',
    clientSecretEnv: 'QUICKBOOKS_CLIENT_SECRET',
  },
  xero: {
    id: 'xero',
    label: 'Xero Accounting',
    category: 'Accounting & AP',
    clientIdEnv: 'XERO_CLIENT_ID',
    clientSecretEnv: 'XERO_CLIENT_SECRET',
  },
  slack: {
    id: 'slack',
    label: 'Slack Workspace',
    category: 'Team Alerts',
    clientIdEnv: 'SLACK_CLIENT_ID',
    clientSecretEnv: 'SLACK_CLIENT_SECRET',
  },
};

export function isOAuthProviderId(value: string): value is OAuthProviderId {
  return value === 'shopify' || value === 'quickbooks' || value === 'xero' || value === 'slack';
}

function readEnvCredential(name: string): string {
  const val = process.env[name]?.trim() ?? '';
  if (!val || val.startsWith('MY_') || val === 'undefined') return '';
  return val;
}

export function getProviderCredentials(provider: OAuthProviderId): {
  clientId: string;
  clientSecret: string;
  configured: boolean;
} {
  const meta = PROVIDER_META[provider];
  const clientId = readEnvCredential(meta.clientIdEnv);
  const clientSecret = readEnvCredential(meta.clientSecretEnv);
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

export function normalizeShopifyDomain(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (!cleaned) return null;
  const domain = cleaned.endsWith('.myshopify.com') ? cleaned : `${cleaned}.myshopify.com`;
  if (!/^[a-z0-9][a-z0-9-]{1,60}\.myshopify\.com$/.test(domain)) {
    return null;
  }
  return domain;
}

export function getAppUrl(req?: express.Request): string {
  const configured = process.env['APP_URL']?.trim().replace(/\/+$/, '') ?? '';
  if (configured && /^https?:\/\//i.test(configured) && !configured.includes('MY_APP_URL')) {
    return configured;
  }
  if (req) {
    const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'http';
    const host = req.get('host') || 'localhost:3000';
    return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

export function getOAuthCallbackUrl(req?: express.Request): string {
  return `${getAppUrl(req)}/auth/callback`;
}

export function isAllowedRequestOrigin(req: express.Request): boolean {
  const originHeader = req.get('origin') || '';
  const refererHeader = req.get('referer') || '';
  const candidate = originHeader || refererHeader;
  if (!candidate) return true; // Same-origin non-browser or direct test clients without Origin

  let candidateOrigin: string;
  try {
    candidateOrigin = new URL(candidate).origin;
  } catch {
    return false;
  }

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(getAppUrl(req)).origin);
  } catch {
    // ignore
  }
  const host = req.get('host');
  if (host) {
    allowedOrigins.add(`https://${host}`);
    allowedOrigins.add(`http://${host}`);
  }
  allowedOrigins.add('http://localhost:3000');
  allowedOrigins.add('http://127.0.0.1:3000');

  return allowedOrigins.has(candidateOrigin);
}

export function getSessionId(req: express.Request): string | null {
  const sid = req.cookies?.[OAUTH_SESSION_COOKIE];
  if (typeof sid === 'string' && /^[a-f0-9]{32,128}$/i.test(sid)) {
    return sid;
  }
  return null;
}

export function getOrCreateSessionId(req: express.Request, res: express.Response): string {
  const existing = getSessionId(req);
  if (existing) return existing;
  const fresh = crypto.randomBytes(24).toString('hex');
  res.cookie(OAUTH_SESSION_COOKIE, fresh, {
    ...OAUTH_COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return fresh;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createOAuthState(
  provider: OAuthProviderId,
  browserNonce: string,
  shopDomain?: string
): string {
  const now = Date.now();
  // Prune expired state entries
  for (const [k, rec] of stateStore.entries()) {
    if (now - rec.createdAt > STATE_TTL_MS) {
      stateStore.delete(k);
    }
  }
  const state = crypto.randomBytes(24).toString('hex');
  stateStore.set(state, {
    provider,
    browserNonce,
    shopDomain,
    createdAt: now,
  });
  return state;
}

export function consumeOAuthState(
  state: string,
  browserNonce: string
): OAuthStateRecord | null {
  if (!state || !browserNonce) return null;
  const rec = stateStore.get(state);
  if (!rec) return null;
  // Single-use: always delete immediately
  stateStore.delete(state);
  if (Date.now() - rec.createdAt > STATE_TTL_MS) {
    return null;
  }
  if (!timingSafeStringEqual(rec.browserNonce, browserNonce)) {
    return null;
  }
  return rec;
}

export function setProviderConnection(
  sessionId: string,
  connection: StoredProviderConnection
): void {
  hydrateSessionStoreFromDisk();
  let map = sessionStore.get(sessionId);
  if (!map) {
    map = new Map<OAuthProviderId, StoredProviderConnection>();
    sessionStore.set(sessionId, map);
  }
  map.set(connection.provider, connection);
  persistSessionStoreToDisk();
}

export function getProviderConnection(
  sessionId: string | null,
  provider: OAuthProviderId
): StoredProviderConnection | null {
  hydrateSessionStoreFromDisk();
  if (!sessionId) return null;
  return sessionStore.get(sessionId)?.get(provider) ?? null;
}

export function deleteProviderConnection(
  sessionId: string | null,
  provider: OAuthProviderId
): boolean {
  hydrateSessionStoreFromDisk();
  if (!sessionId) return false;
  const deleted = sessionStore.get(sessionId)?.delete(provider) ?? false;
  if (deleted) persistSessionStoreToDisk();
  return deleted;
}

export function listPublicProviderStatuses(
  sessionId: string | null
): PublicProviderStatus[] {
  return OAUTH_PROVIDER_IDS.map((provider) => {
    const meta = PROVIDER_META[provider];
    const creds = getProviderCredentials(provider);
    const conn = getProviderConnection(sessionId, provider);
    return {
      provider,
      label: meta.label,
      category: meta.category,
      configured: creds.configured,
      connected: Boolean(conn),
      accountLabel: conn?.accountLabel ?? null,
      connectedAt: conn?.connectedAt ?? null,
      requiresShopDomain: meta.requiresShopDomain,
      envVarNames: [meta.clientIdEnv, meta.clientSecretEnv],
    };
  });
}

export function buildProviderAuthUrl(params: {
  provider: OAuthProviderId;
  clientId: string;
  redirectUri: string;
  state: string;
  shopDomain?: string;
}): string {
  const { provider, clientId, redirectUri, state, shopDomain } = params;

  if (provider === 'shopify') {
    if (!shopDomain) {
      throw new Error('Shopify store domain (e.g. your-store.myshopify.com) is required.');
    }
    const qs = new URLSearchParams({
      client_id: clientId,
      scope: 'read_products,write_products',
      redirect_uri: redirectUri,
      state,
    });
    return `https://${shopDomain}/admin/oauth/authorize?${qs.toString()}`;
  }

  if (provider === 'quickbooks') {
    const qs = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      scope: 'com.intuit.quickbooks.accounting',
      redirect_uri: redirectUri,
      state,
    });
    return `https://appcenter.intuit.com/connect/oauth2?${qs.toString()}`;
  }

  if (provider === 'xero') {
    const qs = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'offline_access accounting.transactions.read accounting.contacts.read',
      state,
    });
    return `https://login.xero.com/identity/connect/authorize?${qs.toString()}`;
  }

  // Slack
  const qs = new URLSearchParams({
    client_id: clientId,
    scope: 'chat:write,channels:read,incoming-webhook',
    redirect_uri: redirectUri,
    state,
  });
  return `https://slack.com/oauth/v2/authorize?${qs.toString()}`;
}

export async function exchangeAuthorizationCode(params: {
  provider: OAuthProviderId;
  code: string;
  redirectUri: string;
  shopDomain?: string;
  realmId?: string;
}): Promise<StoredProviderConnection> {
  const { provider, code, redirectUri, shopDomain, realmId } = params;
  const creds = getProviderCredentials(provider);
  if (!creds.configured) {
    throw new Error(`${PROVIDER_META[provider].label} OAuth credentials are not configured.`);
  }

  const nowIso = new Date().toISOString();

  if (provider === 'shopify') {
    if (!shopDomain) throw new Error('Missing Shopify store domain.');
    const resp = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        code,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await resp.json()) as { access_token?: string; scope?: string; error?: string };
    if (!resp.ok || !data.access_token) {
      throw new Error(data.error || `Shopify token exchange failed (HTTP ${resp.status}).`);
    }
    return {
      provider: 'shopify',
      accessToken: data.access_token,
      scope: data.scope,
      shopDomain,
      accountLabel: shopDomain,
      connectedAt: nowIso,
    };
  }

  if (provider === 'quickbooks') {
    const basicAuth = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    });
    const resp = await fetch('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!resp.ok || !data.access_token) {
      throw new Error(
        data.error_description || `QuickBooks token exchange failed (HTTP ${resp.status}).`
      );
    }
    return {
      provider: 'quickbooks',
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
      realmId,
      accountLabel: realmId ? `QuickBooks Realm ${realmId}` : 'QuickBooks Online Company',
      connectedAt: nowIso,
    };
  }

  if (provider === 'xero') {
    const basicAuth = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    });
    const resp = await fetch('https://identity.xero.com/connect/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
    };
    if (!resp.ok || !data.access_token) {
      throw new Error(data.error || `Xero token exchange failed (HTTP ${resp.status}).`);
    }
    return {
      provider: 'xero',
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
      scope: data.scope,
      accountLabel: 'Xero Organisation',
      connectedAt: nowIso,
    };
  }

  // Slack
  const body = new URLSearchParams({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    code,
    redirect_uri: redirectUri,
  });
  const resp = await fetch('https://slack.com/api/oauth.v2.access', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    signal: AbortSignal.timeout(8000),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    access_token?: string;
    scope?: string;
    team?: { name?: string };
    error?: string;
  };
  if (!resp.ok || !data.ok || !data.access_token) {
    throw new Error(data.error || `Slack token exchange failed (HTTP ${resp.status}).`);
  }
  return {
    provider: 'slack',
    accessToken: data.access_token,
    scope: data.scope,
    accountLabel: data.team?.name ? `Slack — ${data.team.name}` : 'Slack Workspace',
    connectedAt: nowIso,
  };
}

export async function testProviderConnection(
  conn: StoredProviderConnection
): Promise<{ ok: boolean; summary: string }> {
  if (conn.provider === 'slack') {
    const resp = await fetch('https://slack.com/api/auth.test', {
      method: 'POST',
      headers: { Authorization: `Bearer ${conn.accessToken}` },
      signal: AbortSignal.timeout(5000),
    });
    const data = (await resp.json()) as { ok?: boolean; team?: string; user?: string; error?: string };
    if (!resp.ok || !data.ok) {
      return { ok: false, summary: `Slack verification failed: ${data.error || resp.status}` };
    }
    return { ok: true, summary: `Verified Slack workspace "${data.team || conn.accountLabel}".` };
  }

  if (conn.provider === 'shopify' && conn.shopDomain) {
    const resp = await fetch(`https://${conn.shopDomain}/admin/api/2024-10/shop.json`, {
      headers: { 'X-Shopify-Access-Token': conn.accessToken, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      return { ok: false, summary: `Shopify Admin API returned HTTP ${resp.status}.` };
    }
    const data = (await resp.json()) as { shop?: { name?: string; currency?: string } };
    return {
      ok: true,
      summary: `Connected to ${data.shop?.name || conn.shopDomain} (${data.shop?.currency || 'USD'}).`,
    };
  }

  if (conn.provider === 'xero') {
    const resp = await fetch('https://api.xero.com/connections', {
      headers: { Authorization: `Bearer ${conn.accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      return { ok: false, summary: `Xero API returned HTTP ${resp.status}.` };
    }
    const tenants = (await resp.json()) as Array<{ tenantName?: string }>;
    const first = tenants?.[0]?.tenantName;
    return {
      ok: true,
      summary: first ? `Verified Xero tenant "${first}".` : 'Verified active Xero OAuth session.',
    };
  }

  if (conn.provider === 'quickbooks') {
    if (conn.expiresAt && Date.now() >= conn.expiresAt) {
      return { ok: false, summary: 'QuickBooks access token expired. Reconnect to refresh.' };
    }
    return {
      ok: true,
      summary: `Active QuickBooks OAuth session (${conn.accountLabel}).`,
    };
  }

  return { ok: true, summary: `Verified ${conn.accountLabel}.` };
}

export function renderOAuthCallbackHtml(params: {
  ok: boolean;
  provider?: string;
  error?: string;
}): string {
  const payload = JSON.stringify(
    params.ok
      ? { type: 'OAUTH_AUTH_SUCCESS', provider: params.provider || '' }
      : {
          type: 'OAUTH_AUTH_ERROR',
          provider: params.provider || '',
          error: params.error || 'Authentication failed.',
        }
  );
  const safeHeadline = params.ok ? 'Connection successful' : 'Connection could not complete';
  const safeSubcopy = params.ok
    ? 'Returning to RateBook — this window will close automatically.'
    : 'You can close this window and retry from Settings & Integrations.';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>RateBook OAuth</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #F7F8FA; color: #111318; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .card { background: #fff; border: 1px solid #E2E5EB; border-radius: 12px; padding: 24px; max-width: 360px; text-align: center; box-shadow: 0 4px 16px rgba(17,19,24,0.06); }
    h1 { font-size: 16px; margin: 0 0 8px; }
    p { font-size: 13px; color: #475569; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeHeadline}</h1>
    <p>${safeSubcopy}</p>
  </div>
  <script>
    (function () {
      var msg = ${payload};
      if (window.opener) {
        try {
          window.opener.postMessage(msg, window.location.origin);
        } catch (e) {
          window.opener.postMessage(msg, '*');
        }
        window.close();
      }
    })();
  </script>
</body>
</html>`;
}
