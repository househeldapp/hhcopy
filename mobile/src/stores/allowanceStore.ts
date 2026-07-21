import { create } from 'zustand';
import { captureException } from '../services/telemetry';
import {
  AllowanceConfig,
  AllowancePayment,
  PointAdjustment,
  PointTransaction,
} from '../mocks/allowance';
import { useProfileStore } from './profileStore';
import { useAuthStore } from './authStore';
import { refreshProfilesFromServer } from './profileRefresh';
import * as allowanceApi from '../services/allowance';

const SYNC_TAGS = { area: 'background-sync', store: 'allowanceStore' } as const;

interface AllowanceState {
  config: AllowanceConfig;
  pendingPayments: AllowancePayment[];
  paymentHistory: AllowancePayment[];
  adjustments: PointAdjustment[];
  transactions: PointTransaction[];
  loading: boolean;
  // D3 (recon Class 4): first-successful-load marker + load-failure state,
  // so screens can distinguish fetching / loaded-empty / failed.
  loaded: boolean;
  error: string | null;

  load: () => void;
  loadFromApi: () => Promise<void>;
  updateConfig: (config: AllowanceConfig) => Promise<void>;
  payUser: (paymentId: string) => Promise<void>;
  declineUser: (paymentId: string) => Promise<void>;
  // Bryson #7: options.skipNext = pay-early-AND-skip the upcoming scheduled
  // payment (weekly/monthly/daily only — the screen hides it for custom).
  payNow: (
    payments: { profileId: string; amount: number }[],
    options?: { skipNext?: boolean }
  ) => Promise<void>;
  adjustPoints: (
    profileId: string,
    profileName: string,
    amount: number,
    reason: string
  ) => Promise<void>;
  getTransactionsForProfile: (profileId: string) => PointTransaction[];
}

// Idempotency key used by the backend pay/adjust endpoints to dedupe
// network-level retries. Doesn't need crypto-grade randomness — just
// uniqueness within a single client process. Timestamp + base36 random.
function makeIdempotencyKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

const EMPTY_CONFIG: AllowanceConfig = {
  // QA-9 #15 (HELD — pending Bryson confirm): new households default to Custom.
  period: 'custom',
  dayOfWeek: 0,
  dayOfMonth: 1,
  monthlyDays: [],
  customRules: [],
  // QA-9 #16: auto-payout defaults ON for new/unconfigured households (a saved
  // config loaded from the API keeps its own value, so live households unaffected).
  autoPayout: true,
  perUserAmounts: {},
  lastPaymentDate: null,
  nextPaymentDate: null,
};

export const useAllowanceStore = create<AllowanceState>((set, get) => ({
  config: EMPTY_CONFIG,
  pendingPayments: [],
  paymentHistory: [],
  adjustments: [],
  transactions: [],
  loading: false,
  loaded: false,
  error: null,

  load: () => {
    if (useAuthStore.getState().isAuthenticated) {
      get().loadFromApi();
      return;
    }
  },

  loadFromApi: async () => {
    set({ loading: true, error: null });
    try {
      const [config, pending, history, adjustments, transactions] = await Promise.all([
        allowanceApi.getConfig(),
        allowanceApi.listPayments('pending'),
        allowanceApi.listPayments('paid'),
        allowanceApi.listAdjustments(),
        allowanceApi.listTransactions(),
      ]);
      set({
        config,
        pendingPayments: pending,
        paymentHistory: history,
        adjustments,
        transactions,
        loading: false,
        loaded: true,
      });
    } catch (err) {
      captureException(err, { level: 'warning', tags: SYNC_TAGS });
      set({ loading: false, error: "Couldn't load allowance info." });
    }
  },

  updateConfig: async config => {
    // Only commit to local state after the backend acknowledges the save.
    // The previous behaviour wrote the requested config locally on
    // failure, which silently misled the user — they thought their
    // settings saved while the next reload reverted them.
    const updated = await allowanceApi.updateConfig(config);
    set({ config: updated });
  },

  payUser: async paymentId => {
    const activeProfile = useProfileStore.getState().activeProfile;
    const paid = await allowanceApi.payPayment(paymentId, activeProfile?.id, makeIdempotencyKey());
    set(state => ({
      pendingPayments: state.pendingPayments.filter(p => p.id !== paymentId),
      paymentHistory: [paid, ...state.paymentHistory],
    }));
    // Paying credits the KID's balance; the payer (parent) is active, so the
    // refresh must run regardless of who is active.
    await refreshProfilesFromServer();
  },

  declineUser: async paymentId => {
    const declined = await allowanceApi.declinePayment(paymentId);
    set(state => ({
      pendingPayments: state.pendingPayments.filter(p => p.id !== paymentId),
      paymentHistory: [declined, ...state.paymentHistory],
    }));
  },

  payNow: async (payments, options) => {
    // One batch id per submission; the backend derives a per-user idempotency
    // key from it so an in-flight retry credits once. The screen guards against
    // a deliberate double-tap with a submitting flag. After payout, reload so
    // last/next payment dates + balances reflect the new paid records (incl.
    // the post-skip next date when skipNext was set — Bryson #7).
    const activeProfile = useProfileStore.getState().activeProfile;
    const batchId = makeIdempotencyKey();
    await allowanceApi.payNow(batchId, payments, activeProfile?.id, options?.skipNext);
    await get().loadFromApi();
    // loadFromApi reloads allowance records only — the credited kids'
    // balances live in profileStore and need their own refetch.
    await refreshProfilesFromServer();
  },

  adjustPoints: async (profileId, _profileName, amount, reason) => {
    const activeProfile = useProfileStore.getState().activeProfile;
    const created = await allowanceApi.createAdjustment(
      profileId,
      amount,
      reason,
      activeProfile?.id,
      makeIdempotencyKey()
    );
    set(state => ({ adjustments: [created, ...state.adjustments] }));
    // Adjustments target a kid while the parent is active — refresh always.
    await refreshProfilesFromServer();
  },

  getTransactionsForProfile: (profileId: string) => {
    return get()
      .transactions.filter(t => t.profileId === profileId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },
}));
