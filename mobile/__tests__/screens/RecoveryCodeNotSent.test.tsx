/**
 * Master-PIN recovery when the code email can't be sent.
 *
 * The server used to swallow a failed send and answer 200, so the app moved on
 * to "enter the code" for a code that never came. It now answers 503 with
 * "We couldn't send your code…". The app must say so and stay on the email
 * step so the parent can try again.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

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
  requestMasterPinRecovery: jest.fn(),
}));

import AdminLayout from '../../app/(admin)/_layout';
import * as auth from '../../src/services/auth';
import { useProfileStore } from '../../src/stores/profileStore';
import { useToastStore } from '../../src/stores/toastStore';

const mockedRequest = auth.requestMasterPinRecovery as jest.Mock;
const NOT_SENT = "We couldn't send your code. Please try again in a minute.";

beforeEach(() => {
  jest.clearAllMocks();
  useToastStore.setState({ visible: false, message: '', type: 'info', durationMs: undefined });
  useProfileStore.setState({
    profiles: [],
    activeProfile: null,
    household: { id: 'h1', name: 'Benmore House' } as never,
  });
});

const requestCode = async () => {
  render(<AdminLayout />);
  fireEvent.changeText(await screen.findByPlaceholderText('you@example.com'), 'parent@example.com');
  fireEvent.press(screen.getByText('Send reset code'));
};

it("tells the parent the code wasn't sent and stays on the email step", async () => {
  mockedRequest.mockRejectedValue({ response: { status: 503, data: { detail: NOT_SENT } } });

  await requestCode();

  await waitFor(() => expect(useToastStore.getState().message).toBe(`Code not sent: ${NOT_SENT}`));
  expect(screen.getByText('Send reset code')).toBeTruthy();
  expect(screen.queryByPlaceholderText('123456')).toBeNull();
});

it('offline, it says the code was not sent and blames the connection', async () => {
  mockedRequest.mockRejectedValue(new Error('Network Error'));

  await requestCode();

  await waitFor(() =>
    expect(useToastStore.getState().message).toBe(
      "Code not sent: We couldn't send your code. Check your connection and try again."
    )
  );
});

it('a sent code moves on to code entry (control)', async () => {
  mockedRequest.mockResolvedValue(undefined);

  await requestCode();

  expect(await screen.findByPlaceholderText('123456')).toBeTruthy();
});
