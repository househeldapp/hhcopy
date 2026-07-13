/**
 * Bryson #7 — "skip next payment" checkbox on Allowance Pay Now.
 *
 * Pay-early-AND-skip: a DEFAULT-CHECKED checkbox at the top of the screen
 * (above the member list) whose label shows the ACTUAL computed next payment
 * date; confirming the payout threads skip_next through payNow. Hidden for
 * CUSTOM periods (skip unsupported this release) and when there is no
 * computed next date.
 */
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import AllowancePayNow from '../../app/(admin)/allowance/pay-now';
import { useAllowanceStore, useProfileStore } from '../../src/stores';
import type { AllowanceConfig } from '../../src/mocks/allowance';

const mkProfile = (over: Record<string, unknown> = {}) =>
  ({
    id: 'kid1',
    name: 'Kid',
    role: 'member',
    pin: null,
    hasPinSet: false,
    pointsBalance: 0,
    totalXp: 0,
    avatarUrl: null,
    avatarColor: null,
    ...over,
  }) as never;

const mkConfig = (over: Partial<AllowanceConfig> = {}): AllowanceConfig => ({
  period: 'weekly',
  dayOfWeek: 6,
  dayOfMonth: 1,
  monthlyDays: [],
  customRules: [],
  autoPayout: false,
  perUserAmounts: { kid1: 40 },
  lastPaymentDate: null,
  nextPaymentDate: '2026-07-19',
  ...over,
});

function seed(configOver: Partial<AllowanceConfig> = {}, payNow = jest.fn()) {
  const parent = mkProfile({ id: 'parent1', name: 'Parent', role: 'admin' });
  const kid = mkProfile();
  useProfileStore.setState({ profiles: [parent, kid], activeProfile: parent });
  useAllowanceStore.setState({ config: mkConfig(configOver), payNow });
  return payNow;
}

async function confirmPayout() {
  fireEvent.press(screen.getByText(/Pay 40 Points Now/));
  // "Pay Now" is also the ScreenHero title — the dialog's confirm button is
  // the last match once the ConfirmDialog is open.
  const buttons = screen.getAllByText('Pay Now');
  await act(async () => {
    fireEvent.press(buttons[buttons.length - 1]);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Pay Now — skip next payment (Bryson #7)', () => {
  it('checkbox is default-checked and shows the real next-payment date', () => {
    seed();
    render(<AllowancePayNow />);
    // Criterion 5: label carries the ACTUAL date (2026-07-19 is a Sunday).
    const checkbox = screen.getByLabelText('Skip the next scheduled payment (Sun, Jul 19)');
    expect(checkbox.props.accessibilityState?.checked).toBe(true);
  });

  it('confirming with the box checked sends skipNext: true', async () => {
    const payNow = seed(
      {},
      jest.fn(() => Promise.resolve())
    );
    render(<AllowancePayNow />);
    await confirmPayout();
    expect(payNow).toHaveBeenCalledWith([{ profileId: 'kid1', amount: 40 }], { skipNext: true });
  });

  it('unchecking the box sends skipNext: false', async () => {
    const payNow = seed(
      {},
      jest.fn(() => Promise.resolve())
    );
    render(<AllowancePayNow />);
    fireEvent.press(screen.getByLabelText('Skip the next scheduled payment (Sun, Jul 19)'));
    await confirmPayout();
    expect(payNow).toHaveBeenCalledWith([{ profileId: 'kid1', amount: 40 }], { skipNext: false });
  });

  it('CUSTOM period hides the checkbox and never sends a skip (criterion 4)', async () => {
    const payNow = seed(
      {
        period: 'custom',
        customRules: [{ ordinal: -1, dayOfWeek: 5 }],
        nextPaymentDate: '2026-07-31',
      },
      jest.fn(() => Promise.resolve())
    );
    render(<AllowancePayNow />);
    expect(screen.queryByLabelText(/Skip the next scheduled payment/)).toBeNull();
    await confirmPayout();
    expect(payNow).toHaveBeenCalledWith([{ profileId: 'kid1', amount: 40 }], { skipNext: false });
  });

  it('no computed next date hides the checkbox', () => {
    seed({ nextPaymentDate: null });
    render(<AllowancePayNow />);
    expect(screen.queryByLabelText(/Skip the next scheduled payment/)).toBeNull();
  });
});
