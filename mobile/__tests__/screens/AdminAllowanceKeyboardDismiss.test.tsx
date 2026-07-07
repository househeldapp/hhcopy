/**
 * Admin → Allowance → Settings — keyboard dismiss (smoke keyboard-gap,
 * KEYBOARD_DONE_BAR_RECON).
 *
 * The per-kid amount inputs now use NumericTextInput: one native
 * InputAccessoryView per input via useId() — no shared inputAccessoryViewID,
 * so the RN ≥0.76 vanishing-bar regression (facebook/react-native#47865)
 * cannot apply. This replaced PR-FIX-6's keyboard-height-positioned Done
 * bar and its keyboardDidShow listeners.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';
import { Keyboard } from 'react-native';

import AllowanceSettingsScreen from '../../app/(admin)/allowance/settings';
import { useProfileStore } from '../../src/stores';

// useUnsavedChangesGuard needs expo-router's useNavigation, which the global
// router mock doesn't provide — and the guard is irrelevant to this test.
// Hoisted above the imports by babel-plugin-jest-hoist.
jest.mock('../../src/hooks', () => {
  const actual = jest.requireActual('../../src/hooks');
  return { __esModule: true, ...actual, useUnsavedChangesGuard: jest.fn() };
});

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

describe('Admin allowance settings — native per-instance Done accessories', () => {
  let dismissSpy: jest.SpyInstance;

  beforeEach(() => {
    dismissSpy = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const profile = mkProfile();
    useProfileStore.setState({ profiles: [profile], activeProfile: profile });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('criterion 1: each amount input carries a native InputAccessoryView Done bar', () => {
    render(<AllowanceSettingsScreen />);
    const amount = screen.getByPlaceholderText('0');
    expect(amount.props.inputAccessoryViewID).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Dismiss keyboard'));
    expect(dismissSpy).toHaveBeenCalled();
  });

  it('criterion 2: no two amount inputs share an inputAccessoryViewID', () => {
    useProfileStore.setState({
      profiles: [mkProfile(), mkProfile({ id: 'p2', name: 'Kid B' })],
      activeProfile: mkProfile(),
    });
    render(<AllowanceSettingsScreen />);
    const ids = screen.getAllByPlaceholderText('0').map(i => i.props.inputAccessoryViewID);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBeTruthy();
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('criterion 3: the keyboard-height listener bar is gone (no keyboard listeners)', () => {
    // The old bar subscribed to keyboardDidShow/keyboardDidHide; the native
    // accessories need no keyboard listeners at all. (A "Done" text node
    // still exists in the tree — it's the per-input accessory's label.)
    const addListenerSpy = jest.spyOn(Keyboard, 'addListener');
    render(<AllowanceSettingsScreen />);
    expect(addListenerSpy).not.toHaveBeenCalled();
  });
});
