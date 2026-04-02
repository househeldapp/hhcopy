import { create } from 'zustand';
import {
  AllowanceConfig,
  AllowancePayment,
  PointAdjustment,
  PointTransaction,
  mockAllowanceConfig,
  mockPendingPayments,
  mockPaymentHistory,
  mockPointAdjustments,
  mockTransactions,
} from '../mocks/allowance';
import { useProfileStore } from './profileStore';

interface AllowanceState {
  config: AllowanceConfig;
  pendingPayments: AllowancePayment[];
  paymentHistory: AllowancePayment[];
  adjustments: PointAdjustment[];
  transactions: PointTransaction[];
  loadMockData: () => void;
  updateConfig: (config: AllowanceConfig) => void;
  payUser: (paymentId: string) => void;
  declineUser: (paymentId: string) => void;
  adjustPoints: (profileId: string, profileName: string, amount: number, reason: string) => void;
  getTransactionsForProfile: (profileId: string) => PointTransaction[];
}

export const useAllowanceStore = create<AllowanceState>((set, get) => ({
  config: mockAllowanceConfig,
  pendingPayments: [],
  paymentHistory: [],
  adjustments: [],
  transactions: [],

  loadMockData: () =>
    set({
      config: mockAllowanceConfig,
      pendingPayments: mockPendingPayments,
      paymentHistory: mockPaymentHistory,
      adjustments: mockPointAdjustments,
      transactions: mockTransactions,
    }),

  updateConfig: config => set({ config }),

  payUser: paymentId => {
    const payment = get().pendingPayments.find(p => p.id === paymentId);
    if (!payment) return;

    useProfileStore.getState().updatePointsBalance(payment.profileId, payment.amount);

    const processed = {
      ...payment,
      status: 'paid' as const,
      processedAt: new Date().toISOString(),
    };
    set(state => ({
      pendingPayments: state.pendingPayments.filter(p => p.id !== paymentId),
      paymentHistory: [processed, ...state.paymentHistory],
    }));
  },

  declineUser: paymentId => {
    const payment = get().pendingPayments.find(p => p.id === paymentId);
    if (!payment) return;

    const processed = {
      ...payment,
      status: 'declined' as const,
      processedAt: new Date().toISOString(),
    };
    set(state => ({
      pendingPayments: state.pendingPayments.filter(p => p.id !== paymentId),
      paymentHistory: [processed, ...state.paymentHistory],
    }));
  },

  adjustPoints: (profileId, profileName, amount, reason) => {
    useProfileStore.getState().updatePointsBalance(profileId, amount);

    const adjustment: PointAdjustment = {
      id: `pa-${Date.now()}`,
      profileId,
      profileName,
      amount,
      reason,
      createdAt: new Date().toISOString(),
    };

    set(state => ({
      adjustments: [adjustment, ...state.adjustments],
    }));
  },

  getTransactionsForProfile: (profileId: string) => {
    return get()
      .transactions.filter(t => t.profileId === profileId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
}));
