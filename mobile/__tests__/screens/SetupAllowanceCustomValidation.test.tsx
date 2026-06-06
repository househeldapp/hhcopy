/**
 * QA-9 #15 — with the period defaulting to Custom, tapping Continue with no
 * custom rules prompts the user (add a rule or switch period) instead of
 * proceeding with an empty custom schedule. No auto-seed, no silent fallback.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import SetupAllowanceScreen from '../../app/(setup)/allowance';
import { useSetupStore } from '../../src/stores';

describe('Setup allowance — Custom requires a rule (QA-9 #15)', () => {
  it('prompts and does not proceed when Custom has no rules', () => {
    const patch = jest.fn();
    useSetupStore.setState({
      allowance: { period: 'custom', auto_payout: false, per_user_amounts: {}, custom_rules: [] },
      members: [{ name: 'Kid', role: 'member' }],
      patch,
    });

    render(<SetupAllowanceScreen />);
    fireEvent.press(screen.getByText('Continue'));

    expect(patch).not.toHaveBeenCalled();
    expect(
      screen.getByText('Add at least one custom rule, or choose a different period.')
    ).toBeTruthy();
  });
});
