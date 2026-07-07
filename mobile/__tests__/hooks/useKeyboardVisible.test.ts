/**
 * KEYBOARD_DONE_BAR_RECON Finding 2 — useKeyboardVisible is a boolean
 * keyboard-visibility signal (didShow/didHide) for keyboard-aware layout
 * (the setup allowance CTA drops its home-indicator inset while the
 * keyboard is up). It renders nothing — no listener bar.
 */
import { Keyboard } from 'react-native';
import { renderHook, act } from '@testing-library/react-native';

import { useKeyboardVisible } from '../../src/hooks/useKeyboardVisible';

type Callback = () => void;

describe('useKeyboardVisible', () => {
  let listeners: Record<string, Callback>;
  let removed: string[];

  beforeEach(() => {
    listeners = {};
    removed = [];
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: Callback) => {
      listeners[event] = cb;
      return { remove: () => removed.push(event) };
    }) as unknown as typeof Keyboard.addListener);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is false initially, true after keyboardDidShow, false after keyboardDidHide', () => {
    const { result } = renderHook(() => useKeyboardVisible());
    expect(result.current).toBe(false);

    act(() => listeners['keyboardDidShow']());
    expect(result.current).toBe(true);

    act(() => listeners['keyboardDidHide']());
    expect(result.current).toBe(false);
  });

  it('removes both listeners on unmount', () => {
    const { unmount } = renderHook(() => useKeyboardVisible());
    unmount();
    expect(removed.sort()).toEqual(['keyboardDidHide', 'keyboardDidShow']);
  });
});
