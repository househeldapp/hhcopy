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
  // Server-resolved billing interval (live Stripe price → plan FK → '').
  // Authoritative — never re-derive this from `plan.interval`, which is
  // NULL on rows hit by the 2026-07-21 annual price-id churn.
  billing_interval: 'monthly' | 'yearly' | '';
  pending_plan: ApiPlan | null;
  pending_plan_effective_at: string | null;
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
  // ★ True only when a real Stripe subscription backs the row. False for the
  // seeded demo household, whose billing actions can only fail — the client
  // must render text, never an actionable control. Never the Stripe id itself.
  is_billing_managed: boolean;
  provider: 'stripe' | 'apple';
  consent_recorded: boolean;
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
  billingInterval: ApiSubscription['billing_interval'];
  pendingPlan: ApiPlanDetail | null;
  pendingPlanEffectiveAt: string | null;
  status: ApiSubscription['status'];
  isEntitled: boolean;
  isBillingManaged: boolean;
  // ★ Server-side: has the $1 parental-consent charge settled? Drives the
  // (setup)/payment `consented` state, which must never be inferred locally.
  // ★ 'apple' means our billing endpoints will RAISE — Apple owns the
  // subscription. Screens must render an Apple deep link, not a control.
  provider: 'stripe' | 'apple';
  consentRecorded: boolean;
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
  /**
   * Android link-out only: a short-lived code standing in for `url` so Play's
   * user-choice screen can display our host. Null whenever it was not
   * requested (iOS, web) or the backend predates the field.
   */
  handoffCode?: string | null;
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
    billingInterval: s.billing_interval ?? '',
    pendingPlan: s.pending_plan ? mapPlan(s.pending_plan) : null,
    pendingPlanEffectiveAt: s.pending_plan_effective_at ?? null,
    status: s.status,
    isEntitled: s.is_entitled,
    // Fail CLOSED: an older backend or partial payload yields false, which
    // renders explanatory text instead of a control that could only error.
    isBillingManaged: s.is_billing_managed ?? false,
    provider: s.provider ?? 'stripe',
    consentRecorded: s.consent_recorded ?? false,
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
  // ★ Android only. Asks the backend to mint a short-lived code standing in
  // for the Stripe URL, so Play's user-choice screen can show OUR host. An
  // older backend simply ignores the field and returns no code, which the
  // caller degrades past — see openExternalCheckout.
  withHandoff?: boolean;
}): Promise<CheckoutSession> {
  const body: Record<string, unknown> = {};
  if (opts.planId) body.plan_id = opts.planId;
  if (opts.stripePriceId) body.stripe_price_id = opts.stripePriceId;
  if (opts.successUrl) body.success_url = opts.successUrl;
  if (opts.cancelUrl) body.cancel_url = opts.cancelUrl;
  if (opts.trialDays != null) body.trial_days = opts.trialDays;
  if (opts.withTrialFee) body.with_trial_fee = true;
  if (opts.withHandoff) body.with_handoff = true;

  const resp = await api.post<{ session_id: string; url: string; handoff_code?: string }>(
    '/subscriptions/checkout/',
    body
  );
  return {
    sessionId: resp.data.session_id,
    url: resp.data.url,
    handoffCode: resp.data.handoff_code ?? null,
  };
}

export async function cancelSubscription(): Promise<ApiSubscriptionDetail> {
  const resp = await api.post<ApiSubscription>('/subscriptions/cancel/');
  return mapSubscription(resp.data);
}

export async function resumeSubscription(): Promise<ApiSubscriptionDetail> {
  const resp = await api.post<ApiSubscription>('/subscriptions/resume/');
  return mapSubscription(resp.data);
}

