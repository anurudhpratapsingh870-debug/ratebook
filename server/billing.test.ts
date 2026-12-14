import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBillingCadence,
  isPaidTierId,
  signStripeWebhookPayload,
  verifyStripeWebhookSignature,
} from './billing';

test('verifyStripeWebhookSignature accepts valid HMAC-SHA256 signature within tolerance', () => {
  const secret = 'whsec_test_ratebook_123456';
  const payload = JSON.stringify({
    id: 'evt_test_1',
    type: 'checkout.session.completed',
    data: { object: { client_reference_id: 'org_abc' } },
  });
  const nowSec = 1_750_000_000;
  const header = signStripeWebhookPayload(payload, secret, nowSec - 15);

  const result = verifyStripeWebhookSignature({
    rawBody: payload,
    signatureHeader: header,
    webhookSecret: secret,
    nowSec,
  });
  assert.equal(result.valid, true);
  assert.equal(result.timestamp, nowSec - 15);
});

test('verifyStripeWebhookSignature rejects tampered body, wrong secret, and expired timestamp', () => {
  const secret = 'whsec_test_ratebook_123456';
  const payload = JSON.stringify({ id: 'evt_test_2', type: 'customer.subscription.deleted' });
  const nowSec = 1_750_000_000;
  const validHeader = signStripeWebhookPayload(payload, secret, nowSec);

  // Tampered payload
  const tampered = verifyStripeWebhookSignature({
    rawBody: payload + ' ',
    signatureHeader: validHeader,
    webhookSecret: secret,
    nowSec,
  });
  assert.equal(tampered.valid, false);

  // Wrong secret
  const wrongSecret = verifyStripeWebhookSignature({
    rawBody: payload,
    signatureHeader: validHeader,
    webhookSecret: 'whsec_wrong_secret',
    nowSec,
  });
  assert.equal(wrongSecret.valid, false);

  // Expired timestamp (> 300s)
  const oldHeader = signStripeWebhookPayload(payload, secret, nowSec - 600);
  const expired = verifyStripeWebhookSignature({
    rawBody: payload,
    signatureHeader: oldHeader,
    webhookSecret: secret,
    nowSec,
  });
  assert.equal(expired.valid, false);
});

test('tier and cadence guards strictly allowlist paid plans', () => {
  assert.equal(isPaidTierId('pro'), true);
  assert.equal(isPaidTierId('growth'), true);
  assert.equal(isPaidTierId('team'), true);
  assert.equal(isPaidTierId('free'), false);
  assert.equal(isPaidTierId('enterprise'), false);

  assert.equal(isBillingCadence('monthly'), true);
  assert.equal(isBillingCadence('annual'), true);
  assert.equal(isBillingCadence('weekly'), false);
});
