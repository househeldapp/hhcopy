/**
 * Sweep S-18 — the scheduled reward's time.
 *
 * Android: picking a time sent "4:38 PM", which the server rejected (400,
 * no message) — a kid who picked a time could never redeem. iOS: an
 * untouched time wheel sent nothing, so the server stored NULL and the
 * parent saw "11:59 PM". The app now sends the wheel's time as HH:mm either
 * way, and the date as the local calendar day.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'movie' }),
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

async function scheduleAndConfirm({ pickTime }: { pickTime: boolean }) {
  render(<RewardDetail />);
  fireEvent.press(screen.getByText('Schedule & Redeem'));
  fireEvent.press(await screen.findByText('pick-date'));
  if (pickTime) fireEvent.press(screen.getByText('pick-time'));
  fireEvent.press(screen.getByText('Continue'));
  const confirm = await screen.findAllByText('Confirm Redemption');
  fireEvent.press(confirm[confirm.length - 1]);
  await screen.findByText('Sent for approval!');
}

describe('scheduled reward — what is sent', () => {
  it('sends a picked time as HH:mm and the date as the local day', async () => {
    await scheduleAndConfirm({ pickTime: true });
    expect(redeemReward).toHaveBeenCalledWith('movie', 'kid-1', '2026-10-15', '16:38', undefined);
  });

  it('still sends the time the wheel shows when the kid never touches it', async () => {
    await scheduleAndConfirm({ pickTime: false });
    const sentTime = (redeemReward.mock.calls[0] as unknown[])[3];
    expect(sentTime).toMatch(/^\d{2}:\d{2}$/);
  });
});
