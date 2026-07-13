/**
 * UR #3 PR 2 — household schedule section on admin notification-settings:
 * timezone picker (settable; shows auto-detected vs set-manually state) and
 * the hour-only daily check-in dial. Saves go through PATCH /household/
 * (auth.updateHouseholdSettings) and the server response drives the store —
 * the server owns the timezone_manually_set flip.
 *
 * Bryson #5: the check-in control is now CheckinHourPicker — a single
 * 24-entry "12 AM … 11 PM" wheel dealing directly in the stored 0-23 int
 * (no minutes, no Date bridge; the 12h mapping is pinned in
 * __tests__/utils/checkinHour.test.ts). The smoke-#3 commit discipline
 * (local echo, single debounced PATCH, no snap-back, unmount flush) is
 * unchanged and re-pinned below against the new control.
 */
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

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

// Drive the wheel the accessible way — each entry is a Pressable
// ("Check-in hour 3 PM"); a scroll gesture lands on the same onChange.
const tapHour = (label: string) => {
  act(() => {
    fireEvent.press(screen.getByLabelText(`Check-in hour ${label}`));
  });
};

const isSelected = (label: string): boolean =>
  screen.getByLabelText(`Check-in hour ${label}`).props.accessibilityState?.selected === true;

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

  it('criterion 1: hour-only dial "12 AM … 11 PM", seeded from the household, no minutes', () => {
    render(<NotificationSettings />);
    expect(screen.getByText('Daily check-in time')).toBeTruthy();
    // Seeded selection: hour 8 → "8 AM".
    expect(isSelected('8 AM')).toBe(true);
    // All 24 hour-only entries, no minute rendering anywhere.
    expect(screen.getByText('12 AM')).toBeTruthy();
    expect(screen.getByText('11 PM')).toBeTruthy();
    expect(screen.queryByText(/:\d\d/)).toBeNull();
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

/**
 * Smoke #3 (CHECKIN_PICKER_RECON) — the check-in dial is local-echo +
 * single debounced commit. The old shape PATCHed per spinner detent: raced
 * responses persisted arbitrary intermediate hours (Leke's household landed
 * on 1 AM) and store-derived re-renders snapped the wheel back mid-gesture.
 * Criterion 4 (Bryson #5): all of it must survive the CheckinHourPicker swap.
 */
describe('Notification settings — check-in hour local echo + commit (smoke #3)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockedUpdate.mockReset();
    // Default resolution: the unmount flush (by design) calls the service
    // even when a test only exercises the gesture — the real service always
    // returns a promise.
    mockedUpdate.mockResolvedValue(household());
    useProfileStore.setState({ profiles: [], household: household() });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('criterion 1: the dial follows the gesture — no snap-back to the store value', () => {
    render(<NotificationSettings />);
    tapHour('3 PM');
    // Local echo drives the selection immediately; the store still says 8
    // and nothing has been sent yet.
    expect(isSelected('3 PM')).toBe(true);
    expect(isSelected('8 AM')).toBe(false);
    expect(useProfileStore.getState().household?.dailyCheckinHour).toBe(8);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('criterion 2: exactly ONE PATCH per deliberate change, with the settled hour (int mapping)', async () => {
    mockedUpdate.mockResolvedValue(household({ dailyCheckinHour: 15 }));
    render(<NotificationSettings />);
    // A scroll passes through intermediate entries — the old bug PATCHed
    // each of these and the last response to resolve won the store.
    tapHour('9 AM');
    tapHour('11 AM');
    tapHour('3 PM');
    act(() => {
      jest.advanceTimersByTime(600);
    });
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    // "3 PM" → 15 via the integer mapping (no Date round-trip).
    expect(mockedUpdate).toHaveBeenCalledWith({ daily_checkin_hour: 15 });
  });

  it('criterion 2b: the corner hours map exactly — "12 AM"→0 and "12 PM"→12', async () => {
    mockedUpdate.mockResolvedValue(household({ dailyCheckinHour: 0 }));
    render(<NotificationSettings />);
    tapHour('12 AM');
    act(() => {
      jest.advanceTimersByTime(600);
    });
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith({ daily_checkin_hour: 0 }));

    mockedUpdate.mockClear();
    mockedUpdate.mockResolvedValue(household({ dailyCheckinHour: 12 }));
    tapHour('12 PM');
    act(() => {
      jest.advanceTimersByTime(600);
    });
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith({ daily_checkin_hour: 12 }));
  });

  it('criterion 3: the committed hour round-trips into the store and re-seeds on next mount', async () => {
    mockedUpdate.mockResolvedValue(household({ dailyCheckinHour: 15 }));
    const first = render(<NotificationSettings />);
    tapHour('3 PM');
    act(() => {
      jest.advanceTimersByTime(600);
    });
    await waitFor(() => expect(useProfileStore.getState().household?.dailyCheckinHour).toBe(15));
    first.unmount();

    render(<NotificationSettings />);
    expect(isSelected('3 PM')).toBe(true);
  });

  it('settling back on the stored hour commits nothing', () => {
    render(<NotificationSettings />);
    tapHour('9 AM');
    tapHour('8 AM'); // wanders, then returns to the stored value
    act(() => {
      jest.advanceTimersByTime(600);
    });
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('a pending pick flushes once on unmount (back-nav before the debounce fires)', async () => {
    mockedUpdate.mockResolvedValue(household({ dailyCheckinHour: 15 }));
    const view = render(<NotificationSettings />);
    tapHour('3 PM');
    view.unmount(); // debounce never fired
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate).toHaveBeenCalledWith({ daily_checkin_hour: 15 });
  });
});
