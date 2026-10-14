/**
 * Sweep S-07 (iOS + Android) — the Profile tab's "This week" card stayed at
 * its old value after an auto-approved completion (Android: "3 of 38 effort
 * done" across tab switches) and only moved after an unrelated profile save.
 * The card reads the profile row; completing a chore deliberately doesn't
 * refetch it (that raced the completion), so the tab refetches on focus.
 */
import React from 'react';
import { render } from '@testing-library/react-native';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    __esModule: true,
    useRouter: () => ({
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      navigate: jest.fn(),
    }),
    useLocalSearchParams: () => ({}),
    useNavigation: () => ({ addListener: jest.fn(() => jest.fn()) }),
    // Run the focus callback once on mount, as a screen gaining focus does.
    useFocusEffect: (cb: () => void) => useEffect(cb, []),
  };
});
const mockRefresh = jest.fn(() => Promise.resolve());
jest.mock('../../src/stores/profileRefresh', () => ({
  __esModule: true,
  refreshProfilesFromServer: () => mockRefresh(),
}));

import ProfileTab from '../../app/(app)/profile/index';
import { useProfileStore } from '../../src/stores';

const emma = {
  id: 'emma',
  name: 'Emma',
  role: 'member',
  avatarUrl: null,
  avatarColor: '#F59E0B',
  totalXp: 1240,
  currentLevel: 13,
  pointsBalance: 300,
  earnedToday: 0,
  pin: null,
  hasPinSet: true,
  notificationsEnabled: true,
  periodProgress: { numerator: 3, denominator: 38 },
} as never;

it('refetches the profile row when the Profile tab is opened', () => {
  useProfileStore.setState({ activeProfile: emma, profiles: [emma] } as never);
  render(<ProfileTab />);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
});
