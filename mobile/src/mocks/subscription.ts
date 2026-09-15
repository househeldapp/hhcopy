import type { SubscriptionPlan, Subscription, Transaction } from '../types';

export const mockPlans: SubscriptionPlan[] = [
  {
    id: 'plan-001',
    name: 'Monthly',
    monthlyPrice: 7.99,
    yearlyPrice: 0,
    maxMembers: 0,
    maxChoresPerWeek: 0,
    features: [
      'Unlimited family members',
      'Unlimited chores',
      'Full rewards system',
      'Gamification & badges',
      'Allowance tracking',
    ],
    isRecommended: false,
  },
  {
    id: 'plan-002',
    name: 'Annual',
    monthlyPrice: 0,
    yearlyPrice: 39.99,
    maxMembers: 0,
    maxChoresPerWeek: 0,
    features: [
      'Unlimited family members',
      'Unlimited chores',
      'Full rewards system',
      'Gamification & badges',
      'Allowance tracking',
      'SAVE 58% vs monthly',
    ],
    isRecommended: true,
  },
];

const trialEnd = new Date();
trialEnd.setDate(trialEnd.getDate() + 7);

export const mockSubscription: Subscription = {
  id: 'sub-001',
  planId: 'plan-002',
  status: 'trial',
  billingCycle: 'yearly',
  startedAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
  renewsAt: null,
  trialEndsAt: trialEnd.toISOString(),
  cancelledAt: null,
  pendingPlanName: null,
  pendingPlanEffectiveAt: null,
  cancelAtPeriodEnd: false,
  isBillingManaged: true,
  provider: 'stripe',
};

export const mockTransactions: Transaction[] = [
  {
    id: 'tx-001',
    description: 'Annual plan',
    amount: 39.99,
    status: 'paid',
    date: '2026-02-18T10:00:00Z',
  },
  {
    id: 'tx-002',
    description: 'Annual plan',
    amount: 39.99,
    status: 'paid',
    date: '2025-02-18T10:00:00Z',
  },
  {
    id: 'tx-003',
    description: 'Monthly plan',
    amount: 7.99,
    status: 'paid',
    date: '2025-01-18T10:00:00Z',
  },
  {
    id: 'tx-004',
    description: 'Monthly plan (refund)',
    amount: 7.99,
    status: 'refunded',
    date: '2024-12-20T10:00:00Z',
  },
  {
    id: 'tx-005',
    description: 'Monthly plan',
    amount: 7.99,
    status: 'failed',
    date: '2024-12-18T10:00:00Z',
  },
];
