/**
 * PR-FIX-3 (QA-9 #16) — auto-payout must default ON for new-household setup.
 *
 * Bug: the store seeded `auto_payout: false` while the screen read
 * `allowance.auto_payout ?? true` — so `false ?? true === false` and the toggle
 * shipped OFF for every period type. Fix: seed the store true (single source of
 * truth) and read it directly. A deliberate user OFF must still persist (the
 * fix must not force ON over a saved choice).
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import SetupAllowanceScreen from '../../app/(setup)/allowance';
import { useSetupStore } from '../../src/stores';
import type { SetupAllowance } from '../../src/services/setup';

const KID = [{ name: 'Kid', role: 'member' as const }];

describe('Setup allowance — auto-payout default (PR-FIX-3 / QA-9 #16)', () => {
  it('fresh setup seeds auto_payout ON in the store', () => {
    useSetupStore.getState().reset();
    expect(useSetupStore.getState().allowance.auto_payout).toBe(true);
  });

  // The toggle is period-independent — verify ON survives to the patch for
  // every selectable period on a fresh setup.
  it.each<SetupAllowance['period']>(['weekly', 'monthly', 'daily'])(
    'fresh setup → auto-payout ON is sent on Continue (period=%s)',
    period => {
      useSetupStore.getState().reset();
      const fresh = useSetupStore.getState().allowance; // auto_payout from the seed
      const patch = jest.fn();
      useSetupStore.setState({ allowance: { ...fresh, period }, members: KID, patch });

      render(<SetupAllowanceScreen />);
      fireEvent.press(screen.getByText('Continue'));

      const arg = patch.mock.calls.at(-1)![0];
      expect(arg.allowance.auto_payout).toBe(true);
    }
  );

  it('a deliberate OFF persists — Continue keeps auto_payout false (no force-ON)', () => {
    const patch = jest.fn();
    useSetupStore.setState({
      allowance: { period: 'weekly', auto_payout: false, per_user_amounts: {} },
      members: KID,
      patch,
    });

    render(<SetupAllowanceScreen />);
    fireEvent.press(screen.getByText('Continue'));

    const arg = patch.mock.calls.at(-1)![0];
    expect(arg.allowance.auto_payout).toBe(false);
  });
});
