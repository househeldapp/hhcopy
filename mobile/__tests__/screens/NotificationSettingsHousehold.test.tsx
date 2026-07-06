/**
 * UR #3 PR 2 — household schedule section on admin notification-settings:
 * timezone picker (settable; shows auto-detected vs set-manually state) and
 * the hour-only daily check-in time. Saves go through PATCH /household/
 * (auth.updateHouseholdSettings) and the server response drives the store —
 * the server owns the timezone_manually_set flip.
 */
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

// Capture the native picker's props so tests can drive onChange like the
// iOS spinner does (one event per detent) — smoke #3.
let pickerProps: { value: Date; onChange: (e: unknown, d?: Date) => void } | null = null;
jest.mock('@react-native-community/datetimepicker', () => {
  const ReactNative = jest.requireActual('react-native');
  return function MockDateTimePicker(props: {
    value: Date;
    onChange: (e: unknown, d?: Date) => void;
  }) {
    pickerProps = props;
    return <ReactNative.View testID="mock-native-picker" />;
  };
});

import NotificationSettings, { hourToDate } from '../../app/(admin)/notification-settings';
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

/**
 * Smoke #3 (CHECKIN_PICKER_RECON) — the check-in wheel is local-echo +
 * single debounced commit. The old shape PATCHed per spinner detent: raced
 * responses persisted arbitrary intermediate hours (Leke's household landed
 * on 1 AM) and store-derived re-renders snapped the wheel back mid-gesture.
 */
describe('Notification settings — check-in hour local echo + commit (smoke #3)', () => {
  // Accessor sidesteps TS narrowing pickerProps to null after reassignment
  // (the mock mutates it during render, invisibly to control-flow analysis).
  const picker = () => {
    if (!pickerProps) throw new Error('native picker never rendered');
    return pickerProps;
  };

  const detent = (hour: number, minute = 0) => {
    act(() => {
      picker().onChange({}, new Date(2000, 0, 1, hour, minute, 0, 0));
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    mockedUpdate.mockReset();
    // Default resolution: the unmount flush (by design) calls the service
    // even when a test only exercises the gesture — the real service always
    // returns a promise.
    mockedUpdate.mockResolvedValue(household());
    pickerProps = null;
    useProfileStore.setState({ profiles: [], household: household() });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('criterion 1: the wheel follows the gesture — no snap-back to the store value', () => {
    render(<NotificationSettings />);
    detent(15, 30);
    // Local echo drives the wheel immediately; the store still says 8 and
    // nothing has been sent yet.
    expect(picker().value.getHours()).toBe(15);
    expect(screen.getByText('3:30 PM')).toBeTruthy();
    expect(useProfileStore.getState().household?.dailyCheckinHour).toBe(8);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('criterion 2: exactly ONE PATCH per deliberate change, with the settled hour', async () => {
    mockedUpdate.mockResolvedValue(household({ dailyCheckinHour: 15 }));
    render(<NotificationSettings />);
    // A scroll passes through intermediate detents — the old bug PATCHed
    // each of these and the last response to resolve won the store.
    detent(9);
    detent(11);
    detent(15);
    act(() => {
      jest.advanceTimersByTime(600);
    });
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate).toHaveBeenCalledWith({ daily_checkin_hour: 15 });
  });

  it('criterion 3: the committed hour round-trips into the store and re-seeds on next mount', async () => {
    mockedUpdate.mockResolvedValue(household({ dailyCheckinHour: 15 }));
    const first = render(<NotificationSettings />);
    detent(15);
    act(() => {
      jest.advanceTimersByTime(600);
    });
    await waitFor(() => expect(useProfileStore.getState().household?.dailyCheckinHour).toBe(15));
    first.unmount();

    pickerProps = null;
    render(<NotificationSettings />);
    expect(screen.getByText('3:00 PM')).toBeTruthy();
    expect(picker().value.getHours()).toBe(15);
  });

  it('criterion 3b: minutes floor to the hour on commit (8:30 saves 8... i.e. 15:45 saves 15)', async () => {
    mockedUpdate.mockResolvedValue(household({ dailyCheckinHour: 15 }));
    render(<NotificationSettings />);
    detent(15, 45);
    act(() => {
      jest.advanceTimersByTime(600);
    });
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledWith({ daily_checkin_hour: 15 }));
  });

  it('criterion 4: wall-clock symmetry — every hour 0-23 seeds and reads back unshifted (no tz math)', () => {
    for (let h = 0; h < 24; h++) {
      expect(hourToDate(h).getHours()).toBe(h);
      expect(hourToDate(h).getMinutes()).toBe(0);
    }
  });

  it('settling back on the stored hour commits nothing', () => {
    render(<NotificationSettings />);
    detent(9);
    detent(8); // wanders, then returns to the stored value
    act(() => {
      jest.advanceTimersByTime(600);
    });
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('a pending pick flushes once on unmount (back-nav before the debounce fires)', async () => {
    mockedUpdate.mockResolvedValue(household({ dailyCheckinHour: 15 }));
    const view = render(<NotificationSettings />);
    detent(15);
    view.unmount(); // debounce never fired
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate).toHaveBeenCalledWith({ daily_checkin_hour: 15 });
  });
});
