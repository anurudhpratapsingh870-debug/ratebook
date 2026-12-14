import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuditLogCsv,
  canApproveSpecificDispute,
  canPerformAction,
  doesDisputeRequireApproval,
} from './teamGovernance';

test('RBAC permission matrix enforces role boundaries accurately', () => {
  assert.equal(canPerformAction('owner', 'manage_billing'), true);
  assert.equal(canPerformAction('owner', 'manage_team'), true);
  assert.equal(canPerformAction('owner', 'approve_dispute'), true);

  assert.equal(canPerformAction('approver', 'approve_dispute'), true);
  assert.equal(canPerformAction('approver', 'manage_billing'), false);
  assert.equal(canPerformAction('approver', 'edit_catalogs'), false);

  assert.equal(canPerformAction('buyer', 'edit_catalogs'), true);
  assert.equal(canPerformAction('buyer', 'log_dispute'), true);
  assert.equal(canPerformAction('buyer', 'approve_dispute'), false);

  assert.equal(canPerformAction('viewer', 'export_data'), true);
  assert.equal(canPerformAction('viewer', 'edit_catalogs'), false);
  assert.equal(canPerformAction('viewer', 'log_dispute'), false);
});

test('approval policy threshold gates high-value and shrinkflation claims for Buyers', () => {
  const policy = {
    approvalThresholdAmount: 1000,
    requireApprovalOnShrinkflation: true,
  };

  // Below threshold standard price hike -> buyer can self-approve
  assert.equal(
    doesDisputeRequireApproval({ claimedAmount: 350, type: 'price_hike' }, policy),
    false
  );
  assert.equal(
    canApproveSpecificDispute('buyer', { claimedAmount: 350, type: 'price_hike' }, policy).allowed,
    true
  );

  // Above threshold -> blocked for buyer, allowed for approver/owner
  assert.equal(
    canApproveSpecificDispute('buyer', { claimedAmount: 1500, type: 'invoice_overcharge' }, policy)
      .allowed,
    false
  );
  assert.equal(
    canApproveSpecificDispute(
      'approver',
      { claimedAmount: 1500, type: 'invoice_overcharge' },
      policy
    ).allowed,
    true
  );

  // Shrinkflation below dollar threshold -> still gated for buyer when policy enabled
  assert.equal(
    canApproveSpecificDispute('buyer', { claimedAmount: 200, type: 'shrinkflation' }, policy)
      .allowed,
    false
  );

  // Viewer is always blocked
  assert.equal(
    canApproveSpecificDispute('viewer', { claimedAmount: 10, type: 'price_hike' }, policy).allowed,
    false
  );
});

test('buildAuditLogCsv sanitizes formula injection prefixes', () => {
  const csv = buildAuditLogCsv([
    {
      id: 'log_1',
      actorEmail: 'owner@acme.com',
      actorName: 'Alex',
      actorRole: 'owner',
      action: 'dispute_approved',
      targetLabel: '=CMD|calc',
      detail: '+SUM(A1:A2)',
      createdAtIso: '2026-10-12T10:00:00Z',
    },
  ]);
  assert.ok(csv.includes("\"'=CMD|calc\""));
  assert.ok(csv.includes("\"'+SUM(A1:A2)\""));
});
