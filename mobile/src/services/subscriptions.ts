import { api } from './api';

// ---- Backend DTOs ----

interface ApiPlan {
  id: string;
  stripe_price_id: string;
  name: string;
  description: string;
  amount_cents: number;
  currency: string;
  interval: 'monthly' | 'yearly';
  features: string[];
  is_recommended: boolean;
  is_active: boolean;
}

interface ApiSubscription {
  id: string;
  plan: ApiPlan | null;
  status:
    | 'none'
    | 'trialing'
    | 'active'
    | 'past_due'
    | 'canceled'
    | 'incomplete'
    | 'incomplete_expired'
    | 'unpaid';
  is_entitled: boolean;
  started_at: string | null;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  canceled_at: string | null;
}

interface ApiTransaction {
  id: string;
  type: string;
  status: 'paid' | 'failed' | 'refunded' | 'pending' | 'info';
  description: string;
  amount_cents: number;
  currency: string;
  occurred_at: string;
}

// ---- Store-shape types (mirror mobile/src/types/index.ts) ----

export interface ApiPlanDetail {
  id: string; // DB plan id
  stripePriceId: string;
  name: string;
  description: string;
  amountCents: number;
  currency: string;
  interval: 'monthly' | 'yearly';
  features: string[];
  isRecommended: boolean;
}

export interface ApiSubscriptionDetail {
  id: string;
  plan: ApiPlanDetail | null;
  status: ApiSubscription['status'];
  isEntitled: boolean;
  startedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
}

export interface ApiTransactionDetail {
  id: string;
  type: string;
  status: ApiTransaction['status'];
  description: string;
  amountCents: number;
  currency: string;
  occurredAt: string;
}

export interface CheckoutSession {
  sessionId: string;
  url: string;
}

// ---- Mappers ----

function mapPlan(p: ApiPlan): ApiPlanDetail {
  return {
    id: p.id,
    stripePriceId: p.stripe_price_id,
    name: p.name,
    description: p.description,
    amountCents: p.amount_cents,
    currency: p.currency,
    interval: p.interval,
    features: p.features,
    isRecommended: p.is_recommended,
  };
}

function mapSubscription(s: ApiSubscription): ApiSubscriptionDetail {
  return {
    id: s.id,
    plan: s.plan ? mapPlan(s.plan) : null,
    status: s.status,
    isEntitled: s.is_entitled,
    startedAt: s.started_at,
    trialEndsAt: s.trial_ends_at,
    currentPeriodStart: s.current_period_start,
    currentPeriodEnd: s.current_period_end,
    cancelAtPeriodEnd: s.cancel_at_period_end,
    canceledAt: s.canceled_at,
  };
}

function mapTransaction(t: ApiTransaction): ApiTransactionDetail {
  return {
    id: t.id,
    type: t.type,
    status: t.status,
    description: t.description,
    amountCents: t.amount_cents,
    currency: t.currency,
    occurredAt: t.occurred_at,
  };
}

// ---- API calls ----

export async function listPlans(): Promise<ApiPlanDetail[]> {
  const resp = await api.get<ApiPlan[]>('/subscriptions/plans/');
  return resp.data.map(mapPlan);
}

export async function getMySubscription(): Promise<ApiSubscriptionDetail> {
  const resp = await api.get<ApiSubscription>('/subscriptions/me/');
  return mapSubscription(resp.data);
}

export async function createCheckout(opts: {
  planId?: string;
  stripePriceId?: string;
  successUrl?: string;
  cancelUrl?: string;
  trialDays?: number;
  // Phase 3 B6: when true, the backend resolves
  // settings.STRIPE_PRICE_ID_TRIAL_FEE and adds the $1 one-time line
  // item alongside the recurring price. The Phase 3 setup-flow
  // payment screen sets this to true; legacy callers leave it false.
  withTrialFee?: boolean;
}): Promise<CheckoutSession> {
  const body: Record<string, unknown> = {};
  if (opts.planId) body.plan_id = opts.planId;
  if (opts.stripePriceId) body.stripe_price_id = opts.stripePriceId;
  if (opts.successUrl) body.success_url = opts.successUrl;
  if (opts.cancelUrl) body.cancel_url = opts.cancelUrl;
  if (opts.trialDays != null) body.trial_days = opts.trialDays;
  if (opts.withTrialFee) body.with_trial_fee = true;

  const resp = await api.post<{ session_id: string; url: string }>(
    '/subscriptions/checkout/',
    body
  );
  return { sessionId: resp.data.session_id, url: resp.data.url };
}

export async function cancelSubscription(): Promise<ApiSubscriptionDetail> {
  const resp = await api.post<ApiSubscription>('/subscriptions/cancel/');
  return mapSubscription(resp.data);
}

export async function resumeSubscription(): Promise<ApiSubscriptionDetail> {
  const resp = await api.post<ApiSubscription>('/subscriptions/resume/');
  return mapSubscription(resp.data);
}

// In-place monthly→annual upgrade on the EXISTING Stripe subscription
// (never a new checkout — the backend modifies the live sub with an
// immediate, prorated price swap; upgrade-only is enforced server-side).
export async function switchPlan(opts: { planId: string }): Promise<ApiSubscriptionDetail> {
  const resp = await api.post<ApiSubscription>('/subscriptions/switch-plan/', {
    plan_id: opts.planId,
  });
  return mapSubscription(resp.data);
}

export async function listTransactions(): Promise<ApiTransactionDetail[]> {
  const resp = await api.get<ApiTransaction[]>('/subscriptions/transactions/');
  return resp.data.map(mapTransaction);
}
