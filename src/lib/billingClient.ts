import type { BillingCadence, PlanTierId } from './billingPlans';

export interface BillingStatusResponse {
  morConfigured?: boolean;
  stripeConfigured: boolean;
  webhookSecretConfigured: boolean;
  missingEnvVars: string[];
  webhookUrls: {
    active: string;
    development: string;
    shared: string;
  };
}

export interface CheckoutSessionResult {
  ok: boolean;
  mode: 'stripe_live' | 'mor_live' | 'setup_required' | 'error';
  url?: string;
  error?: string;
  missingEnvVars?: string[];
  webhookUrls?: {
    active: string;
    development: string;
    shared: string;
  };
}

export async function fetchBillingStatus(): Promise<BillingStatusResponse> {
  const resp = await fetch('/api/billing/status', { credentials: 'include' });
  if (!resp.ok) {
    throw new Error('Could not check billing configuration.');
  }
  return (await resp.json()) as BillingStatusResponse;
}

export async function startStripeCheckout(params: {
  tier: Exclude<PlanTierId, 'free'>;
  cadence: BillingCadence;
  workspaceId: string;
  customerEmail?: string;
}): Promise<CheckoutSessionResult> {
  const resp = await fetch('/api/billing/checkout', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await resp.json()) as CheckoutSessionResult;
  return data;
}

export async function openStripeCustomerPortal(params: {
  stripeCustomerId: string;
}): Promise<{ ok: boolean; url?: string; error?: string }> {
  const resp = await fetch('/api/billing/portal', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return (await resp.json()) as { ok: boolean; url?: string; error?: string };
}
