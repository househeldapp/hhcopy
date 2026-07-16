/**
 * Bryson #7 — mandatory personal parent PIN at profile-select.
 *
 * Criterion 1: a pinless ADMIN is forced into personal-PIN creation on
 * profile press — no Cancel/skip — and enters only after the PIN write
 * LANDS server-side (awaited setProfilePin; a failed write keeps them out).
 * Criterion 2: the creation copy states personal ≠ master.
 * Criterion 3 (profile-select slice): the signed-in admin's personal PIN is
 * accepted at another profile's gate, additively after the target/master
 * check fails.
 * A pinless MEMBER (kid) still enters directly — the gate is parents-only.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: mockReplace }),
}));
jest.mock('expo-linear-gradient', () => {
  const { View } = jest.requireActual('react-native');
  return { LinearGradient: View };
});
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('../../src/components/notifications/PushPermissionPrompt', () => ({
  PushPermissionPrompt: () => null,
}));
jest.mock('../../src/services/push', () => ({
  shouldShowNotificationPrompt: () => false,
}));
jest.mock('../../src/services/auth', () => ({
  __esModule: true,
  verifyProfilePin: jest.fn(),
  verifyMasterPin: jest.fn(),
}));

import ProfileSelect from '../../app/profile-select';
import * as auth from '../../src/services/auth';
import {
  useAuthStore,
  useProfileStore,
  useChoreStore,
  useRewardStore,
  useGamificationStore,
  useAllowanceStore,
} from '../../src/stores';
import type { Profile } from '../../src/types';

const mockedVerify = auth.verifyProfilePin as jest.Mock;

const mkProfile = (over: Partial<Profile>): Profile =>
  ({
    id: 'p1',
    name: 'Dad',
    role: 'admin',
    avatarUrl: null,
    avatarColor: null,
    dateOfBirth: '',
    totalXp: 0,
    currentLevel: 1,
    pointsBalance: 0,
    earnedToday: 0,
    isActive: true,
    coppaConsentGiven: true,
    notificationsEnabled: true,
    pin: null,
    hasPinSet: false,
    ...over,
  }) as Profile;

let setProfilePin: jest.Mock;

const typePin = (digits: string) => {
  for (const d of digits) {
    fireEvent.press(screen.getByText(d));
  }
};

beforeEach(() => {
  jest.clearAllMocks();
  setProfilePin = jest.fn(() => Promise.resolve());
  useAuthStore.setState({ isAuthenticated: false });
  useProfileStore.setState({
    profiles: [mkProfile({})],
    activeProfile: null,
    household: null,
    setProfilePin,
  });
  useChoreStore.setState({ loadFromApi: jest.fn() });
  useRewardStore.setState({ loadFromApi: jest.fn() });
  useGamificationStore.setState({ loadFromApi: jest.fn() });
  useAllowanceStore.setState({ loadFromApi: jest.fn() });
});

describe('ProfileSelect — mandatory personal-PIN creation (criterion 1)', () => {
  it('forces a pinless admin into personal-PIN creation with no Cancel', () => {
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Dad'));

    expect(screen.getByText('Create Your Personal PIN')).toBeTruthy();
    // Criterion 2: copy states personal ≠ master.
    expect(
      screen.getByText(
        'Every parent needs a personal PIN — this is your own PIN, different from your household master PIN.'
      )
    ).toBeTruthy();
    // No skip path.
    expect(screen.queryByText('Cancel')).toBeNull();
    // Not entered yet.
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('enters only after the PIN write lands server-side (set → confirm → await)', async () => {
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Dad'));

    typePin('1111');
    await waitFor(() => expect(screen.getByText('Confirm Your Personal PIN')).toBeTruthy());
    typePin('1111');

    // silentOnAdminRequired: the save runs inside a native modal, where the
    // admin re-prompt can't present on iOS — the flag makes an admin-403
    // reject (surfaced below) instead of hanging the confirm step forever.
    await waitFor(() =>
      expect(setProfilePin).toHaveBeenCalledWith('p1', '1111', { silentOnAdminRequired: true })
    );
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(app)'));
  });

  it('a FAILED PIN write keeps the parent out (no entry, error surfaced)', async () => {
    setProfilePin.mockRejectedValue(new Error('PATCH failed'));
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Dad'));

    typePin('1111');
    await waitFor(() => expect(screen.getByText('Confirm Your Personal PIN')).toBeTruthy());
    typePin('1111');

    await waitFor(() =>
      expect(
        screen.getByText('Could not save the new PIN. Check your connection and try again.')
      ).toBeTruthy()
    );
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('a pinless MEMBER still enters directly — the gate is parents-only', () => {
    useProfileStore.setState({
      profiles: [mkProfile({ id: 'k1', name: 'Emma', role: 'member' })],
    });
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Emma'));

    expect(screen.queryByText('Create Your Personal PIN')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/(app)');
  });

  it('an admin WITH a PIN gets the normal Enter PIN gate (not creation)', () => {
    useProfileStore.setState({
      profiles: [mkProfile({ hasPinSet: true })],
    });
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Dad'));

    expect(screen.getByText('Enter PIN')).toBeTruthy();
    expect(screen.queryByText('Create Your Personal PIN')).toBeNull();
  });
});

describe('ProfileSelect — signed-in admin personal PIN accepted (criterion 3)', () => {
  it("accepts the active admin's personal PIN at another profile's gate after the target check fails", async () => {
    const admin = mkProfile({ id: 'a1', name: 'Dad', hasPinSet: true });
    const kid = mkProfile({ id: 'k1', name: 'Emma', role: 'member', hasPinSet: true });
    useProfileStore.setState({ profiles: [admin, kid], activeProfile: admin });
    // Target (kid) verify fails, active admin's personal PIN succeeds.
    mockedVerify.mockImplementation((profileId: string) => Promise.resolve(profileId === 'a1'));

    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Emma'));
    expect(screen.getByText('Enter PIN')).toBeTruthy();

    typePin('1111');

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(app)'));
    expect(mockedVerify).toHaveBeenCalledWith('k1', '1111');
    expect(mockedVerify).toHaveBeenCalledWith('a1', '1111');
  });

  it('a wrong PIN everywhere still reads Incorrect PIN (no entry)', async () => {
    const admin = mkProfile({ id: 'a1', name: 'Dad', hasPinSet: true });
    const kid = mkProfile({ id: 'k1', name: 'Emma', role: 'member', hasPinSet: true });
    useProfileStore.setState({ profiles: [admin, kid], activeProfile: admin });
    mockedVerify.mockResolvedValue(false);

    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Emma'));
    typePin('0000');

    await waitFor(() => expect(screen.getByText('Incorrect PIN')).toBeTruthy());
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
