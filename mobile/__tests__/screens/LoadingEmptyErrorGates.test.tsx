/**
 * D3 — loading/empty/error gates on the 7 recon screens
 * (docs/sweeps/GROUP_D_PROD_READINESS_RECON.md §Class 4).
 *
 * These screens showed DEFINITIVE empty text ("All Caught Up!", "No rewards
 * yet!") while the fetch was still in flight, and rendered API-down as a
 * cheerful empty state. Each now applies the MyChores gate (the one correct
 * pre-existing example, extended with the new store fields):
 *
 *   criterion 2 (<screen>): loading state while fetching — NOT the empty text
 *   criterion 3 (<screen>): API-down renders an error with Try Again — NOT
 *                           the cheerful empty state
 *   criterion 4 (<screen>): loaded-and-empty still shows the correct empty text
 *   criterion 6 (<screen>): Try Again re-fires the load (representative
 *                           screens; the store side is pinned in
 *                           StoreErrorStates.test.tsx)
 *
 * criterion 5 (MyChores unchanged) is proven by a zero diff on
 * app/(app)/chores/index.tsx and the existing ChoresListMemoReactivity suite.
 */
import React from 'react';
import { ActivityIndicator } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';

import Notifications from '../../app/(app)/notifications';
import RewardShop from '../../app/(app)/rewards/index';
import RedemptionHistory from '../../app/(app)/rewards/history';
import BadgeCollection from '../../app/(app)/profile/badges';
import Leaderboard from '../../app/(app)/profile/leaderboard';
import AllowanceLandingScreen from '../../app/(admin)/allowance/index';
import ManageRewards from '../../app/(admin)/rewards/index';

import { useNotificationStore } from '../../src/stores/notificationStore';
import { useRewardStore } from '../../src/stores/rewardStore';
import { useGamificationStore } from '../../src/stores/gamificationStore';
import { useAllowanceStore } from '../../src/stores/allowanceStore';
import { useProfileStore } from '../../src/stores/profileStore';
import { useChoreStore } from '../../src/stores/choreStore';
import type { Profile } from '../../src/types';

const kid = {
  id: 'kid-1',
  name: 'Jack',
  role: 'member',
  pointsBalance: 0,
} as unknown as Profile;

type GateFields = { loading: boolean; loaded: boolean; error: string | null };
const FETCHING: GateFields = { loading: true, loaded: false, error: null };
const LOADED_EMPTY: GateFields = { loading: false, loaded: true, error: null };
const FAILED: GateFields = { loading: false, loaded: false, error: "Couldn't load." };

const loadMock = jest.fn(async () => {});
const loadFromApiMock = jest.fn(async (_profileId?: string) => {});
// Perf #5: badges/streaks lazily backfill their profile via loadProfile —
// stubbed here so the render doesn't fire a real fetch.
const loadProfileMock = jest.fn(async (_profileId: string) => {});

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ activeProfile: kid, profiles: [] });
  useChoreStore.setState({ chores: [] });
});

function expectLoadingNotEmpty(emptyText: string) {
  expect(screen.UNSAFE_getAllByType(ActivityIndicator).length).toBeGreaterThan(0);
  expect(screen.queryByText(emptyText)).toBeNull();
}

function expectErrorNotEmpty(emptyText: string) {
  expect(screen.getByText("Couldn't load.")).toBeTruthy();
  expect(screen.getByText('Try Again')).toBeTruthy();
  expect(screen.queryByText(emptyText)).toBeNull();
}

describe('Notifications (kid)', () => {
  const seed = (gate: GateFields) =>
    useNotificationStore.setState({
      notifications: [],
      viewMode: 'time',
      collapsedGroups: {},
      loadFromApi: loadFromApiMock,
      ...gate,
    });

  it('criterion 2 (notifications): loading, not "All Caught Up!", while fetching', () => {
    seed(FETCHING);
    render(<Notifications />);
    expectLoadingNotEmpty('All Caught Up!');
  });

  it('criterion 3 (notifications): API-down renders error + Try Again, not "All Caught Up!"', () => {
    seed(FAILED);
    render(<Notifications />);
    expectErrorNotEmpty('All Caught Up!');
  });

  it('criterion 4 (notifications): loaded-and-empty still says "All Caught Up!"', () => {
    seed(LOADED_EMPTY);
    render(<Notifications />);
    expect(screen.getByText('All Caught Up!')).toBeTruthy();
  });

  it('criterion 6 (notifications): Try Again re-fires the load', () => {
    seed(FAILED);
    render(<Notifications />);
    loadFromApiMock.mockClear();
    fireEvent.press(screen.getByText('Try Again'));
    expect(loadFromApiMock).toHaveBeenCalledWith(kid.id);
  });
});

describe('Reward Shop (kid)', () => {
  const seed = (gate: GateFields) =>
    useRewardStore.setState({ rewards: [], load: loadMock, ...gate });

  it('criterion 2 (reward shop): loading, not "No rewards yet!", while fetching', () => {
    seed(FETCHING);
    render(<RewardShop />);
    expectLoadingNotEmpty('No rewards yet!');
  });

  it('criterion 3 (reward shop): API-down renders error + Try Again, not "No rewards yet!"', () => {
    seed(FAILED);
    render(<RewardShop />);
    expectErrorNotEmpty('No rewards yet!');
  });

  it('criterion 4 (reward shop): loaded-and-empty still says "No rewards yet!"', () => {
    seed(LOADED_EMPTY);
    render(<RewardShop />);
    expect(screen.getByText('No rewards yet!')).toBeTruthy();
  });

  it('criterion 6 (reward shop): Try Again re-fires the load', () => {
    seed(FAILED);
    render(<RewardShop />);
    loadMock.mockClear();
    fireEvent.press(screen.getByText('Try Again'));
    expect(loadMock).toHaveBeenCalled();
  });
});

