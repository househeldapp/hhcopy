import type { MonthlyRule } from '../types';

export type AllowancePeriod = 'disabled' | 'daily' | 'weekly' | 'monthly' | 'custom';
export type PaymentStatus = 'pending' | 'paid' | 'declined';

export interface AllowanceConfig {
  period: AllowancePeriod;
  dayOfWeek: number; // 0=Mon for weekly
  dayOfMonth: number; // 1-28 — legacy single-day; prefer monthlyDays
  monthlyDays: number[]; // 1-28 multi-select for monthly
  customRules: MonthlyRule[]; // for 'custom' period — e.g. [{ordinal: 2, dayOfWeek: 1}] = "2nd Tuesday"
  autoPayout: boolean;
  perUserAmounts: Record<string, number>; // profileId → point amount
  lastPaymentDate: string | null; // ISO date string
  // Computed server-side from the cadence (read-only; never sent on writes).
  nextPaymentDate?: string | null;
}

export interface AllowancePayment {
  id: string;
  profileId: string;
  profileName: string;
  amount: number;
  status: PaymentStatus;
  periodLabel: string;
  createdAt: string;
  processedAt: string | null;
  isEarly: boolean; // true = ad-hoc early ("Pay Now") payout, not a scheduled one
}

export interface PointAdjustment {
  id: string;
  profileId: string;
  profileName: string;
  amount: number; // positive = add, negative = remove
  reason: string;
  createdAt: string;
}

export const mockAllowanceConfig: AllowanceConfig = {
  period: 'weekly',
  dayOfWeek: 0, // Monday
  dayOfMonth: 1,
  monthlyDays: [],
  customRules: [],
  autoPayout: false,
  perUserAmounts: {
    'p-003': 50, // Emma gets 50 pts ($5.00) per week
    'p-004': 40, // Jack gets 40 pts ($4.00) per week
  },
  lastPaymentDate: '2026-03-24T10:00:00Z',
  nextPaymentDate: '2026-03-31T10:00:00Z',
};

export const mockPendingPayments: AllowancePayment[] = [
  {
    id: 'ap-001',
    profileId: 'p-003',
    profileName: 'Emma',
    amount: 50,
    status: 'pending',
    periodLabel: 'Week of Feb 24',
    createdAt: '2026-02-24T07:00:00Z',
    processedAt: null,
    isEarly: false,
  },
  {
    id: 'ap-002',
    profileId: 'p-004',
    profileName: 'Jack',
    amount: 40,
    status: 'pending',
    periodLabel: 'Week of Feb 24',
    createdAt: '2026-02-24T07:00:00Z',
    processedAt: null,
    isEarly: false,
  },
];

export const mockPaymentHistory: AllowancePayment[] = [
  {
    id: 'ap-010',
    profileId: 'p-003',
    profileName: 'Emma',
    amount: 50,
    status: 'paid',
    periodLabel: 'Week of Feb 17',
    createdAt: '2026-02-17T07:00:00Z',
    processedAt: '2026-02-17T08:00:00Z',
    isEarly: false,
  },
  {
    id: 'ap-011',
    profileId: 'p-004',
    profileName: 'Jack',
    amount: 40,
    status: 'paid',
    periodLabel: 'Week of Feb 17',
    createdAt: '2026-02-17T07:00:00Z',
    processedAt: '2026-02-17T08:30:00Z',
    isEarly: false,
  },
  {
    id: 'ap-012',
    profileId: 'p-003',
    profileName: 'Emma',
    amount: 50,
    status: 'paid',
    periodLabel: 'Week of Feb 10',
    createdAt: '2026-02-10T07:00:00Z',
    processedAt: '2026-02-10T09:00:00Z',
    isEarly: false,
  },
  {
    id: 'ap-013',
    profileId: 'p-004',
    profileName: 'Jack',
    amount: 40,
    status: 'declined',
    periodLabel: 'Week of Feb 10',
    createdAt: '2026-02-10T07:00:00Z',
    processedAt: '2026-02-10T09:00:00Z',
    isEarly: false,
  },
];

