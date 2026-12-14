import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import type express from 'express';
import firebaseConfig from '../firebase-applet-config.json';
import {
  AI_GUEST_COOKIE,
  checkAndConsumeAiQuota,
  MAX_FREE_GUEST_AI_EXTRACTIONS,
  signGuestQuotaCookie,
  verifyFirebaseIdTokenWithCerts,
  verifyGuestQuotaCookie,
} from './authQuota';
import { createLiveStripeCheckoutSession, getHostedMorCheckoutUrl } from './billing';
import { decryptSessionPayload, encryptSessionPayload } from './oauthHelpers';

function base64Url(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createSignedJwt(
  claims: Record<string, unknown>,
  privateKey: crypto.KeyObject,
  kid = 'test-key-1'
): string {
  const header = base64Url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const payload = base64Url(JSON.stringify(claims));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  signer.end();
  const sig = signer.sign(privateKey);
  return `${header}.${payload}.${base64Url(sig)}`;
}

test('verifyFirebaseIdTokenWithCerts validates RS256 signatures, audience, issuer, and expiry', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const certPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const certsProvider = async () => ({ 'test-key-1': certPem });
  const nowSec = Math.floor(Date.now() / 1000);

  const validToken = createSignedJwt(
    {
      aud: firebaseConfig.projectId,
      iss: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      sub: 'user_abc_123',
      email: 'buyer@northstar.com',
      email_verified: true,
      iat: nowSec - 60,
      exp: nowSec + 3600,
    },
    privateKey
  );

  const verified = await verifyFirebaseIdTokenWithCerts(validToken, certsProvider, nowSec);
  assert.deepEqual(verified, {
    uid: 'user_abc_123',
    email: 'buyer@northstar.com',
    emailVerified: true,
  });

  // Wrong audience fails
  const wrongAud = createSignedJwt(
    {
      aud: 'other-project',
      iss: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      sub: 'user_abc_123',
      iat: nowSec - 60,
      exp: nowSec + 3600,
    },
    privateKey
  );
  assert.equal(await verifyFirebaseIdTokenWithCerts(wrongAud, certsProvider, nowSec), null);

  // Expired token fails
  const expired = createSignedJwt(
    {
      aud: firebaseConfig.projectId,
      iss: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      sub: 'user_abc_123',
      iat: nowSec - 7200,
      exp: nowSec - 10,
    },
    privateKey
  );
  assert.equal(await verifyFirebaseIdTokenWithCerts(expired, certsProvider, nowSec), null);
});

test('signed guest quota cookie rejects tampered counts and caps guest extractions at 2', async () => {
  const key = crypto.randomBytes(32);
  const token = signGuestQuotaCookie(
    { id: 'guest_test_1', used: 1, month: '2026-12', iat: 1700000000 },
    key
  );
  const ok = verifyGuestQuotaCookie(token, key);
  assert.equal(ok?.used, 1);

  const [payloadB64, sigB64] = token.split('.');
  const tamperedPayload = base64Url(
    JSON.stringify({ id: 'guest_test_1', used: 0, month: '2026-12', iat: 1700000000 })
  );
  assert.equal(verifyGuestQuotaCookie(`${tamperedPayload}.${sigB64}`, key), null);
  assert.equal(verifyGuestQuotaCookie(`${payloadB64}.invalid`, key), null);

  // Run sequential guest quota checks via mock req/res
  const jar: Record<string, string> = {};
  const makeReq = (cookieVal?: string) =>
    ({
      header: () => '',
      cookies: cookieVal ? { [AI_GUEST_COOKIE]: cookieVal } : {},
    }) as unknown as express.Request;
  const makeRes = () =>
    ({
      cookie: (name: string, val: string) => {
        jar[name] = val;
      },
    }) as unknown as express.Response;

  for (let i = 1; i <= MAX_FREE_GUEST_AI_EXTRACTIONS; i++) {
    const res = await checkAndConsumeAiQuota({ req: makeReq(jar[AI_GUEST_COOKIE]), res: makeRes() });
    assert.equal(res.allowed, true);
    if (res.allowed) assert.equal(res.used, i);
  }

  const blocked = await checkAndConsumeAiQuota({ req: makeReq(jar[AI_GUEST_COOKIE]), res: makeRes() });
  assert.equal(blocked.allowed, false);
  if (!blocked.allowed) {
    assert.equal(blocked.status, 401);
    assert.equal(blocked.code, 'guest_limit_reached');
  }
});

test('encryptSessionPayload and decryptSessionPayload enforce AES-256-GCM integrity', () => {
  const key = crypto.randomBytes(32);
  const cipherJson = encryptSessionPayload(JSON.stringify({ quickbooks: { accessToken: 'qb_live_123' } }), key);
  const decrypted = decryptSessionPayload(cipherJson, key);
  assert.equal(decrypted, JSON.stringify({ quickbooks: { accessToken: 'qb_live_123' } }));

  // Wrong key or tampered ciphertext fails cleanly
  assert.equal(decryptSessionPayload(cipherJson, crypto.randomBytes(32)), null);
  const parsed = JSON.parse(cipherJson) as { v: number; iv: string; tag: string; data: string };
  parsed.data = Buffer.from('corrupted-bytes').toString('base64');
  assert.equal(decryptSessionPayload(JSON.stringify(parsed), key), null);
});

test('billing supports Merchant-of-Record hosted URLs and sanitizes unconfigured checkout errors', async () => {
  process.env.DODO_CHECKOUT_URL_GROWTH_MONTHLY = 'https://checkout.dodopayments.com/buy/pdt_test_growth';
  const morUrl = getHostedMorCheckoutUrl({
    tier: 'growth',
    cadence: 'monthly',
    workspaceId: 'org_acme',
    customerEmail: 'cfo@acme.com',
  });
  assert.ok(morUrl?.includes('workspaceId=org_acme'));
  assert.ok(morUrl?.includes('email=cfo%40acme.com'));

  const morSession = await createLiveStripeCheckoutSession({
    tier: 'growth',
    cadence: 'monthly',
    workspaceId: 'org_acme',
    customerEmail: 'cfo@acme.com',
    appOrigin: 'https://ratebook.app',
  });
  assert.equal(morSession.ok, true);
  if (morSession.ok) assert.equal(morSession.provider, 'mor');

  delete process.env.DODO_CHECKOUT_URL_GROWTH_MONTHLY;
  const fallback = await createLiveStripeCheckoutSession({
    tier: 'pro',
    cadence: 'monthly',
    workspaceId: 'org_acme',
    appOrigin: 'https://ratebook.app',
  });
  assert.equal(fallback.ok, false);
  if (!fallback.ok) {
    assert.equal(fallback.error.includes('Settings > Secrets'), false);
    assert.equal(fallback.error.includes('STRIPE_SECRET_KEY'), false);
  }
});
