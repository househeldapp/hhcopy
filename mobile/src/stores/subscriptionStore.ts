import { create } from 'zustand';
import { captureException } from '../services/telemetry';
import { Subscription, SubscriptionPlan, Transaction, BillingCycle } from '../types';
import * as subscriptionsService from '../services/subscriptions';
import { useEntitlementStore } from './entitlementStore';

interface SubscriptionState {
  subscription: Subscription | null;
  plans: SubscriptionPlan[];
  transactions: Transaction[];
  loading: boolean;
  // D3 (recon Class 4): first-successful-load marker + load-failure state,
  // so screens can distinguish fetching / loaded-empty / failed.
  loaded: boolean;
  error: string | null;
  stripePriceIdByPlanId: Record<string, string>;

  load: () => Promise<void>;
  createCheckout: (
    planId: string,
    opts?: {
      successUrl?: string;
      cancelUrl?: string;
      trialDays?: number;
      withTrialFee?: boolean;
      withHandoff?: boolean;
    }
  ) => Promise<{ url: string; sessionId: string; handoffCode: string | null }>;
  cancelSubscription: () => Promise<void>;
  // Un-cancel a pending-cancel sub (cancel_at_period_end) via the existing
  // POST /subscriptions/resume/ — never a new checkout, so no second
  // Stripe subscription can be stacked.
  resumeSubscription: () => Promise<void>;
  // Plan change via POST /subscriptions/switch-plan/, either direction —
  // never a new checkout, so no second Stripe subscription can be stacked.
  // Monthly→annual is an immediate prorated price swap; annual→monthly is
  // scheduled for period end and comes back as a pending change.
  switchPlan: (planId: string) => Promise<void>;
  // Undo a scheduled-but-not-yet-effective plan change ("Keep Annual").
  cancelPlanChange: () => Promise<void>;
  resubscribe: (
    planId: string,
    billingCycle: BillingCycle,
    opts?: { successUrl?: string; cancelUrl?: string; withHandoff?: boolean }
  ) => Promise<{ url: string; sessionId: string; handoffCode: string | null }>;
  getDaysRemaining: () => number;
  // Trial length in days, derived from the subscription's own dates
  // (startedAt → trialEndsAt) so the UI can never disagree with the
  // server-owned trial policy (apps/subscriptions/views.py hardcodes 7).
  getTrialLengthDays: () => number;
  getActivePlan: () => SubscriptionPlan | null;
  // Apply the SERVER's answer after an Apple transaction has been verified.
  // ★ Takes the server's subscription payload — never a client-side belief.
  applyServerSubscription: (apiSub: subscriptionsService.ApiSubscriptionDetail) => void;
  // Poll MySubscription until is_entitled flips true (or timeout elapses).
  // Used by the subscribe.tsx "Activating…" handoff after Stripe redirects
  // back: the webhook lands asynchronously, so the local mirror may briefly
  // still show status=none even when payment succeeded.
  pollUntilEntitled: (opts?: { timeoutMs?: number; intervalMs?: number }) => Promise<boolean>;
}

// ---- UI-shape mappers ----

function mapPlanToUi(
  p: subscriptionsService.ApiPlanDetail,
  peer?: subscriptionsService.ApiPlanDetail
): SubscriptionPlan {
  // UI shape has both monthlyPrice and yearlyPrice on the same row. Backend
  // returns one row per interval; we pick whichever applies and leave the
  // other at 0 (matches the mock contract the existing UI expects).
  const isMonthly = p.interval === 'monthly';
  return {
    id: p.id,
    name: p.name,
    monthlyPrice: isMonthly ? p.amountCents / 100 : 0,
    yearlyPrice: !isMonthly ? p.amountCents / 100 : 0,
    maxMembers: 0,
    maxChoresPerWeek: 0,
    features: p.features,
    isRecommended: p.isRecommended,
  };
  // peer param kept for forwards-compat; currently unused since screens treat
  // monthly vs annual as independent plans with isRecommended on annual.
  void peer;
}

