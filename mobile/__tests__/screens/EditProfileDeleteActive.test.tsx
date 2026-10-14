/**
 * Sweep S-11 (iOS + Android) — deleting the profile in use left the app
 * running as a ghost ("Hi, there", the deleted avatar, kid actions). It now
 * returns to profile selection; deleting someone else still just goes back.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockRouter = {
  push: jest.fn(),
  back: jest.fn(),
  replace: jest.fn(),
  navigate: jest.fn(),
  canGoBack: () => true,
};
let mockId = 'mom';
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: mockId }),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()) }),
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
  launchCameraAsync: jest.fn(() => Promise.resolve({ canceled: true })),
  launchImageLibraryAsync: jest.fn(() => Promise.resolve({ canceled: true })),
}));
jest.mock('../../src/stores/profileRefresh', () => ({
  __esModule: true,
  refreshProfilesFromServer: jest.fn(() => Promise.resolve()),
}));

import EditProfile from '../../app/(app)/profile/edit';
import { useProfileStore } from '../../src/stores';
import type { Profile } from '../../src/types';

const base = {
  avatarUrl: null,
  avatarColor: '#8B5CF6',
  dateOfBirth: '1985-01-01',
  totalXp: 0,
  currentLevel: 1,
  pointsBalance: 0,
  earnedToday: 0,
  isActive: true,
  coppaConsentGiven: true,
  notificationsEnabled: true,
  pin: null,
  hasPinSet: true,
};
const mom = { ...base, id: 'mom', name: 'Mom', role: 'admin' } as Profile;
const dad = { ...base, id: 'dad', name: 'Dad', role: 'admin' } as Profile;
const deleteProfile = jest.fn(() => Promise.resolve());

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ profiles: [mom, dad], activeProfile: mom, deleteProfile } as never);
});

async function deleteViaUi() {
  render(<EditProfile />);
  fireEvent.press(screen.getByLabelText('Delete Profile'));
  const del = await screen.findAllByText('Delete');
  fireEvent.press(del[del.length - 1]);
  await waitFor(() => expect(deleteProfile).toHaveBeenCalled());
}

it('deleting the profile in use goes back to choosing a profile', async () => {
  mockId = 'mom';
  await deleteViaUi();
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/profile-select'));
});

it('deleting a different profile just goes back', async () => {
  mockId = 'dad';
  await deleteViaUi();
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  expect(mockRouter.replace).not.toHaveBeenCalledWith('/profile-select');
});
