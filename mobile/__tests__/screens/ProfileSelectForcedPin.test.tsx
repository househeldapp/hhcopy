/**
 * FORCED-PIN fix Part 2 — profile-select's mandatory personal-PIN creation
 * (Bryson #7 + #3 flow) must never silently hang on the confirm step.
 *
 * The production bug: the PIN-save PATCH 403'd (admin_token_required) on
 * fresh signups and the awaited admin re-prompt could not present over the
 * native modal on iOS, so the save promise never settled and the confirm
 * screen froze with zero feedback. These tests pin the new contract:
 *   - a submitting indicator while the save is in flight (no dead keypad),
 *   - any failure surfaces the retry error (never a silent stall),
 *   - the save opts out of the un-presentable admin re-prompt
 *     (silentOnAdminRequired), and success still routes into the app.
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

import ProfileSelect from '../../app/profile-select';
import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Profile } from '../../src/types';

const { __router: router } = jest.requireMock('expo-router') as {
  __router: { replace: jest.Mock; push: jest.Mock };
};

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

function enterPin(digits: string[]) {
  for (const d of digits) {
    fireEvent.press(screen.getByText(d));
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ isAuthenticated: false, loading: false, user: null });
  useProfileStore.setState({
    profiles: [pinlessAdmin],
    activeProfile: null,
    household: { id: 'h1', name: 'Smith Family' } as never,
    setProfilePin: mockSetProfilePin,
  });
});

async function driveToConfirmStep() {
  render(<ProfileSelect />);
  fireEvent.press(screen.getByText('Mom'));
  expect(screen.getByText('Create Your Personal PIN')).toBeTruthy();
  enterPin(['1', '2', '3', '4']);
  await screen.findByText('Confirm Your Personal PIN');
}

describe('forced personal-PIN creation — confirm step', () => {
  it('shows a submitting indicator while the PIN save is in flight (never a dead keypad)', async () => {
    let resolveSave!: () => void;
    mockSetProfilePin.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          resolveSave = resolve;
        })
    );
    await driveToConfirmStep();

    enterPin(['1', '2', '3', '4']);

    await screen.findByTestId('pin-submit-spinner');
    // Save resolves → spinner clears and the user enters the app.
    resolveSave();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(app)'));
    expect(screen.queryByTestId('pin-submit-spinner')).toBeNull();
  });

  it('opts the save out of the admin re-prompt (silentOnAdminRequired) so it can never hang', async () => {
    mockSetProfilePin.mockResolvedValue(undefined);
    await driveToConfirmStep();

    enterPin(['1', '2', '3', '4']);

    await waitFor(() =>
      expect(mockSetProfilePin).toHaveBeenCalledWith('admin-1', '1234', {
        silentOnAdminRequired: true,
      })
    );
  });

  it('surfaces the retry error and returns to the set step when the save fails', async () => {
    mockSetProfilePin.mockRejectedValue(new Error('admin_token_required'));
    await driveToConfirmStep();

    enterPin(['1', '2', '3', '4']);

    await screen.findByText('Could not save the new PIN. Check your connection and try again.');
    expect(screen.getByText('Create Your Personal PIN')).toBeTruthy();
    expect(screen.queryByTestId('pin-submit-spinner')).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  // D-4: the server refuses a parent PIN equal to the master PIN (400, with
  // the reason on `pin`). The parent must see that reason, not "try again".
  it('shows the server reason when the PIN is refused (same as the master PIN)', async () => {
    mockSetProfilePin.mockRejectedValue({
      response: {
        status: 400,
        data: {
          pin: ["Your personal PIN can't be the same as the master PIN. Choose a different one."],
        },
      },
    });
    await driveToConfirmStep();

    enterPin(['1', '2', '3', '4']);

    await screen.findByText(
      "Your personal PIN can't be the same as the master PIN. Choose a different one."
    );
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('still rejects mismatched PINs locally without calling the API', async () => {
    await driveToConfirmStep();

    enterPin(['9', '9', '9', '9']);

    await screen.findByText('PINs do not match');
    expect(mockSetProfilePin).not.toHaveBeenCalled();
  });
});
