/**
 * Allowance setup — keyboard dismiss (smoke keyboard-gap,
 * KEYBOARD_DONE_BAR_RECON).
 *
 * The per-kid amount inputs now use NumericTextInput: one native
 * InputAccessoryView per input via useId() — no two inputs ever share an
 * inputAccessoryViewID, so the RN ≥0.76 shared-ID vanishing-bar regression
 * (facebook/react-native#47865) cannot apply. This replaced PR-FIX-5's
 * keyboard-listener in-tree Done bar (which floated above the keyboard
 * instead of attaching). The tap-outside Keyboard.dismiss fallback stays.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';
import { Keyboard } from 'react-native';

import SetupAllowanceScreen from '../../app/(setup)/allowance';
import { useSetupStore } from '../../src/stores';

function seed(members = [{ name: 'Kid', role: 'member' as const }]) {
  useSetupStore.setState({
    allowance: { period: 'monthly', auto_payout: true, per_user_amounts: {} },
    members,
    patch: jest.fn(),
  });
}

describe('Setup allowance — native per-instance Done accessories', () => {
  let dismissSpy: jest.SpyInstance;

  beforeEach(() => {
    dismissSpy = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    seed();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('criterion 1: each amount input carries a native InputAccessoryView Done bar', () => {
    render(<SetupAllowanceScreen />);
    const amount = screen.getByPlaceholderText('0');
    expect(amount.props.inputAccessoryViewID).toBeTruthy();
    // The paired accessory renders its Done control up front (the OS shows
    // it only with the keyboard; in the test tree it's always present).
    expect(screen.getByLabelText('Dismiss keyboard')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Dismiss keyboard'));
    expect(dismissSpy).toHaveBeenCalled();
  });

  it('criterion 2: no two amount inputs share an inputAccessoryViewID', () => {
    seed([
      { name: 'Kid A', role: 'member' },
      { name: 'Kid B', role: 'member' },
    ]);
    render(<SetupAllowanceScreen />);
    const ids = screen.getAllByPlaceholderText('0').map(i => i.props.inputAccessoryViewID);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBeTruthy();
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('criterion 3: the listener-driven in-tree Done bar is gone (no didShow listeners)', () => {
    // The old bar subscribed to keyboardDidShow/keyboardDidHide; the native
    // accessories need none. The KeyboardAvoidingView (kept — it's the
    // Bryson toggle-reachability fix, not bar machinery) registers its own
    // keyboardWill* listeners internally, so assert on the Did* pair the
    // bar owned. (A "Done" text node still exists in the tree — it's the
    // per-input accessory's label.)
    const addListenerSpy = jest.spyOn(Keyboard, 'addListener');
    render(<SetupAllowanceScreen />);
    const events = addListenerSpy.mock.calls.map(c => c[0]);
    expect(events).not.toContain('keyboardDidShow');
    expect(events).not.toContain('keyboardDidHide');
  });

  it('tap outside the inputs dismisses the keyboard (cross-platform fallback)', () => {
    render(<SetupAllowanceScreen />);
    fireEvent.press(screen.getByTestId('allowance-dismiss-area'));
    expect(dismissSpy).toHaveBeenCalled();
  });
});
