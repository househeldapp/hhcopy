/**
 * UR #3 PR 2 — household schedule section on admin notification-settings:
 * timezone picker (settable; shows auto-detected vs set-manually state) and
 * the hour-only daily check-in time. Saves go through PATCH /household/
 * (auth.updateHouseholdSettings) and the server response drives the store —
 * the server owns the timezone_manually_set flip.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('@react-native-community/datetimepicker', () => {
  const ReactNative = jest.requireActual('react-native');
  return function MockDateTimePicker() {
    return <ReactNative.View testID="mock-native-picker" />;
  };
});

import NotificationSettings from '../../app/(admin)/notification-settings';
import * as auth from '../../src/services/auth';
import { useProfileStore } from '../../src/stores';
import type { Household } from '../../src/types';

jest.mock('../../src/services/auth', () => ({
  updateHouseholdSettings: jest.fn(),
}));

const mockedUpdate = auth.updateHouseholdSettings as jest.Mock;

function household(overrides: Partial<Household> = {}): Household {
  return {
    id: 'hh-1',
    name: 'Test Fam',
    masterPin: '',
    createdAt: '2026-01-01T00:00:00Z',
    onboardingCompletedAt: '2026-01-02T00:00:00Z',
    timezone: 'America/New_York',
    timezoneManuallySet: false,
    dailyCheckinHour: 8,
    ...overrides,
  };
}

describe('Notification settings — household schedule (UR #3)', () => {
  beforeEach(() => {
    mockedUpdate.mockReset();
    useProfileStore.setState({ profiles: [], household: household() });
  });

  it('renders the timezone row with the friendly label and auto-detected state', () => {
    render(<NotificationSettings />);
    expect(screen.getByText(/Eastern \(US\)/)).toBeTruthy();
    expect(screen.getByText(/Auto-detected from device/)).toBeTruthy();
  });

  it('shows "Set manually" when the tz is pinned', () => {
    useProfileStore.setState({
      household: household({ timezone: 'Europe/London', timezoneManuallySet: true }),
    });
    render(<NotificationSettings />);
    expect(screen.getByText(/United Kingdom/)).toBeTruthy();
    expect(screen.getByText(/Set manually/)).toBeTruthy();
  });

  it('renders the hour-only check-in time seeded from the household (8 -> 8:00 AM)', () => {
    render(<NotificationSettings />);
    expect(screen.getByText('Daily check-in time')).toBeTruthy();
    expect(screen.getByText('8:00 AM')).toBeTruthy();
  });

  it('selecting a timezone PATCHes it and reflects the server flip into the store', async () => {
    mockedUpdate.mockResolvedValue(
      household({ timezone: 'America/Los_Angeles', timezoneManuallySet: true })
    );
    render(<NotificationSettings />);

    fireEvent.press(screen.getByLabelText('Time zone'));
    fireEvent.press(screen.getByLabelText('Time zone Pacific (US)'));

    await waitFor(() =>
      expect(mockedUpdate).toHaveBeenCalledWith({ timezone: 'America/Los_Angeles' })
    );
    await waitFor(() =>
      expect(useProfileStore.getState().household?.timezoneManuallySet).toBe(true)
    );
    expect(useProfileStore.getState().household?.timezone).toBe('America/Los_Angeles');
  });

  it('re-selecting the current timezone is a no-op (no PATCH)', async () => {
    render(<NotificationSettings />);
    fireEvent.press(screen.getByLabelText('Time zone'));
    fireEvent.press(screen.getByLabelText('Time zone Eastern (US)'));
    await waitFor(() => expect(mockedUpdate).not.toHaveBeenCalled());
  });
});