function mapSubscriptionToUi(s: subscriptionsService.ApiSubscriptionDetail): Subscription | null {
  // Only a genuinely absent subscription maps to null. The plan FK can be
  // NULL on a LIVE row (webhook plan-lookup miss on price-id churn — the
  // annual price was re-created 2026-07-21); collapsing that to null made
  // the UI offer a checkout the backend is guaranteed to 409, and the 409
  // handler's reload re-nulled it — an infinite loop. Screens fall back to
  // a generic label when getActivePlan() resolves nothing.
  // ★ THE BOUNDARY FIX. `status` is the STRIPE lifecycle column and is
  // meaningless for an Apple-billed row — `bind_transaction` never writes it,
  // so it sits at whatever Stripe last left: 'none' on a household that never
  // used Stripe, 'canceled' on one that did. Neither describes an Apple
  // subscriber, and BOTH render as "not subscribed".
  //
  // ★ Derived HERE rather than in the screens, deliberately. The server already
  // absorbed both providers into one `is_entitled`; the client was re-deriving
  // "is this subscribed" per screen from a provider-specific column, so every
  // consumer of `status` was wrong for Apple in its own way — the paywall
  // offered a plan picker to a paying customer, and the manage screen showed a
  // "Cancelled" card. Fixing it at the mapper means the next screen inherits
  // the right answer instead of the next bug.
  //
  // ★ And it must come BEFORE the early return: without it a brand-new
  // household that subscribed through Apple has `status: 'none'` and collapses
  // to NO subscription at all — strictly worse than the wrong card, and the
  // common path for a real customer rather than a seeded demo one.
  const appleEntitled = s.provider === 'apple' && s.isEntitled;

  if (!appleEntitled && s.status === 'none') return null;
  const statusMap: Record<string, Subscription['status']> = {
    trialing: 'trial',
    active: 'active',
    past_due: 'active',
    canceled: 'cancelled',
    incomplete: 'expired',
    incomplete_expired: 'expired',
    unpaid: 'expired',
  };
  return {
    id: s.id,
    planId: s.plan?.id ?? '',
    // ★ An entitled Apple row is 'active' by definition. Anything else falls
    // through to the Stripe path unchanged — including an Apple row that is NOT
    // entitled, which correctly reads as lapsed and routes to the paywall.
    status: appleEntitled ? 'active' : (statusMap[s.status] ?? 'none'),
    billingCycle: resolveBillingCycle(s),
    startedAt: s.startedAt ?? new Date().toISOString(),
    renewsAt: s.currentPeriodEnd,
    trialEndsAt: s.trialEndsAt,
    cancelledAt: s.canceledAt,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    // ★ Gates whether ANY billing control is actionable. False on the seeded
    // demo household (no Stripe subscription), where every billing call
    // raises — that is what a reviewer tapped.
    isBillingManaged: s.isBillingManaged,
    provider: s.provider,
    pendingPlanName: s.pendingPlan?.name ?? null,
    pendingPlanEffectiveAt: s.pendingPlanEffectiveAt,
  };
}

// billingCycle drives which switch affordance is offered and which plan card
// is marked "current", so getting it wrong is a money-path UX bug, not a
// cosmetic one. It used to be `s.plan?.interval === 'yearly'`, which reads a
// NULL plan FK — possible on a LIVE row after the 2026-07-21 annual price-id
// churn — as MONTHLY. An annual household was therefore offered "Switch to
// Annual" (a guaranteed 400) and, once the downgrade shipped, could never
// reach "Switch to Monthly" either. `billingInterval` is the server's
// resolution off the live Stripe price; the plan FK stays as a fallback for
// a client running against a backend that predates the field.
function resolveBillingCycle(s: subscriptionsService.ApiSubscriptionDetail): BillingCycle {
  if (s.billingInterval === 'yearly' || s.billingInterval === 'monthly') return s.billingInterval;
  return s.plan?.interval === 'yearly' ? 'yearly' : 'monthly';
}

function mapTransactionToUi(t: subscriptionsService.ApiTransactionDetail): Transaction {
  const statusMap: Record<string, Transaction['status']> = {
    paid: 'paid',
    failed: 'failed',
    refunded: 'refunded',
    // D-7 / sweep S-26: these were folded into 'paid', so Payment History
    // said "Subscription will cancel at period end · $0.00 · Paid".
    pending: 'pending',
    info: 'info',
  };
  return {
    id: t.id,
    description: t.description,
    amount: t.amountCents / 100,
    status: statusMap[t.status] ?? 'paid',
    date: t.occurredAt,
  };
}

