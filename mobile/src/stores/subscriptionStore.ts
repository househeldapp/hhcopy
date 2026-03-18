import { create } from 'zustand';
import { Subscription, SubscriptionPlan, Transaction, BillingCycle } from '../types';
import { mockPlans, mockSubscription, mockTransactions } from '../mocks/subscription';

interface SubscriptionState {
  subscription: Subscription | null;
  plans: SubscriptionPlan[];
  transactions: Transaction[];
  loadMockData: () => void;
  subscribe: (planId: string, billingCycle: BillingCycle) => void;
  cancelSubscription: () => void;
  resubscribe: (planId: string, billingCycle: BillingCycle) => void;
  getDaysRemaining: () => number;
  getActivePlan: () => SubscriptionPlan | null;
}

export const useSubscriptionStore = create<SubscriptionState>((set, get) => ({
  subscription: null,
  plans: [],
  transactions: [],

  loadMockData: () =>
    set({
      subscription: mockSubscription,
      plans: mockPlans,
      transactions: mockTransactions,
    }),

  subscribe: (planId, billingCycle) => {
    const now = new Date();
    const renewsAt = new Date(now);
    if (billingCycle === 'monthly') {
      renewsAt.setMonth(renewsAt.getMonth() + 1);
    } else {
      renewsAt.setFullYear(renewsAt.getFullYear() + 1);
    }

    const plan = get().plans.find((p) => p.id === planId);
    const amount = plan
      ? billingCycle === 'monthly'
        ? plan.monthlyPrice
        : plan.yearlyPrice
      : 0;

    set((state) => ({
      subscription: {
        id: `sub-${Date.now()}`,
        planId,
        status: 'active',
        billingCycle,
        startedAt: now.toISOString(),
        renewsAt: renewsAt.toISOString(),
        trialEndsAt: null,
        cancelledAt: null,
      },
      transactions: [
        {
          id: `tx-${Date.now()}`,
          description: `${plan?.name ?? 'Plan'} subscription (${billingCycle})`,
          amount,
          status: 'paid',
          date: now.toISOString(),
        },
        ...state.transactions,
      ],
    }));
  },

  cancelSubscription: () =>
    set((state) => ({
      subscription: state.subscription
        ? {
            ...state.subscription,
            status: 'cancelled',
            cancelledAt: new Date().toISOString(),
          }
        : null,
    })),

  resubscribe: (planId, billingCycle) => {
    get().subscribe(planId, billingCycle);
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
    return plans.find((p) => p.id === subscription.planId) ?? null;
  },
}));
