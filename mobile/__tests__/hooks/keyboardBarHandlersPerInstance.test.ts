/**
 * KEYBOARD_DONE_BAR_RECON bonus defect — useKeyboardDoneBarHandlers keeps
 * its focusedRef per hook INSTANCE. On a direct focus move between two
 * inputs, iOS can fire the new input's onFocus before the old input's
 * onBlur; with one instance per input the store count stays ≥1 through the
 * move (bar persists), while a single instance shared across inputs drops
 * the count to 0 mid-focus (the create-chore missing-bar defect).
 */
import { renderHook, act } from '@testing-library/react-native';

import { useKeyboardBarStore, useKeyboardDoneBarHandlers } from '../../src/stores/keyboardBarStore';

describe('useKeyboardDoneBarHandlers per-instance focus moves', () => {
  beforeEach(() => {
    act(() => useKeyboardBarStore.setState({ activeCount: 0 }));
  });

  it('keeps the bar active through a focus-before-blur move across two instances', () => {
    const a = renderHook(() => useKeyboardDoneBarHandlers());
    const b = renderHook(() => useKeyboardDoneBarHandlers());

    act(() => a.result.current.onFocus());
    expect(useKeyboardBarStore.getState().activeCount).toBe(1);

    // Direct move A → B, new-focus-first ordering.
    act(() => {
      b.result.current.onFocus();
      a.result.current.onBlur();
    });
    // B is focused — the bar must still be requested.
    expect(useKeyboardBarStore.getState().activeCount).toBe(1);

    act(() => b.result.current.onBlur());
    expect(useKeyboardBarStore.getState().activeCount).toBe(0);
  });

  it('documents the shared-instance defect: the same move zeroes the count', () => {
    const shared = renderHook(() => useKeyboardDoneBarHandlers());

    act(() => shared.result.current.onFocus());
    expect(useKeyboardBarStore.getState().activeCount).toBe(1);

    // Same A → B move through ONE instance: the second onFocus is swallowed
    // by the instance-level focusedRef, then onBlur releases — count 0 while
    // a field is still focused. This is why create-chore now uses one hook
    // instance per raw input.
    act(() => {
      shared.result.current.onFocus();
      shared.result.current.onBlur();
    });
    expect(useKeyboardBarStore.getState().activeCount).toBe(0);
  });

  it('releases on unmount so a focused input cannot leak the count', () => {
    const a = renderHook(() => useKeyboardDoneBarHandlers());
    act(() => a.result.current.onFocus());
    expect(useKeyboardBarStore.getState().activeCount).toBe(1);

    a.unmount();
    expect(useKeyboardBarStore.getState().activeCount).toBe(0);
  });
});
