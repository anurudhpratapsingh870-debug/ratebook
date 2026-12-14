import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampStep,
  computeStepDirection,
  deriveCompareWorkflowStep,
  deriveInvoiceGuardWorkflowStep,
} from './stepperState';

test('clampStep bounds step within [1, totalSteps + 1]', () => {
  assert.equal(clampStep(0, 3), 1);
  assert.equal(clampStep(-5, 3), 1);
  assert.equal(clampStep(2, 3), 2);
  assert.equal(clampStep(4, 3), 4); // completed state
  assert.equal(clampStep(9, 3), 4);
});

test('computeStepDirection returns 1 for forward, -1 for backward, 0 for same', () => {
  assert.equal(computeStepDirection(1, 2), 1);
  assert.equal(computeStepDirection(3, 1), -1);
  assert.equal(computeStepDirection(2, 2), 0);
});

test('deriveCompareWorkflowStep derives current Price Checker phase from uploaded files', () => {
  assert.equal(
    deriveCompareWorkflowStep({ hasOldFile: false, hasNewFile: false, hasDiffResult: false }),
    1
  );
  assert.equal(
    deriveCompareWorkflowStep({ hasOldFile: true, hasNewFile: false, hasDiffResult: false }),
    2
  );
  assert.equal(
    deriveCompareWorkflowStep({ hasOldFile: true, hasNewFile: true, hasDiffResult: true }),
    3
  );
});

test('deriveInvoiceGuardWorkflowStep derives Invoice Guard audit phase accurately', () => {
  assert.equal(
    deriveInvoiceGuardWorkflowStep({
      hasRateCard: false,
      hasInvoiceLines: false,
      hasOvercharges: false,
      hasDisputeLogged: false,
    }),
    1
  );
  assert.equal(
    deriveInvoiceGuardWorkflowStep({
      hasRateCard: true,
      hasInvoiceLines: false,
      hasOvercharges: false,
      hasDisputeLogged: false,
    }),
    2
  );
  assert.equal(
    deriveInvoiceGuardWorkflowStep({
      hasRateCard: true,
      hasInvoiceLines: true,
      hasOvercharges: true,
      hasDisputeLogged: false,
    }),
    3
  );
});
