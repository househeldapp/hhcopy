/**
 * Master-PIN recovery, the last step: the code was right but the new PIN was
 * refused (D-4: a master PIN can't equal a parent's personal PIN).
 *
 * Seen on the Android re-walk: every failure here was titled "Invalid or
 * expired code", so the parent read "Invalid or expired code: The master PIN
 * can't be the same as a parent's personal PIN" with a perfectly good code,
 * and the pad stayed full. A refused PIN is now said on the pad, which clears,
 * and the code title is kept for code failures.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

// jest.mock calls below are hoisted above these imports by babel-jest.
import AdminLayout from '../../app/(admin)/_layout';
import * as auth from '../../src/services/auth';
import { useProfileStore } from '../../src/stores/profileStore';
import { useToastStore } from '../../src/stores/toastStore';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useGlobalSearchParams: () => ({ recover: '1' }),
  useSegments: () => [],
  usePathname: () => '/',
  useFocusEffect: jest.fn(),
  Stack: Object.assign(() => null, { Screen: () => null }),
}));

jest.mock('../../src/services/adminToken', () => ({
  __esModule: true,
  getAdminToken: jest.fn(() => Promise.resolve(null)),
  setAdminToken: jest.fn(() => Promise.resolve()),
  clearAdminToken: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../src/components/subscription/SubscriptionLapsedBanner', () => ({
  SubscriptionLapsedBanner: () => null,
}));

jest.mock('../../src/services/auth', () => ({
  ...jest.requireActual('../../src/services/auth'),
  requestMasterPinRecovery: jest.fn(() => Promise.resolve()),
  confirmMasterPinRecovery: jest.fn(),
}));

const mockedConfirm = auth.confirmMasterPinRecovery as jest.Mock;
const REFUSED =
  "The master PIN can't be the same as a parent's personal PIN. Choose a different one.";

beforeEach(() => {
  jest.clearAllMocks();
  // mockReset, not just clear: a queued Once value left unused by one test
  // would otherwise answer the next test's request.
  mockedConfirm.mockReset();
  useToastStore.setState({ visible: false, message: '', type: 'info', durationMs: undefined });
  useProfileStore.setState({
    profiles: [],
    activeProfile: null,
    household: { id: 'h1', name: 'Benmore House' } as never,
  });
});

const reachNewPinStep = async () => {
  render(<AdminLayout />);
  fireEvent.changeText(await screen.findByPlaceholderText('you@example.com'), 'parent@example.com');
  fireEvent.press(screen.getByText('Send reset code'));
  fireEvent.changeText(await screen.findByPlaceholderText('123456'), '515728');
  fireEvent.press(screen.getByText('Continue'));
  await screen.findByText('Set new master PIN');
};

const typePin = (digits: string) => {
  for (const d of digits) fireEvent.press(screen.getByText(d));
};

it('a refused new PIN is explained on the pad, not as a bad code', async () => {
  mockedConfirm.mockRejectedValue({ response: { status: 400, data: { new_pin: [REFUSED] } } });
  await reachNewPinStep();

  typePin('1357');

  await waitFor(() => expect(screen.getByText(REFUSED)).toBeTruthy());
  expect(useToastStore.getState().message).not.toMatch(/Invalid or expired code/);
  // Still on the new-PIN step, so the parent can pick another PIN with the same code.
  expect(screen.getByText('Set new master PIN')).toBeTruthy();
});

it('the pad clears after a refused PIN, so the next PIN can be typed straight away', async () => {
  mockedConfirm
    .mockRejectedValueOnce({ response: { status: 400, data: { new_pin: [REFUSED] } } })
    .mockResolvedValueOnce(undefined);
  await reachNewPinStep();

  typePin('1357');
  await waitFor(() => expect(screen.getByText(REFUSED)).toBeTruthy());
  typePin('8642');

  await waitFor(() =>
    expect(mockedConfirm).toHaveBeenLastCalledWith('parent@example.com', '515728', '8642')
  );
});

it('a rejected code keeps the code title (control)', async () => {
  mockedConfirm.mockRejectedValue({ response: { status: 400, data: ['Invalid reset code'] } });
  await reachNewPinStep();

  typePin('8642');

  await waitFor(() =>
    expect(useToastStore.getState().message).toBe('Invalid or expired code: Invalid reset code')
  );
});

it('no response at all is not blamed on the code', async () => {
  mockedConfirm.mockRejectedValue(new Error('Network Error'));
  await reachNewPinStep();

  typePin('8642');

  await waitFor(() =>
    expect(useToastStore.getState().message).toBe(
      'Could not reset the master PIN: Check your connection and try again.'
    )
  );
});