export const useSubscriptionStore = create<SubscriptionState>((set, get) => ({
  subscription: null,
  plans: [],
  transactions: [],
  loading: false,
  loaded: false,
  error: null,
  stripePriceIdByPlanId: {},

  load: async () => {
    set({ loading: true, error: null });
    try {
      const [apiPlans, apiSub, apiTx] = await Promise.all([
        subscriptionsService.listPlans(),
        subscriptionsService.getMySubscription(),
        subscriptionsService.listTransactions().catch(() => []),
      ]);
      const uiPlans = apiPlans.map(p => mapPlanToUi(p));
      const priceIds = Object.fromEntries(apiPlans.map(p => [p.id, p.stripePriceId]));
      set({
        plans: uiPlans,
        stripePriceIdByPlanId: priceIds,
        subscription: mapSubscriptionToUi(apiSub),
        transactions: apiTx.map(mapTransactionToUi),
        loaded: true,
      });
      // Seed the entitlement flag from this authoritative load. Without
      // this, the banner stays "unknown" until the first 402 fires —
      // which would never happen for an entitled household, so the
      // banner would render incorrectly when a stale `isEntitled:false`
      // is still in memory from a prior session.
      if (apiSub.isEntitled) {
        useEntitlementStore.getState().markEntitled();
      }
    } catch (err) {
      captureException(err, {
        level: 'warning',
        tags: { area: 'background-sync', store: 'subscriptionStore' },
      });
      // State stays empty on error, but `error` is now set so screens CAN
      // render a failure state instead of an empty one (D3).
      set({ error: "Couldn't load subscription info." });
    } finally {
      set({ loading: false });
    }
  },

  createCheckout: async (planId, opts) => {
    const result = await subscriptionsService.createCheckout({
      planId,
      successUrl: opts?.successUrl,
      cancelUrl: opts?.cancelUrl,
      trialDays: opts?.trialDays,
      withTrialFee: opts?.withTrialFee,
      withHandoff: opts?.withHandoff,
    });
    return {
      url: result.url,
      sessionId: result.sessionId,
      handoffCode: result.handoffCode ?? null,
    };
  },

  cancelSubscription: async () => {
    const updated = await subscriptionsService.cancelSubscription();
    set({ subscription: mapSubscriptionToUi(updated) });
  },

  resumeSubscription: async () => {
    const updated = await subscriptionsService.resumeSubscription();
    set({ subscription: mapSubscriptionToUi(updated) });
  },

  switchPlan: async (planId: string) => {
    const updated = await subscriptionsService.switchPlan({ planId });
    set({ subscription: mapSubscriptionToUi(updated) });
  },

  cancelPlanChange: async () => {
    const updated = await subscriptionsService.cancelPlanChange();
    set({ subscription: mapSubscriptionToUi(updated) });
  },

  resubscribe: async (planId, _billingCycle, opts) => {
    const result = await subscriptionsService.createCheckout({
      planId,
      successUrl: opts?.successUrl,
      cancelUrl: opts?.cancelUrl,
      withHandoff: opts?.withHandoff,
    });
    return {
      url: result.url,
      sessionId: result.sessionId,
      handoffCode: result.handoffCode ?? null,
    };
  },

  getDaysRemaining: () => {
    const { subscription } = get();
    if (!subscription) return 0;
    const endDate = subscription.trialEndsAt ?? subscription.renewsAt;
    if (!endDate) return 0;
    const diff = new Date(endDate).getTime() - Date.now();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  },

  getTrialLengthDays: () => {
    const { subscription } = get();
    const FALLBACK_TRIAL_DAYS = 7;
    if (!subscription?.trialEndsAt || !subscription.startedAt) return FALLBACK_TRIAL_DAYS;
    const span =
      new Date(subscription.trialEndsAt).getTime() - new Date(subscription.startedAt).getTime();
    const days = Math.round(span / (1000 * 60 * 60 * 24));
    return Number.isFinite(days) && days > 0 ? days : FALLBACK_TRIAL_DAYS;
  },

  getActivePlan: () => {
    const { subscription, plans } = get();
    if (!subscription) return null;
    return plans.find(p => p.id === subscription.planId) ?? null;
  },

  applyServerSubscription: apiSub => {
    // ★ The one place an Apple sync is allowed to touch entitlement, and it
    // does so from the SERVER's `isEntitled`, not from anything the device
    // observed. `markEntitled()` is never called on a client-local StoreKit
    // read — that is the #672 bleed, one layer down (see services/iap.ts).
    set({ subscription: mapSubscriptionToUi(apiSub) });
    if (apiSub.isEntitled) {
      useEntitlementStore.getState().markEntitled();
    }
  },

  pollUntilEntitled: async (opts = {}) => {
    const timeoutMs = opts.timeoutMs ?? 15_000;
    const intervalMs = opts.intervalMs ?? 1_500;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const apiSub = await subscriptionsService.getMySubscription();
        if (apiSub.isEntitled) {
          // Server caught up — flip both the entitlement banner and the
          // local mirror so callers see the new state immediately.
          useEntitlementStore.getState().markEntitled();
          set({ subscription: mapSubscriptionToUi(apiSub) });
          return true;
        }
      } catch {
        // Transient network failure during polling — fall through to the
        // next tick rather than aborting.
      }
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
    return false;
  },
}));
