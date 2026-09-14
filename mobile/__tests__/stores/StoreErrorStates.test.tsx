/**
 * D3 — store error states
 * (docs/sweeps/GROUP_D_PROD_READINESS_RECON.md §Class 4 root cause).
 *
 * No domain store had an error field: every load path caught failures into
 * Sentry only, so API-down rendered as a cheerful empty state and screens
 * could not tell "still fetching" from "loaded, genuinely empty" from
 * "failed". Each data store now exposes `error` (string | null) and `loaded`
 * (true after the first successful load).
 *
 *   criterion 1: a failed load sets `error`, clears `loading`, and does NOT
 *                mark the store `loaded` (per store)
 *   criterion 6: a retry that succeeds clears `error` and marks `loaded`
 *                (per store)
 */
jest.mock('../../src/services/chores', () => ({
  __esModule: true,
  listChores: jest.fn(),
  listInstances: jest.fn(),
}));
jest.mock('../../src/services/rewards', () => ({
  __esModule: true,
  listRewards: jest.fn(),
  listRedemptions: jest.fn(),
}));
jest.mock('../../src/services/notifications', () => ({
  __esModule: true,
  listNotifications: jest.fn(),
}));
jest.mock('../../src/services/allowance', () => ({
  __esModule: true,
  getConfig: jest.fn(),
  listPayments: jest.fn(),
  listAdjustments: jest.fn(),
  listTransactions: jest.fn(),
}));
jest.mock('../../src/services/gamification', () => ({
  __esModule: true,
  getLeaderboard: jest.fn(),
  listProgress: jest.fn(),
  listBadges: jest.fn(),
}));
jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(),
  getMySubscription: jest.fn(),
  listTransactions: jest.fn(),
}));

import * as choresApi from '../../src/services/chores';
import * as rewardsApi from '../../src/services/rewards';
import * as notificationsApi from '../../src/services/notifications';
import * as allowanceApi from '../../src/services/allowance';
import * as gamificationApi from '../../src/services/gamification';
import * as subscriptionsService from '../../src/services/subscriptions';

import { useChoreStore } from '../../src/stores/choreStore';
import { useRewardStore } from '../../src/stores/rewardStore';
import { useNotificationStore } from '../../src/stores/notificationStore';
import { useAllowanceStore } from '../../src/stores/allowanceStore';
import { useGamificationStore } from '../../src/stores/gamificationStore';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';
import { useProfileStore } from '../../src/stores/profileStore';

const mockedChores = choresApi as jest.Mocked<typeof choresApi>;
const mockedRewards = rewardsApi as jest.Mocked<typeof rewardsApi>;
const mockedNotifications = notificationsApi as jest.Mocked<typeof notificationsApi>;
const mockedAllowance = allowanceApi as jest.Mocked<typeof allowanceApi>;
const mockedGamification = gamificationApi as jest.Mocked<typeof gamificationApi>;
const mockedSubscriptions = subscriptionsService as jest.Mocked<typeof subscriptionsService>;

const NETWORK_ERROR = new Error('Network Error');

const apiSub = {
  id: 'sub-1',
  plan: {
    id: 'plan-m',
    stripePriceId: 'price_123',
    name: 'Monthly',
    description: '',
    amountCents: 799,
    currency: 'usd',
    interval: 'monthly' as const,
    features: [],
    isRecommended: false,
  },
  billingInterval: 'monthly' as const,
  pendingPlan: null,
  pendingPlanEffectiveAt: null,
  status: 'active' as const,
  isEntitled: false,
  startedAt: '2026-07-14T00:00:00Z',
  trialEndsAt: null,
  currentPeriodStart: '2026-07-14T00:00:00Z',
  currentPeriodEnd: '2026-08-14T00:00:00Z',
  cancelAtPeriodEnd: false,
  isBillingManaged: true,
  provider: 'stripe' as const,
  consentRecorded: false,
  canceledAt: null,
};

beforeEach(() => {
  jest.clearAllMocks();
});

function expectFailed(state: { error: string | null; loading: boolean; loaded: boolean }) {
  expect(state.error).toBeTruthy();
  expect(state.loading).toBe(false);
  expect(state.loaded).toBe(false);
}

function expectRecovered(state: { error: string | null; loading: boolean; loaded: boolean }) {
  expect(state.error).toBeNull();
  expect(state.loading).toBe(false);
  expect(state.loaded).toBe(true);
}

describe('choreStore', () => {
  beforeEach(() =>
    useChoreStore.setState({
      chores: [],
      choreInstances: [],
      loading: false,
      loaded: false,
      error: null,
    })
  );

  it('criterion 1 (chore): failed load sets error, clears loading, stays un-loaded', async () => {
    mockedChores.listChores.mockRejectedValue(NETWORK_ERROR);
    mockedChores.listInstances.mockResolvedValue([]);
    await useChoreStore.getState().loadFromApi();
    expectFailed(useChoreStore.getState());
  });

  it('criterion 6 (chore): retry success clears error and marks loaded', async () => {
    mockedChores.listChores.mockRejectedValueOnce(NETWORK_ERROR);
    mockedChores.listInstances.mockResolvedValue([]);
    await useChoreStore.getState().loadFromApi();
    mockedChores.listChores.mockResolvedValue([]);
    await useChoreStore.getState().loadFromApi();
    expectRecovered(useChoreStore.getState());
  });
});