// Plan change on the EXISTING Stripe subscription — never a new checkout.
// The DIRECTION decides the mechanism, and the backend owns that decision:
// monthly→annual applies immediately (prorated), annual→monthly is scheduled
// for period end (a Stripe SubscriptionSchedule — nothing charged today).
// A scheduled downgrade comes back on `pendingPlan`/`pendingPlanEffectiveAt`.
export async function switchPlan(opts: { planId: string }): Promise<ApiSubscriptionDetail> {
  const resp = await api.post<ApiSubscription>('/subscriptions/switch-plan/', {
    plan_id: opts.planId,
  });
  return mapSubscription(resp.data);
}

// Undo a scheduled (not yet effective) plan change — "Keep Annual". Releases
// the Stripe schedule; the subscription is left exactly as it is.
export async function cancelPlanChange(): Promise<ApiSubscriptionDetail> {
  const resp = await api.post<ApiSubscription>('/subscriptions/cancel-plan-change/');
  return mapSubscription(resp.data);
}

export async function listTransactions(): Promise<ApiTransactionDetail[]> {
  const resp = await api.get<ApiTransaction[]>('/subscriptions/transactions/');
  return resp.data.map(mapTransaction);
}

// ---------------------------------------------------------------------------
// Apple StoreKit (design a1, item 5)
// ---------------------------------------------------------------------------

/**
 * Mint-or-return this household's StoreKit `appAccountToken`.
 *
 * ★ POST because the first call is a write. Idempotent thereafter, which is why
 * the client asks before every purchase rather than caching it — a cached token
 * could outlive the household it identifies.
 */
export async function fetchAppleAccountToken(): Promise<{ appAccountToken: string }> {
  const resp = await api.post<{ appAccountToken: string }>('/subscriptions/apple/account-token/');
  return resp.data;
}

/**
 * Report a client-side StoreKit failure to the server.
 *
 * ★ D17 / Submission Gate 2. `services/telemetry` is a NO-OP SHIM —
 * `@sentry/react-native` was removed for the 3.1.1 / 1.3 resubmission, so
 * `captureException` goes nowhere and there is no mobile crash visibility at
 * all. Rejection 7 is what that costs: the reviewer's purchase failed twice and
 * the only trace anywhere was two `account-token` 200s and an absence.
 *
 * So this is not "nice telemetry", it is the ONLY production diagnostic for the
 * purchase path. Without it round eight is as blind as round seven.
 *
 * ★ Fire-and-forget by contract: it must never throw, never block a purchase,
 * and never change control flow. A reporting call that can break the thing it
 * reports on is worse than no reporting. It is also expected to 404 until the
 * PR2 endpoint ships — which is exactly why the catch is unconditional.
 *
 * ★ No PII: a StoreKit error code/message, a device model and an OS version.
 * No tokens, no emails, no child data. (COPPA — CLAUDE.md security.)
 */
export async function reportAppleClientError(payload: {
  code?: string;
  message?: string;
  stage: string;
  /** The product being purchased when it failed. Null where there is no plan
   *  in scope (the error listener fires outside a specific request). */
  sku?: string | null;
  /** Apple storefront country code. With `sku`, this is what makes an empty
   *  `fetchProducts` diagnosable instead of merely recorded. */
  storefront?: string | null;
  deviceModel?: string | null;
  osVersion?: string | null;
  interfaceIdiom?: string | null;
}): Promise<void> {
  try {
    await api.post('/subscriptions/apple/client-error/', payload);
  } catch {
    // Deliberately swallowed — see the contract above.
  }
}

/**
 * Hand a signed StoreKit transaction to the server for verification.
 *
 * ★ The signed JWS is the ONLY thing sent. Not a product id, not a boolean, not
 * "I am subscribed" — the server verifies the signature against Apple's roots
 * and derives everything from the payload. A device-local entitlement read may
 * trigger this call; it may never substitute for it.
 *
 * Returns the SERVER's subscription state, which is the only state the app may
 * act on.
 */
export async function syncAppleTransaction(
  signedTransaction: string
): Promise<ApiSubscriptionDetail> {
  const resp = await api.post<ApiSubscription>('/subscriptions/apple/sync/', {
    signedTransaction,
  });
  return mapSubscription(resp.data);
}
