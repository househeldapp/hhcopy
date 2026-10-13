/**
 * Sweep S-06 / S-10 — a kid's own Edit Profile offered Role → Parent and
 * Delete Profile. The server now refuses both for a kid, so the controls are
 * gone from a kid's session; a parent editing the same kid still sees them.
 */
import { render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'kid-1' }),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()) }),
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
  launchCameraAsync: jest.fn(() => Promise.resolve({ canceled: true })),
  launchImageLibraryAsync: jest.fn(() => Promise.resolve({ canceled: true })),
}));

import EditProfile from '../../app/(app)/profile/edit';
import { useProfileStore } from '../../src/stores';
import type { Profile } from '../../src/types';

const base = {
  avatarUrl: null,
  avatarColor: '#8B5CF6',
  dateOfBirth: '2015-01-01',
  totalXp: 0,
  currentLevel: 1,
  pointsBalance: 0,
  earnedToday: 0,
  isActive: true,
  coppaConsentGiven: true,
  notificationsEnabled: true,
  pin: null,
  hasPinSet: false,
};
const kid = { ...base, id: 'kid-1', name: 'Jack', role: 'member' } as Profile;
const parent = { ...base, id: 'parent-1', name: 'Dad', role: 'admin', hasPinSet: true } as Profile;

describe('Edit Profile — role and delete controls', () => {
  it("are hidden in a kid's own session", () => {
    useProfileStore.setState({ profiles: [parent, kid], activeProfile: kid });
    render(<EditProfile />);
    expect(screen.getByText('Edit Profile')).toBeTruthy();
    expect(screen.queryByText('Role')).toBeNull();
    expect(screen.queryByLabelText('Delete Profile')).toBeNull();
  });

  it('are shown to a parent editing the same kid', () => {
    useProfileStore.setState({ profiles: [parent, kid], activeProfile: parent });
    render(<EditProfile />);
    expect(screen.getByText('Role')).toBeTruthy();
    expect(screen.getByLabelText('Delete Profile')).toBeTruthy();
  });
});
