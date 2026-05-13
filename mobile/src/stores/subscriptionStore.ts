import { create } from 'zustand';
import * as Sentry from '@sentry/react-native';
import { Subscription, SubscriptionPlan, Transaction, BillingCycle } from '../types';
import * as subscriptionsService from '../services/subscriptions';

interface SubscriptionState {
  subscription: Subscription | null;
  plans: SubscriptionPlan[];
  transactions: Transaction[];
  loading: boolean;
  stripePriceIdByPlanId: Record<string, string>;

  load: () => Promise<void>;
  createCheckout: (
    planId: string,
    opts?: { successUrl?: string; cancelUrl?: string; trialDays?: number }
  ) => Promise<{ url: string; sessionId: string }>;
  cancelSubscription: () => Promise<void>;
  resubscribe: (
    planId: string,
    billingCycle: BillingCycle,
    opts?: { successUrl?: string; cancelUrl?: string }
  ) => Promise<{ url: string; sessionId: string }>;
  getDaysRemaining: () => number;
  getActivePlan: () => SubscriptionPlan | null;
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
  if (s.status === 'none' || !s.plan) return null;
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
    planId: s.plan.id,
    status: statusMap[s.status] ?? 'none',
    billingCycle: s.plan.interval === 'yearly' ? 'yearly' : 'monthly',
    startedAt: s.startedAt ?? new Date().toISOString(),
    renewsAt: s.currentPeriodEnd,
    trialEndsAt: s.trialEndsAt,
    cancelledAt: s.canceledAt,
  };
}

function mapTransactionToUi(t: subscriptionsService.ApiTransactionDetail): Transaction {
  const statusMap: Record<string, Transaction['status']> = {
    paid: 'paid',
    failed: 'failed',
    refunded: 'refunded',
    pending: 'paid',
    info: 'paid',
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
  stripePriceIdByPlanId: {},

  load: async () => {
    set({ loading: true });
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
      });
    } catch (err) {
      Sentry.captureException(err, {
        level: 'warning',
        tags: { area: 'background-sync', store: 'subscriptionStore' },
      });
      // Leave state empty on error; screens render an empty state.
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
    });
    return { url: result.url, sessionId: result.sessionId };
  },

  cancelSubscription: async () => {
    const updated = await subscriptionsService.cancelSubscription();
    set({ subscription: mapSubscriptionToUi(updated) });
  },

  resubscribe: async (planId, _billingCycle, opts) => {
    const result = await subscriptionsService.createCheckout({
      planId,
      successUrl: opts?.successUrl,
      cancelUrl: opts?.cancelUrl,
    });
    return { url: result.url, sessionId: result.sessionId };
  },

  getDaysRemaining: () => {
    const { subscription } = get();
    if (!subscription) return 0;
    const endDate = subscription.trialEndsAt ?? subscription.renewsAt;
    if (!endDate) return 0;
    const diff = new Date(endDate).getTime() - Date.now();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  },

  getActivePlan: () => {
    const { subscription, plans } = get();
    if (!subscription) return null;
    return plans.find(p => p.id === subscription.planId) ?? null;
  },
}));