export const mockPointAdjustments: PointAdjustment[] = [
  {
    id: 'pa-001',
    profileId: 'p-003',
    profileName: 'Emma',
    amount: 20,
    reason: 'Bonus for helping neighbor',
    createdAt: '2026-02-20T10:00:00Z',
  },
  {
    id: 'pa-002',
    profileId: 'p-004',
    profileName: 'Jack',
    amount: -10,
    reason: 'Deducted for breaking house rule',
    createdAt: '2026-02-18T14:00:00Z',
  },
];

export type TransactionType =
  | 'allowance_paid'
  | 'allowance_declined'
  | 'reward_redeemed'
  | 'reward_refunded'
  | 'manual_adjustment'
  | 'chore_reward';

export interface PointTransaction {
  id: string;
  profileId: string;
  type: TransactionType;
  description: string;
  amount: number; // positive or negative
  createdAt: string;
}

export const mockTransactions: PointTransaction[] = [
  // Emma (p-003) — 7 transactions
  {
    id: 'tx-001',
    profileId: 'p-003',
    type: 'allowance_paid',
    description: 'Weekly Allowance',
    amount: 50,
    createdAt: '2026-03-24T10:00:00Z',
  },
  {
    id: 'tx-002',
    profileId: 'p-003',
    type: 'chore_reward',
    description: 'Clean Kitchen — completion reward',
    amount: 20,
    createdAt: '2026-03-23T18:00:00Z',
  },
  {
    id: 'tx-003',
    profileId: 'p-003',
    type: 'reward_redeemed',
    description: 'Redeemed Movie Night',
    amount: -100,
    createdAt: '2026-03-22T14:00:00Z',
  },
  {
    id: 'tx-004',
    profileId: 'p-003',
    type: 'manual_adjustment',
    description: 'Manual Adjustment: Bonus for helping neighbor',
    amount: 20,
    createdAt: '2026-03-20T10:00:00Z',
  },
  {
    id: 'tx-005',
    profileId: 'p-003',
    type: 'allowance_paid',
    description: 'Weekly Allowance',
    amount: 50,
    createdAt: '2026-03-17T10:00:00Z',
  },
  {
    id: 'tx-006',
    profileId: 'p-003',
    type: 'chore_reward',
    description: 'Make Bed — completion reward',
    amount: 5,
    createdAt: '2026-03-16T08:00:00Z',
  },
  {
    id: 'tx-007',
    profileId: 'p-003',
    type: 'reward_refunded',
    description: 'Reward Refund — Extra Screen Time',
    amount: 50,
    createdAt: '2026-03-15T12:00:00Z',
  },
  // Jack (p-004) — 6 transactions
  {
    id: 'tx-010',
    profileId: 'p-004',
    type: 'allowance_paid',
    description: 'Weekly Allowance',
    amount: 40,
    createdAt: '2026-03-24T10:00:00Z',
  },
  {
    id: 'tx-011',
    profileId: 'p-004',
    type: 'allowance_declined',
    description: 'Weekly Allowance — Declined',
    amount: 0,
    createdAt: '2026-03-17T10:00:00Z',
  },
  {
    id: 'tx-012',
    profileId: 'p-004',
    type: 'chore_reward',
    description: 'Take Out Trash — completion reward',
    amount: 10,
    createdAt: '2026-03-22T17:00:00Z',
  },
  {
    id: 'tx-013',
    profileId: 'p-004',
    type: 'reward_redeemed',
    description: 'Redeemed Extra Screen Time',
    amount: -30,
    createdAt: '2026-03-21T15:00:00Z',
  },
  {
    id: 'tx-014',
    profileId: 'p-004',
    type: 'manual_adjustment',
    description: 'Manual Adjustment: Deducted for breaking house rule',
    amount: -10,
    createdAt: '2026-03-18T14:00:00Z',
  },
  {
    id: 'tx-015',
    profileId: 'p-004',
    type: 'chore_reward',
    description: 'Homework Time — completion reward',
    amount: 15,
    createdAt: '2026-03-19T16:00:00Z',
  },
];
