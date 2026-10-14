/**
 * D-4 re-walk: Household Settings → Change Master PIN, new PIN equal to a
 * parent's personal PIN. The server refused it (PATCH /household/ 400), but
 * the screen awaited `changeMasterPin` with no catch: the rejection went
 * unhandled and the parent sat on "Confirm new PIN" with no message.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

import AdminHome from '../../app/(admin)/index';
import * as auth from '../../src/services/auth';
import { useProfileStore } from '../../src/stores';
import type { Household } from '../../src/types';

jest.mock('../../src/services/auth', () => ({
  verifyMasterPin: jest.fn(),
}));

const mockedVerify = auth.verifyMasterPin as jest.Mock;
const REFUSED =
  "The master PIN can't be the same as a parent's personal PIN. Choose a different one.";

const household: Household = {
  id: 'hh-1',
  name: 'Test Fam',
  masterPin: '',
  createdAt: '2026-01-01T00:00:00Z',
  onboardingCompletedAt: '2026-01-02T00:00:00Z',
  timezone: 'America/New_York',
  timezoneManuallySet: false,
  dailyCheckinHour: 8,
};

let changeMasterPin: jest.Mock;

const typePin = (digits: string) => {
  for (const d of digits) fireEvent.press(screen.getByText(d));
};

const walkToConfirm = async (newPin: string) => {
  render(<AdminHome />);
  fireEvent.press(screen.getByLabelText('Change Master PIN'));
  typePin('1234');
  await waitFor(() => expect(screen.getByText('Enter new PIN')).toBeTruthy());
  typePin(newPin);
  await waitFor(() => expect(screen.getByText('Confirm new PIN')).toBeTruthy());
  typePin(newPin);
};

beforeEach(() => {
  mockedVerify.mockReset().mockResolvedValue({ valid: true });
  changeMasterPin = jest.fn(() => Promise.resolve());
  useProfileStore.setState({ profiles: [], household, changeMasterPin });
});

it("shows the server's reason when the new master PIN is refused", async () => {
  changeMasterPin.mockRejectedValue({ response: { status: 400, data: { master_pin: [REFUSED] } } });

  await walkToConfirm('2345');

  await waitFor(() => expect(screen.getByText(REFUSED)).toBeTruthy());
  // Back on the new-PIN step so the parent can pick another one.
  expect(screen.getByText('Enter new PIN')).toBeTruthy();
});

it('says the change failed when the request never got a response', async () => {
  changeMasterPin.mockRejectedValue(new Error('Network Error'));

  await walkToConfirm('2345');

  await waitFor(() =>
    expect(
      screen.getByText('Could not change the master PIN. Check your connection and try again.')
    ).toBeTruthy()
  );
});

it('a successful change still closes the flow (control)', async () => {
  await walkToConfirm('5678');

  await waitFor(() => expect(changeMasterPin).toHaveBeenCalledWith('5678'));
  await waitFor(() => expect(screen.getByLabelText('Change Master PIN')).toBeTruthy());
});
