/**
 * Sweep S-17, the app half: a scheduled reward always takes the schedule step
 * and is always sent for approval, whatever its stored requiresApproval says.
 *
 * The screen used to gate scheduling on `requiresApproval && requiresScheduling`
 * ("Decision 3"), so a stored scheduling-on / approval-off reward (pre-#801
 * rows, onboarding rows, the model defaults) showed "Instant redemption", sent
 * no date, and was fulfilled at once by the server. The server now rejects that
 * (no date) and reports the effective flag; this screen derives the same rule.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

// Which reward the screen opens; set per test before render.
let mockRewardId = 'movie';
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ id: mockRewardId }),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()), dispatch: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
// The native pickers are replaced by buttons that report a fixed choice.
jest.mock('../../src/components/ui', () => {
  const actual = jest.requireActual('../../src/components/ui');
  const { createElement } = jest.requireActual('react');
  const { Pressable, Text } = jest.requireActual('react-native');
  const pick =
    (label: string, value: Date) =>
    ({ onChange }: { onChange: (d: Date) => void }) =>
      createElement(
        Pressable,
        { onPress: () => onChange(value) },
        createElement(Text, null, label)
      );
  return {
    ...actual,
    // Local midnight on 15 Oct: east of UTC, toISOString() says the 14th.
    CalendarDatePicker: pick('pick-date', new Date(2026, 9, 15, 0, 0)),
    DateWheelPicker: pick('pick-time', new Date(2026, 9, 13, 16, 38)),
  };
});

import RewardDetail from '../../app/(app)/rewards/[id]';
import { useRewardStore } from '../../src/stores/rewardStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Reward } from '../../src/mocks/rewards';
import type { Profile } from '../../src/types';

const kid = { id: 'kid-1', name: 'Emma', role: 'member', pointsBalance: 300 } as unknown as Profile;
const movie: Reward = {
  id: 'movie',
  name: 'Movie Night Pick',
  icon: '🎬',
  description: '',
  assignedUsers: [],
  userPricing: { __all__: 20 },
  imageUrl: null,
  limitType: 'per_user',
  limitPeriod: 'unlimited',
  limitCount: 0,
  requiresScheduling: true,
  requiresApproval: true,
  isActive: true,
  createdAt: '2026-07-01T00:00:00Z',
};

const redeemReward = jest.fn(() => Promise.resolve());

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ activeProfile: kid, profiles: [kid] });
  useRewardStore.setState({
    rewards: [movie],
    redemptions: [],
    loading: false,
    loaded: true,
    error: null,
    redeemReward,
    refreshRedemptions: jest.fn(() => Promise.resolve()),
  } as never);
});

const legacy: Reward = {
  ...movie,
  id: 'legacy',
  requiresScheduling: true,
  requiresApproval: false,
};
const instant: Reward = {
  ...movie,
  id: 'instant',
  requiresScheduling: false,
  requiresApproval: false,
};

function show(reward: Reward) {
  mockRewardId = reward.id;
  useRewardStore.setState({ rewards: [reward] } as never);
  render(<RewardDetail />);
}

describe('S-17: a scheduled reward is never instant', () => {
  it('a legacy scheduling-on / approval-off reward shows scheduling AND approval', () => {
    show(legacy);
    expect(screen.getByText('Scheduling required')).toBeTruthy();
    expect(screen.getByText('Requires parent approval')).toBeTruthy();
    expect(screen.getByText('Schedule & Redeem')).toBeTruthy();
    expect(screen.queryByText('Instant redemption')).toBeNull();
    expect(screen.queryByText('Redeem Now')).toBeNull();
  });

  it('and redeeming it sends a date and lands on "Sent for approval!", never "Redeemed!"', async () => {
    show(legacy);
    fireEvent.press(screen.getByText('Schedule & Redeem'));
    fireEvent.press(await screen.findByText('pick-date'));
    fireEvent.press(screen.getByText('Continue'));
    const confirm = await screen.findAllByText('Confirm Redemption');
    fireEvent.press(confirm[confirm.length - 1]);
    await screen.findByText('Sent for approval!');
    expect(screen.queryByText('Redeemed!')).toBeNull();
    const [, , sentDate] = redeemReward.mock.calls[0] as unknown[];
    expect(sentDate).toBe('2026-10-15');
  });

  it('control: an unscheduled, no-approval reward is still instant', async () => {
    show(instant);
    expect(screen.getByText('Instant redemption')).toBeTruthy();
    expect(screen.queryByText('Requires parent approval')).toBeNull();
    fireEvent.press(screen.getByText('Redeem Now'));
    const confirm = await screen.findAllByText('Confirm Redemption');
    fireEvent.press(confirm[confirm.length - 1]);
    await screen.findByText('Redeemed!');
    const [, , sentDate] = redeemReward.mock.calls[0] as unknown[];
    expect(sentDate).toBeUndefined();
  });
});
