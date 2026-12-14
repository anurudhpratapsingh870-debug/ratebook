import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPrivateIp,
  signWebhookPayload,
  validateOutboundWebhookUrl,
} from './outboundWebhook.ts';
import {
  consumeOAuthState,
  createOAuthState,
  normalizeShopifyDomain,
} from './oauthHelpers.ts';
import {
  generateUniqueGuestAlias,
  isLegacySharedAlias,
  LEGACY_SHARED_INBOUND_ALIAS,
} from '../src/lib/liveIntegrations.ts';

test('SSRF validator blocks insecure protocols, localhost, private IPs, and metadata hosts', () => {
  const blockedUrls = [
    '',
    'http://hooks.zapier.com/hooks/catch/123/abc',
    'https://localhost/webhook',
    'https://sub.localhost/webhook',
    'https://127.0.0.1/webhook',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.1/internal',
    'https://192.168.1.10/hook',
    'https://172.16.0.5/hook',
    'https://[::1]/hook',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://service.internal/webhook',
    'https://user:pass@hooks.zapier.com/hooks/catch/123/abc',
  ];

  for (const url of blockedUrls) {
    const res = validateOutboundWebhookUrl(url);
    assert.equal(res.ok, false, `Expected "${url}" to be blocked`);
  }
});

test('SSRF validator allows valid public HTTPS webhook URLs', () => {
  const allowedUrls = [
    'https://hooks.zapier.com/hooks/catch/123456/abcdef/',
    'https://hook.us1.make.com/abc123def456',
    'https://automation.company.com/webhooks/ratebook',
  ];

  for (const url of allowedUrls) {
    const res = validateOutboundWebhookUrl(url);
    assert.equal(res.ok, true, `Expected "${url}" to be allowed`);
  }
});

test('isPrivateIp catches IPv4, IPv6, and IPv4-mapped IPv6 internal ranges', () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.25.0.1'), true);
  assert.equal(isPrivateIp('172.20.1.5'), true);
  assert.equal(isPrivateIp('192.168.0.1'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('fc00::1'), true);
  assert.equal(isPrivateIp('fe80::1'), true);
  assert.equal(isPrivateIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIp('::ffff:169.254.169.254'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
  assert.equal(isPrivateIp('1.1.1.1'), false);
});

test('signWebhookPayload produces deterministic sha256 HMAC signature', () => {
  const sig1 = signWebhookPayload('{"event":"ratebook.test"}', 'whsec_test_secret');
  const sig2 = signWebhookPayload('{"event":"ratebook.test"}', 'whsec_test_secret');
  const sigDifferent = signWebhookPayload('{"event":"ratebook.test"}', 'whsec_other_secret');

  assert.match(sig1, /^sha256=[a-f0-9]{64}$/);
  assert.equal(sig1, sig2);
  assert.notEqual(sig1, sigDifferent);
});

test('guest inbound alias generator isolates sessions from legacy shared auditbuyer alias', () => {
  assert.equal(isLegacySharedAlias(LEGACY_SHARED_INBOUND_ALIAS), true);
  assert.equal(isLegacySharedAlias(''), true);

  const a1 = generateUniqueGuestAlias();
  const a2 = generateUniqueGuestAlias();
  assert.match(a1, /^audit\+ws_[a-f0-9]{8}@inbound\.ratebook\.app$/);
  assert.equal(isLegacySharedAlias(a1), false);
  assert.notEqual(a1, LEGACY_SHARED_INBOUND_ALIAS);
  assert.notEqual(a1, a2);
});

test('OAuth state enforces browser nonce match and single-use replay protection', () => {
  const nonce = 'nonce_abc1234567890';
  const state = createOAuthState('quickbooks', nonce);

  // Wrong nonce must fail and consume state
  const state2 = createOAuthState('xero', nonce);
  assert.equal(consumeOAuthState(state2, 'wrong_nonce'), null);
  // Replay after failed attempt must also fail
  assert.equal(consumeOAuthState(state2, nonce), null);

  // Matching nonce succeeds once
  const valid = consumeOAuthState(state, nonce);
  assert.ok(valid);
  assert.equal(valid.provider, 'quickbooks');

  // Replay of valid state must fail
  assert.equal(consumeOAuthState(state, nonce), null);
});

test('normalizeShopifyDomain enforces strict .myshopify.com shop hostnames', () => {
  assert.equal(normalizeShopifyDomain('acme-coffee'), 'acme-coffee.myshopify.com');
  assert.equal(normalizeShopifyDomain('https://acme-coffee.myshopify.com/admin'), 'acme-coffee.myshopify.com');
  assert.equal(normalizeShopifyDomain('evil.com/foo'), null);
  assert.equal(normalizeShopifyDomain(''), null);
});
