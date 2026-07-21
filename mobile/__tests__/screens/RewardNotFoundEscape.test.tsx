/**
 * D4 — the two dead-end "Reward not found" screens
 * (docs/sweeps/GROUP_D_PROD_READINESS_RECON.md §B2/B3, Class 3).
 *
 * Both screens early-returned a bare "Reward not found" with NO header and
 * NO back affordance. With edge-swipe disabled app-wide
 * (gestureEnabled:false on all stacks), a user who tapped a push for a
 * deleted reward could only force-quit. The not-found state itself is
 * correct — it just has to be escapable.
 *
 *   criterion 1: (app)/rewards/[id] not-found has a header + working Back
 *   criterion 2: (admin)/rewards/edit/[id] same
 *   criterion 3: Back uses goBackOrFallback — real history → router.back();
 *                none (deep link / cold start) → the rewards list fallback
 *   criterion 4: the valid-reward path is unchanged (regression)
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

const mockRouter = {
  back: jest.fn(),
  navigate: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  canGoBack: jest.fn(() => true),
};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: 'missing-id' }),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()), dispatch: jest.fn() }),
  useFocusEffect: jest.fn(),
}));

import RewardDetail from '../../app/(app)/rewards/[id]';
import EditReward from '../../app/(admin)/rewards/edit/[id]';
import { useRewardStore } from '../../src/stores/rewardStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Reward } from '../../src/mocks/rewards';
import type { Profile } from '../../src/types';

const kid = {
  id: 'kid-1',
  name: 'Jack',
  role: 'member',
  pointsBalance: 100,
} as unknown as Profile;

const reward: Reward = {
  id: 'missing-id',
  name: 'Ice Cream Trip',
  icon: '🍦',
  description: 'A trip for ice cream',
  assignedUsers: [],
  userPricing: { __all__: 50 },
  imageUrl: null,
  limitType: 'per_user',
  limitPeriod: 'weekly',
  limitCount: 0,
  requiresScheduling: false,
  requiresApproval: false,
  isActive: true,
  createdAt: '2026-07-01T00:00:00Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRouter.canGoBack.mockReturnValue(true);
  useProfileStore.setState({ activeProfile: kid, profiles: [kid] });
  useRewardStore.setState({
    rewards: [],
    redemptions: [],
    loading: false,
    loaded: true,
    error: null,
  });
});

describe('(app)/rewards/[id] — not-found escape', () => {
  it('criterion 1: not-found shows "Reward not found" WITH a Back affordance that pops history', () => {
    render(<RewardDetail />);

    expect(screen.getByText('Reward not found')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('criterion 3: with no history (deep link), Back lands on the rewards list', () => {
    mockRouter.canGoBack.mockReturnValue(false);
    render(<RewardDetail />);

    fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.navigate).toHaveBeenCalledWith('/(app)/rewards');
  });

  it('criterion 4: a valid reward renders the detail screen, not the not-found state', () => {
    useRewardStore.setState({ rewards: [reward] });
    render(<RewardDetail />);

    expect(screen.queryByText('Reward not found')).toBeNull();
    expect(screen.getAllByText('Ice Cream Trip').length).toBeGreaterThan(0);
  });
});

describe('(admin)/rewards/edit/[id] — not-found escape', () => {
  it('criterion 2: not-found shows "Reward not found" WITH a Back affordance that pops history', () => {
    render(<EditReward />);

    expect(screen.getByText('Reward not found')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('criterion 3: with no history (deep link), Back lands on Manage Rewards', () => {
    mockRouter.canGoBack.mockReturnValue(false);
    render(<EditReward />);

    fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.navigate).toHaveBeenCalledWith('/(admin)/rewards');
  });

  it('criterion 4: a valid reward renders the edit form, not the not-found state', () => {
    useRewardStore.setState({ rewards: [reward] });
    render(<EditReward />);

    expect(screen.queryByText('Reward not found')).toBeNull();
    expect(screen.getByDisplayValue('Ice Cream Trip')).toBeTruthy();
  });
});
