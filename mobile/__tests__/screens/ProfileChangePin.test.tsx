/**
 * Smoke PIN (PIN_POST_RESET_RECON) — the profile screen's change-PIN flow.
 *
 * Fix B: the "current PIN" gate is now SERVER-FIRST (auth.verifyProfilePin)
 * with profile/edit.tsx's exact catch discipline — lockout → formatted
 * message (no fallback), network error → the intentional S-1 local
 * fallback. The old local-only check compared against session ghosts
 * (null on a cold session) and rejected every correct PIN.
 *
 * Fix A: the confirm step AWAITS setProfilePin — success is only reported
 * once the server write has landed; a failed write surfaces an error and
 * never shows "PIN updated".
 *
 * (The profile-select reset chain gets the same awaited shape; that screen
 * is device-gated — see the PR notes.)
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
// Display-only children irrelevant to the PIN modal — stub to keep the
// test focused (and off the gamification data shapes).
jest.mock('../../src/components/gamification/LevelProgress', () => ({
  LevelProgress: () => null,
}));
jest.mock('../../src/components/gamification/StatsCard', () => ({ StatsCard: () => null }));
jest.mock('../../src/components/rewards/PointsBalanceBar', () => ({
  PointsBalanceBar: () => null,
}));
jest.mock('../../src/components/tutorial/TutorialPopup', () => ({ TutorialPopup: () => null }));
jest.mock('../../src/services/auth', () => ({
  __esModule: true,
  verifyProfilePin: jest.fn(),
}));

import ProfileTab from '../../app/(app)/profile/index';
import * as auth from '../../src/services/auth';
import { useProfileStore, useGamificationStore, useToastStore } from '../../src/stores';
import { PinLockoutError, formatLockoutMessage } from '../../src/utils/pinLockout';
import type { Profile } from '../../src/types';

const mockedVerify = auth.verifyProfilePin as jest.Mock;

const kid = {
  id: 'p1',
  name: 'Emma',
  role: 'member',
  avatarUrl: null,
  dateOfBirth: '',
  totalXp: 0,
  currentLevel: 1,
  pointsBalance: 0,
  earnedToday: 0,
  isActive: true,
  coppaConsentGiven: true,
  notificationsEnabled: true,
  pin: null,
  hasPinSet: true,
} as Profile;

let setProfilePin: jest.Mock;
let showToast: jest.Mock;

const typePin = (digits: string) => {
  for (const d of digits) {
    fireEvent.press(screen.getByText(d));
  }
};

const openChangePin = () => {
  fireEvent.press(screen.getByLabelText('Change PIN'));
  expect(screen.getByText('Enter Current PIN')).toBeTruthy();
};

beforeEach(() => {
  mockedVerify.mockReset();
  setProfilePin = jest.fn(() => Promise.resolve());
  showToast = jest.fn();
  useProfileStore.setState({
    profiles: [kid],
    activeProfile: kid,
    household: null,
    setProfilePin,
  });
  useGamificationStore.setState({ load: jest.fn() });
  useToastStore.setState({ show: showToast });
});

describe('ProfileTab change-PIN — server-first current gate (Fix B)', () => {
  it('criterion 3: a correct current PIN is accepted on a COLD session (server verify)', async () => {
    mockedVerify.mockResolvedValue(true);
    render(<ProfileTab />);
    openChangePin();

    typePin('1234');

    await waitFor(() => expect(screen.getByText('Enter New PIN')).toBeTruthy());
    expect(mockedVerify).toHaveBeenCalledWith('p1', '1234');
  });

  it('a wrong current PIN shows Incorrect PIN and stays on the gate', async () => {
    mockedVerify.mockResolvedValue(false);
    render(<ProfileTab />);
    openChangePin();

    typePin('9999');

    await waitFor(() => expect(screen.getByText('Incorrect PIN')).toBeTruthy());
    expect(screen.getByText('Enter Current PIN')).toBeTruthy();
  });

  it('criterion 4a: lockout surfaces the formatted S1b message, no local fallback', async () => {
    mockedVerify.mockRejectedValue(new PinLockoutError(90));
    render(<ProfileTab />);
    openChangePin();

    typePin('1234');

    await waitFor(() => expect(screen.getByText(formatLockoutMessage(90))).toBeTruthy());
    expect(screen.getByText('Enter Current PIN')).toBeTruthy();
  });

  it('criterion 4b: a network error falls back to the S-1 local validators (unchanged)', async () => {
    mockedVerify.mockRejectedValue(new Error('network down'));
    // Session ghost present (PIN set this session) — the intentional
    // offline fallback accepts it.
    useProfileStore.setState({
      profiles: [{ ...kid, pin: '4321' } as Profile],
      activeProfile: { ...kid, pin: '4321' } as Profile,
    });
    render(<ProfileTab />);
    openChangePin();

    typePin('4321');

    await waitFor(() => expect(screen.getByText('Enter New PIN')).toBeTruthy());
  });
});

describe('ProfileTab change-PIN — awaited write (Fix A)', () => {
  const walkToConfirm = async (newPin: string) => {
    mockedVerify.mockResolvedValue(true);
    render(<ProfileTab />);
    openChangePin();
    typePin('1234');
    await waitFor(() => expect(screen.getByText('Enter New PIN')).toBeTruthy());
    typePin(newPin);
    await waitFor(() => expect(screen.getByText('Confirm New PIN')).toBeTruthy());
  };

  it('criterion 1: success is only reported once the write LANDS (close + toast after resolve)', async () => {
    await walkToConfirm('5678');
    typePin('5678');

    await waitFor(() => expect(setProfilePin).toHaveBeenCalledWith('p1', '5678'));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('PIN updated', 'success'));
    expect(screen.queryByText('Confirm New PIN')).toBeNull(); // modal closed
  });

  it('criterion 1b: a FAILED write surfaces an error and does NOT report success', async () => {
    setProfilePin.mockRejectedValue(new Error('PATCH failed'));
    await walkToConfirm('5678');
    typePin('5678');

    await waitFor(() =>
      expect(
        screen.getByText('Could not save the new PIN. Check your connection and try again.')
      ).toBeTruthy()
    );
    // Back on the new-PIN step, modal still open, no success toast.
    expect(screen.getByText('Enter New PIN')).toBeTruthy();
    expect(showToast).not.toHaveBeenCalled();
  });

  // D-4 re-walk: a parent's PIN equal to the master PIN is refused by the
  // server (400). The screen used to say "check your connection" for it.
  it("D-4: a refused PIN shows the server's reason, not a connection error", async () => {
    setProfilePin.mockRejectedValue({
      response: {
        status: 400,
        data: {
          pin: ["Your personal PIN can't be the same as the master PIN. Choose a different one."],
        },
      },
    });
    await walkToConfirm('1234');
    typePin('1234');

    await waitFor(() =>
      expect(
        screen.getByText(
          "Your personal PIN can't be the same as the master PIN. Choose a different one."
        )
      ).toBeTruthy()
    );
    expect(screen.queryByText(/Check your connection/)).toBeNull();
    expect(screen.getByText('Enter New PIN')).toBeTruthy();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('a server error that is not a 400 does not blame the connection either', async () => {
    setProfilePin.mockRejectedValue({ response: { status: 500, data: '<html>' } });
    await walkToConfirm('5678');
    typePin('5678');

    await waitFor(() =>
      expect(screen.getByText('Could not save the new PIN. Please try again.')).toBeTruthy()
    );
  });
});
