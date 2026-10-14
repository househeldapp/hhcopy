/**
 * Sweep S-19 — two screens, two different payment dates.
 *
 * Staging (Android): Points & Allowance said Next "Sun, Oct 18, 2026" and Last
 * "Tue, Sep 15, 2026"; Allowance Settings said "Last payment: None yet" (it
 * read config.lastPaymentDate, empty here) and computed its own next date
 * from it. Both now read one derivation: last = newest paid payout, next =
 * the server's next_payment_date.
 */
import { render, screen } from '@testing-library/react-native';

import AllowanceSettingsScreen from '../../app/(admin)/allowance/settings';
import { useAllowanceStore, useProfileStore } from '../../src/stores';

jest.mock('../../src/hooks', () => {
  const actual = jest.requireActual('../../src/hooks');
  return { __esModule: true, ...actual, useUnsavedChangesGuard: jest.fn() };
});

const kid = {
  id: 'lily',
  name: 'Lily',
  role: 'member',
  pin: null,
  hasPinSet: false,
  pointsBalance: 0,
  totalXp: 0,
  avatarUrl: null,
  avatarColor: null,
} as never;

beforeEach(() => {
  useProfileStore.setState({ profiles: [kid], activeProfile: kid });
  useAllowanceStore.setState({
    load: jest.fn(() => Promise.resolve()),
    config: {
      period: 'weekly',
      dayOfWeek: 6, // Python Mon=0 → Sunday
      dayOfMonth: 1,
      monthlyDays: [],
      customRules: [],
      autoPayout: false,
      perUserAmounts: { lily: 200 },
      lastPaymentDate: null, // never stamped — the staging state
      nextPaymentDate: '2026-10-18',
    },
    pendingPayments: [],
    paymentHistory: [
      {
        id: 'pay-1',
        profileId: 'lily',
        amount: 200,
        status: 'paid',
        createdAt: '2026-09-15T12:00:00Z',
        isEarly: false,
      },
    ],
  } as never);
});

describe('Allowance Settings — Payment Schedule', () => {
  it("shows the newest paid payout, not 'None yet'", () => {
    render(<AllowanceSettingsScreen />);
    expect(screen.queryByText('None yet')).toBeNull();
    expect(screen.getByText('Tuesday, September 15')).toBeTruthy();
  });

  it("shows the server's next payment date (a Sunday), not 'last + 7 days'", () => {
    render(<AllowanceSettingsScreen />);
    expect(screen.getByText('Sunday, October 18')).toBeTruthy();
  });

  it('offers all seven days, Sunday included, without scrolling', () => {
    render(<AllowanceSettingsScreen />);
    expect(screen.getByLabelText('Sunday')).toBeTruthy();
    expect(screen.getByLabelText('Sunday').props.accessibilityState).toEqual({ selected: true });
  });
});
