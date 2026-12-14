import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePlanEntitlements,
  getAnnualSavingsUsd,
  getEffectiveMonthlyPrice,
} from './billingPlans';

test('annual billing saves ~20% on paid tiers and $0 on Free', () => {
  assert.equal(getEffectiveMonthlyPrice('free', 'monthly'), 0);
  assert.equal(getEffectiveMonthlyPrice('free', 'annual'), 0);
  assert.equal(getAnnualSavingsUsd('free'), 0);

  assert.equal(getEffectiveMonthlyPrice('pro', 'monthly'), 249);
  assert.equal(getEffectiveMonthlyPrice('pro', 'annual'), 199);
  assert.equal(getAnnualSavingsUsd('pro'), 600);

  assert.equal(getEffectiveMonthlyPrice('growth', 'monthly'), 499);
  assert.equal(getEffectiveMonthlyPrice('growth', 'annual'), 399);
  assert.equal(getEffectiveMonthlyPrice('team', 'monthly'), 799);
  assert.equal(getEffectiveMonthlyPrice('team', 'annual'), 639);
});

test('evaluatePlanEntitlements flags approaching and exceeded limits and recommends next tier', () => {
  const freeExceeded = evaluatePlanEntitlements({
    tier: 'free',
    vendorCount: 3,
    monthlyAiExtractions: 4,
    seatCount: 1,
  });
  assert.equal(freeExceeded.hasLimitAlert, true);
  assert.equal(freeExceeded.recommendedUpgradeTier, 'pro');
  assert.equal(freeExceeded.meters.find((m) => m.id === 'vendors')?.status, 'exceeded');
  assert.equal(freeExceeded.meters.find((m) => m.id === 'ai_extractions')?.status, 'approaching');

  const teamHealthy = evaluatePlanEntitlements({
    tier: 'team',
    vendorCount: 42,
    monthlyAiExtractions: 120,
    seatCount: 6,
  });
  assert.equal(teamHealthy.hasLimitAlert, false);
  assert.equal(teamHealthy.recommendedUpgradeTier, null);
  assert.equal(teamHealthy.meters.find((m) => m.id === 'vendors')?.limit, null);
});
