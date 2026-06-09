/**
 * Allowance setup — keyboard dismiss (PR-FIX-5).
 *
 * The per-kid amount inputs shared one inputAccessoryViewID, which hits a
 * known RN ≥0.76 regression (facebook/react-native#47865): the native Done
 * bar disappears when focus moves between inputs sharing an ID. The screen
 * now uses the keyboard-listener in-tree Done bar instead (the #198 pattern
 * proven in SetupRewardEditor) plus a tap-outside Keyboard.dismiss fallback.
 */
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';

import SetupAllowanceScreen from '../../app/(setup)/allowance';
import { useSetupStore } from '../../src/stores';

type KeyboardCallback = () => void;

function seed() {
  useSetupStore.setState({
    allowance: { period: 'monthly', auto_payout: true, per_user_amounts: {} },
    members: [{ name: 'Kid', role: 'member' }],
    patch: jest.fn(),
  });
}

describe('Setup allowance — keyboard dismiss (PR-FIX-5)', () => {
  let keyboardListeners: Record<string, KeyboardCallback>;
  let dismissSpy: jest.SpyInstance;

  beforeEach(() => {
    keyboardListeners = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((
      event: string,
      cb: KeyboardCallback
    ) => {
      keyboardListeners[event] = cb;
      return { remove: jest.fn() };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);
    dismissSpy = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    seed();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('amount inputs are NOT wired to the broken shared-ID InputAccessoryView', () => {
    render(<SetupAllowanceScreen />);
    const amount = screen.getByPlaceholderText('0');
    expect(amount.props.inputAccessoryViewID).toBeUndefined();
  });

  it('shows an in-tree Done bar while the keyboard is open (iOS) and dismisses on press', () => {
    if (Platform.OS !== 'ios') return;
    render(<SetupAllowanceScreen />);

    expect(screen.queryByText('Done')).toBeNull();

    act(() => keyboardListeners.keyboardDidShow?.());
    const done = screen.getByText('Done');

    fireEvent.press(done);
    expect(dismissSpy).toHaveBeenCalled();

    act(() => keyboardListeners.keyboardDidHide?.());
    expect(screen.queryByText('Done')).toBeNull();
  });

  it('tap outside the inputs dismisses the keyboard (cross-platform fallback)', () => {
    render(<SetupAllowanceScreen />);
    fireEvent.press(screen.getByTestId('allowance-dismiss-area'));
    expect(dismissSpy).toHaveBeenCalled();
  });
});
