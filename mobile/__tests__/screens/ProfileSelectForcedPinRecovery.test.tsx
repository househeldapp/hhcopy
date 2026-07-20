/**
 * FORCED-PIN modal trap — recovery path on save failure
 * (docs/sweeps/FORCED_PIN_MODAL_TRAP_RECON.md).
 *
 * The mandatory personal-PIN modal (Bryson #7) is non-cancellable by design.
 * When the save PATCH failed on a DEAD session (resumed half-finished signup,
 * refresh token rejected), the user was trapped: error shown, retry 401s
 * forever, no exit but force-quit. These tests pin the recovery contract:
 *   1. session-dead (401 + stored refresh token gone) → sign out to login,
 *   2. transient failures stay retryable in place and NEVER log out,
 *   3. after re-auth, forced-create re-fires and a live-token save enters,
 *   4. any mandatory-create save failure surfaces a "Sign out" escape link,
 *   5. no failure path ever reaches /(app) without the PIN landing (#7).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => {
  const router = {
    replace: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    setParams: jest.fn(),
  };
  return { __esModule: true, useRouter: () => router, __router: router };
});
jest.mock('../../src/services/push', () => ({
  __esModule: true,
  shouldShowNotificationPrompt: () => false,
}));
jest.mock('../../src/services/api', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/services/api'),
  getRefreshToken: jest.fn(),
}));
jest.mock('../../src/utils/apiErrorAlert', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/utils/apiErrorAlert'),
  showAlert: jest.fn(),
}));

import ProfileSelect from '../../app/profile-select';
import { getRefreshToken } from '../../src/services/api';
import { showAlert } from '../../src/utils/apiErrorAlert';
import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Profile } from '../../src/types';

const { __router: router } = jest.requireMock('expo-router') as {
  __router: { replace: jest.Mock; push: jest.Mock };
};

const mockedGetRefreshToken = getRefreshToken as jest.Mock;
const mockedShowAlert = showAlert as jest.Mock;

const pinlessAdmin = {
  id: 'admin-1',
  name: 'Mom',
  role: 'admin',
  pin: null,
  hasPinSet: false,
  avatarUrl: null,
  avatarColor: '#B39CD0',
  currentLevel: 1,
  pointsBalance: 0,
  totalXp: 0,
} as unknown as Profile;

const mockSetProfilePin = jest.fn();
const mockLogout = jest.fn();

// An error shaped the way the api client rejects after the refresh
// interceptor gives up: AxiosError with the original request's 401.
const axios401 = () =>
  Object.assign(new Error('Request failed with status code 401'), {
    isAxiosError: true,
    response: { status: 401 },
  });

const networkError = () => Object.assign(new Error('Network Error'), { isAxiosError: true });

function enterPin(digits: string) {
  for (const d of digits) {
    fireEvent.press(screen.getByText(d));
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLogout.mockResolvedValue(undefined);
  useAuthStore.setState({
    isAuthenticated: false,
    loading: false,
    user: null,
    logout: mockLogout,
  });
  useProfileStore.setState({
    profiles: [pinlessAdmin],
    activeProfile: null,
    household: { id: 'h1', name: 'Smith Family' } as never,
    setProfilePin: mockSetProfilePin,
  });
});

async function driveToConfirmAndSubmit(pin = '1234') {
  fireEvent.press(screen.getByText('Mom'));
  expect(screen.getByText('Create Your Personal PIN')).toBeTruthy();
  enterPin(pin);
  await screen.findByText('Confirm Your Personal PIN');
  enterPin(pin);
}

describe('forced-PIN modal — recovery on save failure', () => {
  it('criterion 1: session-dead (401 + no stored refresh token) signs out to login, never trapped, never enters the app', async () => {
    mockSetProfilePin.mockRejectedValue(axios401());
    mockedGetRefreshToken.mockResolvedValue(null); // definitive: interceptor cleared the pair
    render(<ProfileSelect />);

    await driveToConfirmAndSubmit();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(auth)/login'));
    expect(mockLogout).toHaveBeenCalled();
    // Session-expired copy, NOT the misleading connection copy.
    expect(mockedShowAlert).toHaveBeenCalledWith(
      'Session Expired',
      'Your session expired — please sign in again.'
    );
    expect(
      screen.queryByText('Could not save the new PIN. Check your connection and try again.')
    ).toBeNull();
    // The modal is gone — no trap.
    expect(screen.queryByText('Create Your Personal PIN')).toBeNull();
    // #7: never into the app.
    expect(router.replace).not.toHaveBeenCalledWith('/(app)');
    // 15s per-test budget: ~2s locally but ~12s on slow CI runners, which
    // blows jest's 5s default and flakes the run (global timeout untouched).
  }, 15000);

  it('criterion 2: a network error stays in the modal, does NOT log out, and retry-in-place succeeds', async () => {
    mockSetProfilePin.mockRejectedValueOnce(networkError());
    render(<ProfileSelect />);

    await driveToConfirmAndSubmit();

    await screen.findByText('Could not save the new PIN. Check your connection and try again.');
    expect(screen.getByText('Create Your Personal PIN')).toBeTruthy();
    expect(mockLogout).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();

    // Retry in place: connection is back, the same modal completes the flow.
    mockSetProfilePin.mockResolvedValueOnce(undefined);
    enterPin('1234');
    await screen.findByText('Confirm Your Personal PIN');
    enterPin('1234');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(app)'));
  });

  it('criterion 2 (recoverable-401 guard): a 401 with the refresh pair still stored does NOT log out', async () => {
    // Transient refresh failure: the interceptor kept the stored pair, so
    // this 401 is retryable — kicking the user out here would be wrong.
    mockSetProfilePin.mockRejectedValue(axios401());
    mockedGetRefreshToken.mockResolvedValue('still-stored-refresh-token');
    render(<ProfileSelect />);

    await driveToConfirmAndSubmit();

    // Server responded (401) → the honest server-rejection copy, not the
    // connection copy (criterion 6 of the first-set exemption fix).
    await screen.findByText(
      'Could not save the new PIN. Please try again, or sign out and back in.'
    );
    expect(mockLogout).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByText('Create Your Personal PIN')).toBeTruthy();
  });

  it('criterion 3: after the session-dead sign-out, re-auth re-fires forced-create and a live-token save enters the app', async () => {
    // Leg 1 — dead session: save 401s, pair cleared, user routed to login.
    mockSetProfilePin.mockRejectedValueOnce(axios401());
    mockedGetRefreshToken.mockResolvedValue(null);
    const first = render(<ProfileSelect />);
    await driveToConfirmAndSubmit();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(auth)/login'));
    first.unmount();
    router.replace.mockClear();

    // Leg 2 — post-re-login: profile-select mounts again, hasPinSet is STILL
    // false (the PIN never landed), so the forced-create gate re-fires; the
    // save now lands with the fresh token and the parent enters.
    mockSetProfilePin.mockResolvedValueOnce(undefined);
    render(<ProfileSelect />);
    await driveToConfirmAndSubmit();
    await waitFor(() =>
      expect(mockSetProfilePin).toHaveBeenCalledWith('admin-1', '1234', {
        silentOnAdminRequired: true,
      })
    );
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(app)'));
  });

  it('criterion 4: a "Sign out" escape appears after a mandatory-create save failure and routes to login', async () => {
    mockSetProfilePin.mockRejectedValue(new Error('admin_token_required'));
    render(<ProfileSelect />);

    fireEvent.press(screen.getByText('Mom'));
    // Before any failure: no Cancel (by design) and no in-modal Sign out
    // either — the only 'Sign out' text is the screen's top-bar link, which
    // sits UNDER the native modal and is unreachable while it is up.
    expect(screen.queryByText('Cancel')).toBeNull();
    expect(screen.getAllByText('Sign out')).toHaveLength(1);

    enterPin('1234');
    await screen.findByText('Confirm Your Personal PIN');
    enterPin('1234');
    await screen.findByText('Could not save the new PIN. Check your connection and try again.');

    // The escape link renders inside the modal (second 'Sign out' in the tree).
    const links = screen.getAllByText('Sign out');
    expect(links).toHaveLength(2);
    fireEvent.press(links[1]);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(auth)/login'));
    expect(mockLogout).toHaveBeenCalled();
  });

  it('criterion 5: no failure or escape path ever reaches /(app) with hasPinSet=false (#7 invariant)', async () => {
    mockSetProfilePin.mockRejectedValue(networkError());
    render(<ProfileSelect />);

    // Failed save → stays out.
    await driveToConfirmAndSubmit();
    await screen.findByText('Could not save the new PIN. Check your connection and try again.');
    expect(router.replace).not.toHaveBeenCalledWith('/(app)');

    // Sign-out escape → login, still not the app. Index 1 = the in-modal
    // escape link (index 0 is the top-bar link under the modal).
    fireEvent.press(screen.getAllByText('Sign out')[1]);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(auth)/login'));
    expect(router.replace).not.toHaveBeenCalledWith('/(app)');
  });
});
