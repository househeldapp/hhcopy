/**
 * ANDROID_DATEPICKER_KEYBOARD_RECON §2 — on Android the login password field
 * and the Log In button sit under the keyboard, and this screen is the one
 * that cannot be scrolled out of it.
 *
 * Under Android's enforced edge-to-edge (targetSdk 36) the window no longer
 * resizes for the IME, so `adjustResize` and every KeyboardAvoidingView in the
 * app are no-ops there. login.tsx compounds it: `scrollContent` is
 * `{ flexGrow: 1, justifyContent: 'center' }`, so with content shorter than the
 * viewport the container is sized to exactly the viewport and nothing
 * overflows — the ScrollView does not scroll at all.
 *
 * ★ iOS MUST BE UNTOUCHED: it already lifts the form via KeyboardAvoidingView
 * behavior="padding", so a second inset there would double-count. These tests
 * RENDER THE REAL SCREEN under both platforms and assert on the flattened
 * style the ScrollView actually receives — never on a mirror of the
 * component's own expression, which passes vacuously once the component
 * drifts (the #686 lesson).
 */
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Keyboard } from 'react-native';
import { render, screen, act } from '@testing-library/react-native';

import Login from '../../app/(auth)/login';
import { useProfileStore } from '../../src/stores';

const mockLogin = jest.fn();

jest.mock('../../src/stores', () => ({
  useAuthStore: (selector: (s: { login: unknown }) => unknown) => selector({ login: mockLogin }),
  useProfileStore: { getState: jest.fn() },
}));

jest.mock('../../src/utils/onboardingGate', () => ({
  nextRouteAfterAuth: () => ({ href: '/(app)', shouldStampCompletion: false }),
}));

/** Keyboard listeners registered by the component under test. */
const listeners: Record<string, ((event: unknown) => void)[]> = {};

function setPlatform(os: 'ios' | 'android') {
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
}

const ORIGINAL_OS = Platform.OS;

beforeEach(() => {
  for (const key of Object.keys(listeners)) delete listeners[key];
  mockLogin.mockReset().mockResolvedValue(undefined);
  (useProfileStore.getState as jest.Mock).mockReturnValue({ household: null, profiles: [] });
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((
    event: string,
    cb: (e: unknown) => void
  ) => {
    (listeners[event] ??= []).push(cb);
    return { remove: () => {} };
  }) as unknown as typeof Keyboard.addListener);
});

afterEach(() => jest.restoreAllMocks());
afterAll(() => setPlatform(ORIGINAL_OS as 'ios' | 'android'));

function showKeyboard(height = 300) {
  act(() => {
    listeners.keyboardDidShow?.forEach(cb => cb({ endCoordinates: { height } }));
  });
}

function hideKeyboard() {
  act(() => {
    listeners.keyboardDidHide?.forEach(cb => cb({}));
  });
}

/** The flattened style the ScrollView actually renders with. */
function scrollContentStyle(): Record<string, unknown> {
  const scroll = screen.UNSAFE_getByType(ScrollView);
  return (StyleSheet.flatten(scroll.props.contentContainerStyle) ?? {}) as Record<string, unknown>;
}

/** The KeyboardAvoidingView behavior prop, which must not change on iOS. */
function kavBehavior(): unknown {
  return screen.UNSAFE_getByType(KeyboardAvoidingView).props.behavior;
}

describe('iOS is untouched', () => {
  beforeEach(() => setPlatform('ios'));

  it('centres the form and applies no bottom inset with the keyboard down', () => {
    render(<Login />);
    const style = scrollContentStyle();
    expect(style.justifyContent).toBe('center');
    expect(style.paddingBottom).toBeUndefined();
  });

  it('STILL centres and STILL applies no inset with the keyboard up', () => {
    render(<Login />);
    const before = scrollContentStyle();
    showKeyboard(300);
    const after = scrollContentStyle();

    // Positive control: the listener really did fire — the Android suite below
    // proves the same event changes the style there. Without that pairing this
    // assertion could pass simply because nothing was wired up.
    expect(listeners.keyboardDidShow?.length).toBeGreaterThan(0);

    expect(after).toEqual(before);
    expect(after.justifyContent).toBe('center');
    expect(after.paddingBottom).toBeUndefined();
  });

  it('still hands KeyboardAvoidingView behavior="padding"', () => {
    render(<Login />);
    expect(kavBehavior()).toBe('padding');
  });
});

describe('Android — the form clears the keyboard and can be scrolled', () => {
  beforeEach(() => setPlatform('android'));

  it('matches the iOS layout exactly while the keyboard is down', () => {
    render(<Login />);
    const style = scrollContentStyle();
    // At rest the screen is unchanged on both platforms — no permanent
    // Android/iOS visual divergence, only a keyboard-up behaviour.
    expect(style.justifyContent).toBe('center');
    expect(style.paddingBottom).toBeUndefined();
  });

  it('pads by the keyboard height and re-anchors to the top when the keyboard opens', () => {
    render(<Login />);
    showKeyboard(300);
    const style = scrollContentStyle();
    expect(style.paddingBottom).toBe(300);
    expect(style.justifyContent).toBe('flex-start');
  });

  it('uses the reported height verbatim, not a constant', () => {
    render(<Login />);
    showKeyboard(412);
    expect(scrollContentStyle().paddingBottom).toBe(412);
  });

  it('reverts cleanly when the keyboard closes', () => {
    render(<Login />);
    showKeyboard(300);
    hideKeyboard();
    const style = scrollContentStyle();
    expect(style.paddingBottom).toBeUndefined();
    expect(style.justifyContent).toBe('center');
  });

  it('leaves KeyboardAvoidingView behavior undefined, as before', () => {
    render(<Login />);
    // The KAV is a no-op on Android by design; the fix deliberately does not
    // route through it (its math depends on endCoordinates.screenY, which is
    // unproven under edge-to-edge).
    expect(kavBehavior()).toBeUndefined();
  });

  it('still renders the password field and the Log In button', () => {
    render(<Login />);
    showKeyboard(300);
    expect(screen.getByPlaceholderText('Enter your password')).toBeTruthy();
    expect(screen.getByText('Log In')).toBeTruthy();
  });
});
