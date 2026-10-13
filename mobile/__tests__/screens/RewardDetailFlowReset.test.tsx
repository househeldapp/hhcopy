/**
 * Sweep S-15 — after one redemption, every other reward showed a fake
 * success ("Redeemed!" / "Sent for approval!") with no redemption made, until
 * a cold restart. expo-router keeps the reward screen mounted and hands it
 * the next reward's id, and the flow's `done` step survived the swap.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

let mockId = 'screen-time';
const mockRouter = {
  back: jest.fn(),
  navigate: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  canGoBack: jest.fn(() => true),
};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: mockId }),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()), dispatch: jest.fn() }),
  useFocusEffect: jest.fn(),
}));

import RewardDetail from '../../app/(app)/rewards/[id]';
import { useRewardStore } from '../../src/stores/rewardStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Reward } from '../../src/mocks/rewards';
import type { Profile } from '../../src/types';

const kid = { id: 'kid-1', name: 'Lily', role: 'member', pointsBalance: 100 } as unknown as Profile;

const reward = (id: string, name: string): Reward => ({
  id,
  name,
  icon: '🎁',
  description: '',
  assignedUsers: [],
  userPricing: { __all__: 10 },
  imageUrl: null,
  limitType: 'per_user',
  limitPeriod: 'unlimited',
  limitCount: 0,
  requiresScheduling: false,
  requiresApproval: false,
  isActive: true,
  createdAt: '2026-07-01T00:00:00Z',
});

const redeemReward = jest.fn(() => Promise.resolve());

beforeEach(() => {
  jest.clearAllMocks();
  mockId = 'screen-time';
  useProfileStore.setState({ activeProfile: kid, profiles: [kid] });
  useRewardStore.setState({
    rewards: [reward('screen-time', 'Extra Screen Time'), reward('movie', 'Movie Night Pick')],
    redemptions: [],
    loading: false,
    loaded: true,
    error: null,
    redeemReward,
    refreshRedemptions: jest.fn(() => Promise.resolve()),
  } as never);
});

async function redeemTheCurrentReward() {
  fireEvent.press(screen.getByText('Redeem Now'));
  // Title and button share the text; the button is the last match.
  const confirm = await screen.findAllByText('Confirm Redemption');
  fireEvent.press(confirm[confirm.length - 1]);
  await screen.findByText('Redeemed!');
}

describe('reward detail — each reward starts at its details', () => {
  it("opening another reward after a redemption doesn't show the last one's success", async () => {
    const { rerender } = render(<RewardDetail />);
    await redeemTheCurrentReward();
    expect(redeemReward).toHaveBeenCalledTimes(1);

    mockId = 'movie';
    rerender(<RewardDetail />);

    expect(screen.queryByText('Redeemed!')).toBeNull();
    expect(screen.getByText('Redeem Now')).toBeTruthy();
    expect(redeemReward).toHaveBeenCalledTimes(1);
  });

  it('"Back to Rewards" resets, so reopening the same reward starts over', async () => {
    render(<RewardDetail />);
    await redeemTheCurrentReward();

    fireEvent.press(screen.getByText('Back to Rewards'));

    expect(mockRouter.navigate).toHaveBeenCalledWith('/(app)/rewards');
    expect(screen.queryByText('Redeemed!')).toBeNull();
    expect(screen.getByText('Redeem Now')).toBeTruthy();
  });
});
