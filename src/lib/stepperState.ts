export interface StepNavigationInput {
  currentStep: number;
  totalSteps: number;
}

export function clampStep(step: number, totalSteps: number): number {
  if (totalSteps <= 0) return 1;
  if (!Number.isFinite(step)) return 1;
  return Math.max(1, Math.min(totalSteps + 1, Math.round(step)));
}

export function computeStepDirection(previousStep: number, nextStep: number): number {
  if (nextStep === previousStep) return 0;
  return nextStep > previousStep ? 1 : -1;
}

export function deriveCompareWorkflowStep(params: {
  hasOldFile: boolean;
  hasNewFile: boolean;
  hasDiffResult: boolean;
}): number {
  if (params.hasOldFile && params.hasNewFile && params.hasDiffResult) return 3;
  if (params.hasOldFile && !params.hasNewFile) return 2;
  if (!params.hasOldFile && params.hasNewFile) return 1;
  return 1;
}

export function deriveInvoiceGuardWorkflowStep(params: {
  hasRateCard: boolean;
  hasInvoiceLines: boolean;
  hasOvercharges: boolean;
  hasDisputeLogged: boolean;
}): number {
  if (!params.hasRateCard) return 1;
  if (!params.hasInvoiceLines) return 2;
  if (params.hasDisputeLogged || params.hasOvercharges) return 3;
  return 3;
}
