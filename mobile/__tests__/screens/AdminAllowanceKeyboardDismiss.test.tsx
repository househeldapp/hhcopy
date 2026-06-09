/**
 * PR-FIX-6 — Admin → Allowance → Settings had the identical shared-ID
 * InputAccessoryView defect PR-FIX-5 fixed on the setup allowance screen
 * (facebook/react-native#47865: the native Done bar vanishes when focus
 * moves between inputs sharing one inputAccessoryViewID). Same proven fix:
 * keyboard-listener in-tree Done bar — here keyboard-height-positioned,
 * since this screen has no KeyboardAvoidingView to sit in. Tap-outside
 * dismissal already works on this screen (ScrollView default
 * keyboardShouldPersistTaps).
 */
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';

import AllowanceSettingsScreen from '../../app/(admin)/allowance/settings';
import { useProfileStore } from '../../src/stores';

// useUnsavedChangesGuard needs expo-router's useNavigation, which the global
// router mock doesn't provide — and the guard is irrelevant to this test.
// Hoisted above the imports by babel-plugin-jest-hoist.
jest.mock('../../src/hooks', () => {
  const actual = jest.requireActual('../../src/hooks');
  return { __esModule: true, ...actual, useUnsavedChangesGuard: jest.fn() };
});

type ShowCallback = (e: { endCoordinates: { height: number } }) => void;

const mkProfile = (over: Record<string, unknown> = {}) =>
  ({
    id: 'p1',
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

describe('Admin allowance settings — keyboard dismiss (PR-FIX-6)', () => {
  let listeners: Record<string, ShowCallback>;
  let dismissSpy: jest.SpyInstance;

  beforeEach(() => {
    listeners = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: ShowCallback) => {
      listeners[event] = cb;
      return { remove: jest.fn() };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);
    dismissSpy = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const profile = mkProfile();
    useProfileStore.setState({ profiles: [profile], activeProfile: profile });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('amount inputs are NOT wired to the broken shared-ID InputAccessoryView', () => {
    render(<AllowanceSettingsScreen />);
    const amount = screen.getByPlaceholderText('0');
    expect(amount.props.inputAccessoryViewID).toBeUndefined();
  });

  it('shows an in-tree Done bar while the keyboard is open (iOS) and dismisses on press', () => {
    if (Platform.OS !== 'ios') return;
    render(<AllowanceSettingsScreen />);

    expect(screen.queryByText('Done')).toBeNull();

    act(() => listeners.keyboardDidShow?.({ endCoordinates: { height: 300 } }));
    fireEvent.press(screen.getByText('Done'));
    expect(dismissSpy).toHaveBeenCalled();

    act(() => listeners.keyboardDidHide?.({ endCoordinates: { height: 0 } }));
    expect(screen.queryByText('Done')).toBeNull();
  });
});
