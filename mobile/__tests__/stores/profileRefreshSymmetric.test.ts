/**
 * Cluster B — symmetric profile refresh after parent actions.
 *
 * Device smoke (Leke, 2026-07-06): denying a kid's redemption refunds the
 * points server-side, but the balance on screen never moved — the old
 * per-store refresh helpers early-returned unless the AFFECTED profile was
 * the ACTIVE one, and on a parent device the active profile is the parent.
 * These tests pin the fix: parent-initiated balance mutations (deny-refund,
 * allowance pay, manual adjustment, pay-now) refresh profileStore.profiles
 * regardless of who is active.
 */
import { useRewardStore } from '../../src/stores/rewardStore';
import { useAllowanceStore } from '../../src/stores/allowanceStore';
import { useProfileStore } from '../../src/stores/profileStore';
import { refreshProfilesFromServer } from '../../src/stores/profileRefresh';

const mockCheckStoredAuth = jest.fn();

jest.mock('../../src/services/rewards', () => ({
  __esModule: true,
  denyRedemption: jest.fn(),
}));

jest.mock('../../src/services/allowance', () => ({
  __esModule: true,
  createAdjustment: jest.fn(),
  payPayment: jest.fn(),
  payNow: jest.fn(),
  getConfig: jest.fn(),
  listPayments: jest.fn(),
  listAdjustments: jest.fn(),
  listTransactions: jest.fn(),
}));

jest.mock('../../src/stores/authStore', () => ({
  __esModule: true,
  useAuthStore: { getState: () => ({ checkStoredAuth: mockCheckStoredAuth }) },
}));

import * as rewardsApi from '../../src/services/rewards';
import * as allowanceApi from '../../src/services/allowance';

const parent = {
  id: 'parent1',
  name: 'Mom',
  role: 'admin',
  pointsBalance: 0,
  totalXp: 0,
} as never;

const kid = {
  id: 'kid1',
  name: 'Emma',
  role: 'member',
  pointsBalance: 100,
  totalXp: 0,
} as never;

// Simulate /auth/me/ landing the kid's refreshed (refunded/credited) balance.
const serveFreshBalances = (kidBalance: number) => {
  mockCheckStoredAuth.mockImplementation(async () => {
    useProfileStore.setState({
      profiles: [parent, { ...(kid as object), pointsBalance: kidBalance } as never],
    });
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  // Parent device: parent is ACTIVE, the kid is the affected profile.
  useProfileStore.setState({ profiles: [parent, kid], activeProfile: parent });
});

describe('rewardStore.denyRedemption', () => {
  it('refreshes profiles even though the refunded kid is not the active profile', async () => {
    const denied = {
      id: 'r1',
      rewardId: 'rw1',
      rewardName: 'Go Bowling',
      rewardIcon: null,
      profileId: 'kid1',
      pointsSpent: 50,
      status: 'denied',
      scheduledDate: null,
      scheduledTime: null,
      denialReason: 'Not this week',
      kidComment: '',
      createdAt: '2026-07-06T00:00:00Z',
      processedAt: '2026-07-06T01:00:00Z',
      deliveredAt: null,
    };
    (rewardsApi.denyRedemption as jest.Mock).mockResolvedValue(denied);
    useRewardStore.setState({ redemptions: [{ ...denied, status: 'pending' } as never] });
    serveFreshBalances(150);

    await useRewardStore.getState().denyRedemption('r1', 'Not this week');

    expect(mockCheckStoredAuth).toHaveBeenCalled();
    const kidProfile = useProfileStore.getState().profiles.find(p => p.id === 'kid1');
    expect(kidProfile?.pointsBalance).toBe(150);
    expect(useRewardStore.getState().redemptions[0].status).toBe('denied');
  });
});

describe('allowanceStore parent-initiated credits', () => {
  it('payUser refreshes profiles when the paid kid is not active', async () => {
    (allowanceApi.payPayment as jest.Mock).mockResolvedValue({
      id: 'p1',
      profileId: 'kid1',
      amount: 20,
      status: 'paid',
    });
    useAllowanceStore.setState({
      pendingPayments: [{ id: 'p1', profileId: 'kid1', amount: 20, status: 'pending' } as never],
      paymentHistory: [],
    });
    serveFreshBalances(120);

    await useAllowanceStore.getState().payUser('p1');

    expect(mockCheckStoredAuth).toHaveBeenCalled();
    expect(useProfileStore.getState().profiles.find(p => p.id === 'kid1')?.pointsBalance).toBe(120);
  });

  it('adjustPoints refreshes profiles when the adjusted kid is not active', async () => {
    (allowanceApi.createAdjustment as jest.Mock).mockResolvedValue({
      id: 'a1',
      profileId: 'kid1',
      amount: -10,
    });
    useAllowanceStore.setState({ adjustments: [] });
    serveFreshBalances(90);

    await useAllowanceStore.getState().adjustPoints('kid1', 'Emma', -10, 'oops');

    expect(mockCheckStoredAuth).toHaveBeenCalled();
    expect(useProfileStore.getState().profiles.find(p => p.id === 'kid1')?.pointsBalance).toBe(90);
  });

  it('payNow refreshes profiles after reloading allowance data', async () => {
    (allowanceApi.payNow as jest.Mock).mockResolvedValue(undefined);
    (allowanceApi.getConfig as jest.Mock).mockResolvedValue({});
    (allowanceApi.listPayments as jest.Mock).mockResolvedValue([]);
    (allowanceApi.listAdjustments as jest.Mock).mockResolvedValue([]);
    (allowanceApi.listTransactions as jest.Mock).mockResolvedValue([]);
    serveFreshBalances(200);

    await useAllowanceStore.getState().payNow([{ profileId: 'kid1', amount: 100 }]);

    expect(mockCheckStoredAuth).toHaveBeenCalled();
    expect(useProfileStore.getState().profiles.find(p => p.id === 'kid1')?.pointsBalance).toBe(200);
  });
});

describe('refreshProfilesFromServer', () => {
  it('re-points the active profile at its refreshed copy', async () => {
    useProfileStore.setState({ profiles: [parent, kid], activeProfile: kid });
    mockCheckStoredAuth.mockImplementation(async () => {
      useProfileStore.setState({
        profiles: [parent, { ...(kid as object), pointsBalance: 42 } as never],
      });
    });

    await refreshProfilesFromServer();

    expect(useProfileStore.getState().activeProfile?.pointsBalance).toBe(42);
  });

  it('swallows refresh failures — the mutation already committed server-side', async () => {
    mockCheckStoredAuth.mockRejectedValue(new Error('network down'));

    await expect(refreshProfilesFromServer()).resolves.toBeUndefined();
  });
});