describe('Redemption History (kid)', () => {
  const seed = (gate: GateFields) =>
    useRewardStore.setState({ redemptions: [], load: loadMock, ...gate });

  it('criterion 2 (history): loading, not "No redemptions yet", while fetching', () => {
    seed(FETCHING);
    render(<RedemptionHistory />);
    expectLoadingNotEmpty('No redemptions yet');
  });

  it('criterion 3 (history): API-down renders error + Try Again, not "No redemptions yet"', () => {
    seed(FAILED);
    render(<RedemptionHistory />);
    expectErrorNotEmpty('No redemptions yet');
  });

  it('criterion 4 (history): loaded-and-empty still says "No redemptions yet"', () => {
    seed(LOADED_EMPTY);
    render(<RedemptionHistory />);
    expect(screen.getByText('No redemptions yet')).toBeTruthy();
  });

  it('criterion 2b (history): never-loaded screen kicks off a load itself', () => {
    seed({ loading: false, loaded: false, error: null });
    render(<RedemptionHistory />);
    expect(loadMock).toHaveBeenCalled();
  });
});

describe('Badges (kid)', () => {
  const seed = (gate: GateFields) =>
    useGamificationStore.setState({
      choreProgress: {},
      badges: {},
      load: loadMock,
      loadProfile: loadProfileMock,
      ...gate,
    });

  it('criterion 2 (badges): loading, not "No badges yet", while fetching', () => {
    seed(FETCHING);
    render(<BadgeCollection />);
    expectLoadingNotEmpty('No badges yet');
  });

  it('criterion 3 (badges): API-down renders error + Try Again, not "No badges yet"', () => {
    seed(FAILED);
    render(<BadgeCollection />);
    expectErrorNotEmpty('No badges yet');
  });

  it('criterion 4 (badges): loaded-and-empty still says "No badges yet"', () => {
    seed(LOADED_EMPTY);
    render(<BadgeCollection />);
    expect(screen.getByText('No badges yet')).toBeTruthy();
  });
});

describe('Leaderboard (kid)', () => {
  const seed = (gate: GateFields) =>
    useGamificationStore.setState({ leaderboard: [], load: loadMock, ...gate });

  it('criterion 2 (leaderboard): loading, not "No rankings…", while fetching', () => {
    seed(FETCHING);
    render(<Leaderboard />);
    expectLoadingNotEmpty('No rankings for this period yet.');
  });

  it('criterion 3 (leaderboard): API-down renders error + Try Again, not "No rankings…"', () => {
    seed(FAILED);
    render(<Leaderboard />);
    expectErrorNotEmpty('No rankings for this period yet.');
  });

  it('criterion 4 (leaderboard): loaded-and-empty still says "No rankings…"', () => {
    seed(LOADED_EMPTY);
    render(<Leaderboard />);
    expect(screen.getByText('No rankings for this period yet.')).toBeTruthy();
  });
});

describe('Allowance landing (admin)', () => {
  const seed = (gate: GateFields) =>
    useAllowanceStore.setState({ pendingPayments: [], load: loadMock, ...gate });

  it('criterion 2 (allowance): loading, not "No pending payments", while fetching', () => {
    seed(FETCHING);
    render(<AllowanceLandingScreen />);
    expectLoadingNotEmpty('No pending payments');
  });

  it('criterion 3 (allowance): API-down renders error + Try Again, not "No pending payments"', () => {
    seed(FAILED);
    render(<AllowanceLandingScreen />);
    expectErrorNotEmpty('No pending payments');
  });

  it('criterion 4 (allowance): loaded-and-empty still says "No pending payments"', () => {
    seed(LOADED_EMPTY);
    render(<AllowanceLandingScreen />);
    expect(screen.getByText('No pending payments')).toBeTruthy();
  });

  it('criterion 6 (allowance): Try Again re-fires the load', () => {
    seed(FAILED);
    render(<AllowanceLandingScreen />);
    loadMock.mockClear();
    fireEvent.press(screen.getByText('Try Again'));
    expect(loadMock).toHaveBeenCalled();
  });
});

describe('Manage Rewards (admin)', () => {
  const seed = (gate: GateFields) =>
    useRewardStore.setState({ rewards: [], load: loadMock, ...gate });

  it('criterion 2 (manage rewards): loading, not "No rewards created yet", while fetching', () => {
    seed(FETCHING);
    render(<ManageRewards />);
    expectLoadingNotEmpty('No rewards created yet');
  });

  it('criterion 3 (manage rewards): API-down renders error + Try Again, not "No rewards created yet"', () => {
    seed(FAILED);
    render(<ManageRewards />);
    expectErrorNotEmpty('No rewards created yet');
  });

  it('criterion 4 (manage rewards): loaded-and-empty still says "No rewards created yet"', () => {
    seed(LOADED_EMPTY);
    render(<ManageRewards />);
    expect(screen.getByText('No rewards created yet')).toBeTruthy();
  });
});
