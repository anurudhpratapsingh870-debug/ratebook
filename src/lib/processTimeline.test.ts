import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDisputeTimelineItems,
  buildInvoiceAuditTimelineItems,
  computeTimelineSummary,
  deriveInitialsAvatarData,
  DUAL_SIGNOFF_INSERT_ROW,
  LANDING_TRUST_WORKFLOWS,
} from './processTimeline';

test('deriveInitialsAvatarData extracts clean initials and deterministic palette', () => {
  const sysco = deriveInitialsAvatarData('Sysco Midwest');
  assert.equal(sysco.initials, 'SM');
  assert.ok(sysco.bgHex.startsWith('#'));
  assert.ok(sysco.textHex.startsWith('#'));

  const syscoRepeat = deriveInitialsAvatarData('Sysco Midwest');
  assert.deepEqual(sysco, syscoRepeat);

  const single = deriveInitialsAvatarData('Acme');
  assert.equal(single.initials, 'AC');

  const fallback = deriveInitialsAvatarData('   ');
  assert.equal(fallback.initials, 'RB');
});

test('computeTimelineSummary accurately tallies done, live, pending states and dynamic row insertion', () => {
  const base = LANDING_TRUST_WORKFLOWS[0].items;
  const summary = computeTimelineSummary(base);
  assert.equal(summary.total, 4);
  assert.equal(summary.doneCount, 2);
  assert.equal(summary.liveCount, 1);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.progressPct, 50);
  assert.equal(summary.statusLabel, 'Active · AP Controller Threshold Review');

  // Insert an extra row dynamically without recomputing parent positions
  const withInserted = [base[0], base[1], DUAL_SIGNOFF_INSERT_ROW, base[2], base[3]];
  const updatedSummary = computeTimelineSummary(withInserted);
  assert.equal(updatedSummary.total, 5);
  assert.equal(updatedSummary.doneCount, 2);
  assert.equal(updatedSummary.liveCount, 2);
  assert.equal(updatedSummary.progressPct, 40);
});

test('buildDisputeTimelineItems maps dispute lifecycle & QBO credit into deterministic steps', () => {
  const openItems = buildDisputeTimelineItems(
    {
      status: 'countered',
      approvalStatus: 'pending',
      claimedAmount: 1200,
      recoveredAmount: 0,
      updatedAtIso: '2026-10-18',
    },
    true
  );
  assert.equal(openItems[0].state, 'done');
  assert.equal(openItems[1].state, 'done');
  assert.equal(openItems[2].state, 'live');
  assert.equal(openItems[3].state, 'pending');

  const settledItems = buildDisputeTimelineItems(
    {
      status: 'resolved',
      approvalStatus: 'approved',
      claimedAmount: 1200,
      recoveredAmount: 1200,
      qboVendorCreditId: 'VC-901',
      updatedAtIso: '2026-10-19',
    },
    true
  );
  assert.equal(
    settledItems.every((item) => item.state === 'done'),
    true
  );
});

test('buildInvoiceAuditTimelineItems tracks rate card, line math, variance, and credit step', () => {
  const activeOvercharge = buildInvoiceAuditTimelineItems({
    hasRateCard: true,
    rateCardLabel: 'Q3 Baseline',
    vendorName: 'NorthStar Foods',
    invoiceNumber: 'INV-8841',
    lineCount: 6,
    overchargeTotal: 354.5,
    formattedOvercharge: '$354.50',
    hasDisputeOrMemo: false,
  });
  assert.equal(activeOvercharge[0].state, 'done');
  assert.equal(activeOvercharge[1].state, 'done');
  assert.equal(activeOvercharge[2].state, 'live');
  assert.equal(activeOvercharge[3].state, 'pending');
});
