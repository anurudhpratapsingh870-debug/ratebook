import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type express from 'express';
import firebaseConfig from '../firebase-applet-config.json';

const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
const SECURE_TOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export const AI_GUEST_COOKIE = 'rb_ai_guest';
export const MAX_FREE_GUEST_AI_EXTRACTIONS = 2;

const AI_USAGE_FILE = path.join(process.cwd(), '.ratebook-ai-usage.json');
const RUNTIME_KEY_FILE = path.join(process.cwd(), '.ratebook-secret.key');

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;
let cachedRuntimeSecret: Buffer | null = null;

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified?: boolean;
}

interface GuestQuotaTokenPayload {
  id: string;
  used: number;
  month: string;
  iat: number;
}

interface MonthlyUserUsageFile {
  users: Record<string, { month: string; count: number }>;
  guests: Record<string, { month: string; count: number }>;
}

const memoryUserUsage = new Map<string, { month: string; count: number }>();
const memoryGuestUsage = new Map<string, { month: string; count: number }>();

export function currentUsageMonth(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export async function getRuntimeHmacKey(): Promise<Buffer> {
  if (cachedRuntimeSecret) return cachedRuntimeSecret;
  const envSecret = (process.env.SESSION_SECRET || process.env.RATEBOOK_SECRET || '').trim();
  if (envSecret.length >= 16) {
    cachedRuntimeSecret = crypto.createHash('sha256').update(envSecret).digest();
    return cachedRuntimeSecret;
  }
  try {
    const existingHex = (await fs.readFile(RUNTIME_KEY_FILE, 'utf8')).trim();
    if (/^[a-f0-9]{64}$/i.test(existingHex)) {
      cachedRuntimeSecret = Buffer.from(existingHex, 'hex');
      return cachedRuntimeSecret;
    }
  } catch {
    // Generate once
  }
  const fresh = crypto.randomBytes(32);
  cachedRuntimeSecret = fresh;
  try {
    await fs.writeFile(RUNTIME_KEY_FILE, fresh.toString('hex'), { mode: 0o600, encoding: 'utf8' });
  } catch {
    // Read-only filesystem fallback uses process-lifetime secret
  }
  return cachedRuntimeSecret;
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

function base64UrlEncode(buf: Buffer | string): string {
  const raw = typeof buf === 'string' ? Buffer.from(buf, 'utf8') : buf;
  return raw.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && now < certCache.expiresAt) {
    return certCache.certs;
  }
  const resp = await fetch(SECURE_TOKEN_CERTS_URL, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase public keys (HTTP ${resp.status}).`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(300, Number(maxAgeMatch[1])) : 3600;
  const certs = (await resp.json()) as Record<string, string>;
  certCache = {
    certs,
    expiresAt: now + maxAgeSec * 1000,
  };
  return certs;
}

export async function verifyFirebaseIdTokenWithCerts(
  idToken: string,
  certsProvider: () => Promise<Record<string, string>> = fetchGooglePublicCerts,
  nowEpochSec = Math.floor(Date.now() / 1000)
): Promise<VerifiedFirebaseUser | null> {
  if (!idToken || typeof idToken !== 'string') return null;
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) return null;

  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
      typ?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      email?: string;
      email_verified?: boolean;
    };

    const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== expectedIssuer) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowEpochSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowEpochSec + 300) return null;

    const certs = await certsProvider();
    const pem = certs[header.kid];
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signature = base64UrlDecode(sigB64);
    const valid = verifier.verify(pem, signature);
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

export async function verifyFirebaseBearerRequest(
  req: express.Request,
  certsProvider?: () => Promise<Record<string, string>>
): Promise<VerifiedFirebaseUser | null> {
  const authHeader = String(req.header('authorization') || '');
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearerToken) return null;
  return verifyFirebaseIdTokenWithCerts(bearerToken, certsProvider);
}

export function signGuestQuotaCookie(payload: GuestQuotaTokenPayload, key: Buffer): string {
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', key).update(encoded).digest();
  return `${encoded}.${base64UrlEncode(sig)}`;
}

export function verifyGuestQuotaCookie(token: string, key: Buffer): GuestQuotaTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sigB64] = parts;
  if (!encoded || !sigB64) return null;

  try {
    const expectedSig = crypto.createHmac('sha256', key).update(encoded).digest();
    const providedSig = base64UrlDecode(sigB64);
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const parsed = JSON.parse(base64UrlDecode(encoded).toString('utf8')) as GuestQuotaTokenPayload;
    if (
      !parsed ||
      typeof parsed.id !== 'string' ||
      !parsed.id ||
      typeof parsed.used !== 'number' ||
      !Number.isFinite(parsed.used) ||
      parsed.used < 0 ||
      typeof parsed.month !== 'string'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function readUsageFile(): Promise<MonthlyUserUsageFile> {
  try {
    const raw = await fs.readFile(AI_USAGE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<MonthlyUserUsageFile>;
    return {
      users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
      guests: parsed.guests && typeof parsed.guests === 'object' ? parsed.guests : {},
    };
  } catch {
    return { users: {}, guests: {} };
  }
}

async function writeUsageFile(data: MonthlyUserUsageFile): Promise<void> {
  try {
    await fs.writeFile(AI_USAGE_FILE, JSON.stringify(data), 'utf8');
  } catch {
    // Non-fatal in read-only FS
  }
}

export async function checkAndConsumeAiQuota(params: {
  req: express.Request;
  res: express.Response;
  certsProvider?: () => Promise<Record<string, string>>;
}): Promise<
  | { allowed: true; mode: 'user' | 'guest'; uid?: string; used: number; limit: number }
  | { allowed: false; status: number; code: 'guest_limit_reached' | 'monthly_quota_reached'; error: string }
> {
  const { req, res, certsProvider } = params;
  const month = currentUsageMonth();

  const authHeader = String(req.header('authorization') || '');
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (bearerToken) {
    const user = await verifyFirebaseIdTokenWithCerts(bearerToken, certsProvider);
    if (!user) {
      return {
        allowed: false,
        status: 401,
        code: 'guest_limit_reached',
        error: 'Your sign-in session expired. Please sign in with Google again to continue AI extraction.',
      };
    }

    const fileData = await readUsageFile();
    const existing = memoryUserUsage.get(user.uid) ?? fileData.users[user.uid];
    const currentCount = existing && existing.month === month ? existing.count : 0;
    // Generous monthly protection ceiling per signed-in workspace user
    const userCap = 250;
    if (currentCount >= userCap) {
      return {
        allowed: false,
        status: 429,
        code: 'monthly_quota_reached',
        error: `Monthly AI document extraction limit (${userCap}) reached for this workspace. Contact support@ratebook.app for higher volume.`,
      };
    }

    const nextEntry = { month, count: currentCount + 1 };
    memoryUserUsage.set(user.uid, nextEntry);
    fileData.users[user.uid] = nextEntry;
    await writeUsageFile(fileData);

    return {
      allowed: true,
      mode: 'user',
      uid: user.uid,
      used: nextEntry.count,
      limit: userCap,
    };
  }

  // Guest path: signed HttpOnly cookie + per-guest server tracking (max 2 free AI extractions)
  const hmacKey = await getRuntimeHmacKey();
  const rawCookie = typeof req.cookies?.[AI_GUEST_COOKIE] === 'string' ? req.cookies[AI_GUEST_COOKIE] : '';
  const verifiedCookie = verifyGuestQuotaCookie(rawCookie, hmacKey);

  const guestId = verifiedCookie?.id || crypto.randomBytes(12).toString('hex');
  const fileData = await readUsageFile();
  const serverRecord = memoryGuestUsage.get(guestId) ?? fileData.guests[guestId];

  const cookieUsed = verifiedCookie && verifiedCookie.month === month ? verifiedCookie.used : 0;
  const serverUsed = serverRecord && serverRecord.month === month ? serverRecord.count : 0;
  const currentUsed = Math.max(cookieUsed, serverUsed);

  if (currentUsed >= MAX_FREE_GUEST_AI_EXTRACTIONS) {
    return {
      allowed: false,
      status: 401,
      code: 'guest_limit_reached',
      error: `Free guest limit reached (${MAX_FREE_GUEST_AI_EXTRACTIONS} AI PDF extractions). Sign in free with Google to unlock monthly AI extractions, or upload CSV/Excel directly at no limit.`,
    };
  }

  const nextUsed = currentUsed + 1;
  memoryGuestUsage.set(guestId, { month, count: nextUsed });
  fileData.guests[guestId] = { month, count: nextUsed };
  await writeUsageFile(fileData);

  const nextToken = signGuestQuotaCookie(
    { id: guestId, used: nextUsed, month, iat: Math.floor(Date.now() / 1000) },
    hmacKey
  );
  res.cookie(AI_GUEST_COOKIE, nextToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    path: '/',
    maxAge: 31 * 24 * 60 * 60 * 1000,
  });

  return {
    allowed: true,
    mode: 'guest',
    used: nextUsed,
    limit: MAX_FREE_GUEST_AI_EXTRACTIONS,
  };
}
