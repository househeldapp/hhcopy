/**
 * QA-3 Item 8 — the setup allowance screen surfaces a payout-day picker
 * (weekly → day-of-week, monthly → day-of-month) and sends the chosen
 * day to the backend instead of letting it silently default to
 * Monday / the 1st.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import SetupAllowanceScreen from '../../app/(setup)/allowance';
import { useSetupStore } from '../../src/stores';
import type { SetupAllowance } from '../../src/services/setup';

function seed(period: SetupAllowance['period'], patch: jest.Mock) {
  useSetupStore.setState({
    allowance: { period, auto_payout: false, per_user_amounts: {} },
    members: [{ name: 'Kid', role: 'member' }],
    patch,
  });
}

describe('Setup allowance — payout-day picker (QA-3 Item 8)', () => {
  it('weekly: shows day pills and sends the selected day_of_week', () => {
    const patch = jest.fn();
    seed('weekly', patch);
    render(<SetupAllowanceScreen />);

    expect(screen.getByText('Mon')).toBeTruthy();
    fireEvent.press(screen.getByText('Wed')); // index 2 (0 = Monday)
    fireEvent.press(screen.getByText('Continue'));

    const arg = patch.mock.calls.at(-1)![0];
    expect(arg.allowance.period).toBe('weekly');
    expect(arg.allowance.day_of_week).toBe(2);
  });

  it('monthly: shows the day grid and sends sorted monthly_days', () => {
    const patch = jest.fn();
    seed('monthly', patch);
    render(<SetupAllowanceScreen />);

    fireEvent.press(screen.getByText('15')); // default [1] + 15
    fireEvent.press(screen.getByText('Continue'));

    const arg = patch.mock.calls.at(-1)![0];
    expect(arg.allowance.period).toBe('monthly');
    expect(arg.allowance.monthly_days).toEqual([1, 15]);
  });
});