describe('rewardStore', () => {
  beforeEach(() =>
    useRewardStore.setState({
      rewards: [],
      redemptions: [],
      loading: false,
      loaded: false,
      error: null,
    })
  );

  it('criterion 1 (reward): failed load sets error, clears loading, stays un-loaded', async () => {
    mockedRewards.listRewards.mockRejectedValue(NETWORK_ERROR);
    mockedRewards.listRedemptions.mockResolvedValue([]);
    await useRewardStore.getState().loadFromApi();
    expectFailed(useRewardStore.getState());
  });

  it('criterion 6 (reward): retry success clears error and marks loaded', async () => {
    mockedRewards.listRewards.mockRejectedValueOnce(NETWORK_ERROR);
    mockedRewards.listRedemptions.mockResolvedValue([]);
    await useRewardStore.getState().loadFromApi();
    mockedRewards.listRewards.mockResolvedValue([]);
    await useRewardStore.getState().loadFromApi();
    expectRecovered(useRewardStore.getState());
  });
});

describe('notificationStore', () => {
  beforeEach(() =>
    useNotificationStore.setState({ notifications: [], loading: false, loaded: false, error: null })
  );

  it('criterion 1 (notification): failed load sets error, clears loading, stays un-loaded', async () => {
    mockedNotifications.listNotifications.mockRejectedValue(NETWORK_ERROR);
    await useNotificationStore.getState().loadFromApi('p1');
    expectFailed(useNotificationStore.getState());
  });

  it('criterion 6 (notification): retry success clears error and marks loaded', async () => {
    mockedNotifications.listNotifications.mockRejectedValueOnce(NETWORK_ERROR);
    await useNotificationStore.getState().loadFromApi('p1');
    mockedNotifications.listNotifications.mockResolvedValue([]);
    await useNotificationStore.getState().loadFromApi('p1');
    expectRecovered(useNotificationStore.getState());
  });
});

describe('allowanceStore', () => {
  const config = {
    period: 'weekly',
    dayOfWeek: 4,
    dayOfMonth: 1,
    monthlyDays: [],
    customRules: [],
    autoPayout: true,
    perUserAmounts: {},
    lastPaymentDate: null,
    nextPaymentDate: null,
  } as unknown as ReturnType<typeof useAllowanceStore.getState>['config'];

  beforeEach(() => useAllowanceStore.setState({ loading: false, loaded: false, error: null }));

  it('criterion 1 (allowance): failed load sets error, clears loading, stays un-loaded', async () => {
    mockedAllowance.getConfig.mockRejectedValue(NETWORK_ERROR);
    mockedAllowance.listPayments.mockResolvedValue([]);
    mockedAllowance.listAdjustments.mockResolvedValue([]);
    mockedAllowance.listTransactions.mockResolvedValue([]);
    await useAllowanceStore.getState().loadFromApi();
    expectFailed(useAllowanceStore.getState());
  });

  it('criterion 6 (allowance): retry success clears error and marks loaded', async () => {
    mockedAllowance.getConfig.mockRejectedValueOnce(NETWORK_ERROR);
    mockedAllowance.listPayments.mockResolvedValue([]);
    mockedAllowance.listAdjustments.mockResolvedValue([]);
    mockedAllowance.listTransactions.mockResolvedValue([]);
    await useAllowanceStore.getState().loadFromApi();
    mockedAllowance.getConfig.mockResolvedValue(config);
    await useAllowanceStore.getState().loadFromApi();
    expectRecovered(useAllowanceStore.getState());
  });
});

describe('gamificationStore', () => {
  beforeEach(() => {
    useProfileStore.setState({ profiles: [] });
    useGamificationStore.setState({ loading: false, loaded: false, error: null });
  });

  it('criterion 1 (gamification): failed load sets error, clears loading, stays un-loaded', async () => {
    mockedGamification.getLeaderboard.mockRejectedValue(NETWORK_ERROR);
    await useGamificationStore.getState().loadFromApi();
    expectFailed(useGamificationStore.getState());
  });

  it('criterion 6 (gamification): retry success clears error and marks loaded', async () => {
    mockedGamification.getLeaderboard.mockRejectedValueOnce(NETWORK_ERROR);
    await useGamificationStore.getState().loadFromApi();
    mockedGamification.getLeaderboard.mockResolvedValue([]);
    await useGamificationStore.getState().loadFromApi();
    expectRecovered(useGamificationStore.getState());
  });
});

describe('subscriptionStore', () => {
  beforeEach(() =>
    useSubscriptionStore.setState({
      subscription: null,
      plans: [],
      transactions: [],
      loading: false,
      loaded: false,
      error: null,
    })
  );

  it('criterion 1 (subscription): failed load sets error, clears loading, stays un-loaded', async () => {
    mockedSubscriptions.listPlans.mockRejectedValue(NETWORK_ERROR);
    mockedSubscriptions.getMySubscription.mockResolvedValue(apiSub);
    mockedSubscriptions.listTransactions.mockResolvedValue([]);
    await useSubscriptionStore.getState().load();
    expectFailed(useSubscriptionStore.getState());
  });

  it('criterion 6 (subscription): retry success clears error and marks loaded', async () => {
    mockedSubscriptions.listPlans.mockRejectedValueOnce(NETWORK_ERROR);
    mockedSubscriptions.getMySubscription.mockResolvedValue(apiSub);
    mockedSubscriptions.listTransactions.mockResolvedValue([]);
    await useSubscriptionStore.getState().load();
    mockedSubscriptions.listPlans.mockResolvedValue([apiSub.plan]);
    await useSubscriptionStore.getState().load();
    expectRecovered(useSubscriptionStore.getState());
  });
});
