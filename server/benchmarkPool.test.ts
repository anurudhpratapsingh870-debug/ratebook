import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MIN_COHORT_BUYERS } from '../src/lib/benchmarkEngine';
import {
  contributeToBenchmarkPool,
  hashContributorId,
  purgeFromBenchmarkPool,
  queryAggregatedPeerBenchmarks,
} from './benchmarkPool';
import { getVerifiedBillingEvent, recordVerifiedBillingEvent } from './billing';

test('hashContributorId deterministically hashes UIDs without storing raw identity', () => {
  const key = crypto.randomBytes(32);
  const hashA = hashContributorId('uid_alice_123', key);
  const hashB = hashContributorId('uid_alice_123', key);
  const hashBob = hashContributorId('uid_bob_456', key);

  assert.equal(hashA, hashB);
  assert.notEqual(hashA, hashBob);
  assert.equal(hashA.includes('alice'), false);
  assert.equal(hashA.length, 32);
});

test('server benchmark pool hides percentiles below 25 buyers and unlocks at >= 25 contributors', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rb-bm-'));
  const storeFile = path.join(tmpDir, 'pool.json');
  const key = crypto.randomBytes(32);

  try {
    // Contribute 24 distinct buyers + 1 duplicate from buyer 0 (still only 24 distinct buyers)
    for (let i = 0; i < MIN_COHORT_BUYERS - 1; i++) {
      await contributeToBenchmarkPool({
        contributorHash: hashContributorId(`buyer_${i}`, key),
        vertical: 'foodservice',
        region: 'us_northeast',
        items: [
          {
            distributorName: 'Sysco Foodservice',
            canonicalSkuKey: 'OLIVEOIL4L',
            normalizedUnit: 'l',
            effectiveUnitPriceUsd: 10 + i * 0.25,
            observedMonth: '2026-12',
          },
        ],
        storeFile,
      });
    }

    // Duplicate contribution by buyer_0 must NOT push cohort to 25
    await contributeToBenchmarkPool({
      contributorHash: hashContributorId('buyer_0', key),
      vertical: 'foodservice',
      region: 'us_northeast',
      items: [
        {
          distributorName: 'Sysco Foodservice',
          canonicalSkuKey: 'OLIVEOIL4L',
          normalizedUnit: 'l',
          effectiveUnitPriceUsd: 9.5,
          observedMonth: '2026-12',
        },
      ],
      storeFile,
    });

    const lockedResult = await queryAggregatedPeerBenchmarks({
      contributorHash: hashContributorId('buyer_query', key),
      vertical: 'foodservice',
      region: 'us_northeast',
      vendorName: 'Sysco Foodservice',
      skus: [
        {
          normalizedSku: 'OLIVEOIL4L',
          rawSku: 'OLIVE-OIL-4L',
          name: 'Extra Virgin Olive Oil',
          normalizedUnit: 'l',
          userUnitPriceUsd: 15.0,
          monthlyQty: 40,
        },
      ],
      storeFile,
    });

    assert.equal(lockedResult.cohortUnlocked, false);
    assert.equal(lockedResult.distinctContributors, MIN_COHORT_BUYERS - 1);
    assert.equal(lockedResult.rows[0]?.cohortMode, 'cohort_building');
    assert.equal(lockedResult.rows[0]?.p25UnitPriceUsd, null);
    assert.equal(lockedResult.rows[0]?.medianUnitPriceUsd, null);
    assert.equal(lockedResult.rows[0]?.p75UnitPriceUsd, null);

    // Add 25th distinct contributor -> unlocks percentiles cleanly
    const buyer25Hash = hashContributorId('buyer_25th', key);
    await contributeToBenchmarkPool({
      contributorHash: buyer25Hash,
      vertical: 'foodservice',
      region: 'us_northeast',
      items: [
        {
          distributorName: 'Sysco Foodservice',
          canonicalSkuKey: 'OLIVEOIL4L',
          normalizedUnit: 'l',
          effectiveUnitPriceUsd: 16.0,
          observedMonth: '2026-12',
        },
      ],
      storeFile,
    });

    const unlockedResult = await queryAggregatedPeerBenchmarks({
      contributorHash: hashContributorId('buyer_query', key),
      vertical: 'foodservice',
      region: 'us_northeast',
      vendorName: 'Sysco Foodservice',
      skus: [
        {
          normalizedSku: 'OLIVEOIL4L',
          rawSku: 'OLIVE-OIL-4L',
          name: 'Extra Virgin Olive Oil',
          normalizedUnit: 'l',
          userUnitPriceUsd: 15.0,
          monthlyQty: 40,
        },
      ],
      storeFile,
    });

    assert.equal(unlockedResult.cohortUnlocked, true);
    assert.equal(unlockedResult.distinctContributors, MIN_COHORT_BUYERS);
    assert.equal(unlockedResult.rows[0]?.cohortMode, 'live_pool');
    assert.ok(unlockedResult.rows[0]?.p25UnitPriceUsd !== null);
    assert.ok(unlockedResult.rows[0]?.medianUnitPriceUsd !== null);
    assert.ok(unlockedResult.rows[0]?.estimatedAnnualUpsideUsd > 0);

    // Purge 25th contributor -> re-locks cohort immediately
    const purged = await purgeFromBenchmarkPool(buyer25Hash, storeFile);
    assert.equal(purged.purgedCount, 1);

    const relockedResult = await queryAggregatedPeerBenchmarks({
      contributorHash: hashContributorId('buyer_query', key),
      vertical: 'foodservice',
      region: 'us_northeast',
      vendorName: 'Sysco Foodservice',
      skus: [
        {
          normalizedSku: 'OLIVEOIL4L',
          rawSku: 'OLIVE-OIL-4L',
          name: 'Extra Virgin Olive Oil',
          normalizedUnit: 'l',
          userUnitPriceUsd: 15.0,
          monthlyQty: 40,
        },
      ],
      storeFile,
    });

    assert.equal(relockedResult.cohortUnlocked, false);
    assert.equal(relockedResult.rows[0]?.p25UnitPriceUsd, null);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('billing verified webhook events persist to disk cleanly', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rb-bill-'));
  const storeFile = path.join(tmpDir, 'billing.json');
  try {
    recordVerifiedBillingEvent(
      {
        id: 'evt_test_1',
        type: 'checkout.session.completed',
        workspaceId: 'org_persist_test',
        tier: 'growth',
        cadence: 'annual',
        stripeCustomerId: 'cus_test_abc',
        status: 'active',
        receivedAt: '2026-12-13T12:00:00.000Z',
      },
      storeFile
    );

    const raw = JSON.parse(await fs.readFile(storeFile, 'utf8')) as Record<string, { tier?: string }>;
    assert.equal(raw.org_persist_test?.tier, 'growth');
    const fetched = getVerifiedBillingEvent('org_persist_test', storeFile);
    assert.equal(fetched?.tier, 'growth');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
