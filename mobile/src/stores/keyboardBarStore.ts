/**
 * keyboardBarStore — shared focus signal for the app-wide <KeyboardDoneBar>.
 *
 * iOS gives text keyboards no always-visible dismiss affordance (the Return
 * "Done" key only submits, and many fields keep the default Return). Rather
 * than wire a bar per screen, every text field registers its focus here via
 * `useKeyboardDoneBarHandlers`; a single <KeyboardDoneBar> mounted at the app
 * root (and inside PortalSafeModal for modal inputs) shows whenever the count
 * is > 0 and a keyboard is open.
 *
 * Numeric inputs (and any input that supplies its own native accessory) opt
 * out, so the bar never coexists with a PointStepper's accessory.
 */
import { useEffect, useMemo, useRef } from 'react';
import { create } from 'zustand';

interface KeyboardBarState {
  /** Count of focused text inputs requesting the Done bar. */
  activeCount: number;
  acquire: () => void;
  release: () => void;
}

export const useKeyboardBarStore = create<KeyboardBarState>(set => ({
  activeCount: 0,
  acquire: () => set(s => ({ activeCount: s.activeCount + 1 })),
  release: () => set(s => ({ activeCount: Math.max(0, s.activeCount - 1) })),
}));

/**
 * Returns `onFocus`/`onBlur` handlers that register a text input with the
 * shared <KeyboardDoneBar>. Idempotent per instance and self-releases on
 * unmount (a focused input that unmounts — e.g. a closing modal — won't leak
 * the count). Pass `enabled=false` for numeric inputs or inputs that already
 * supply their own native accessory.
 */
export function useKeyboardDoneBarHandlers(enabled = true): {
  onFocus: () => void;
  onBlur: () => void;
} {
  const acquire = useKeyboardBarStore(s => s.acquire);
  const release = useKeyboardBarStore(s => s.release);
  const focusedRef = useRef(false);

  useEffect(
    () => () => {
      if (focusedRef.current) {
        focusedRef.current = false;
        release();
      }
    },
    [release]
  );

  return useMemo(
    () => ({
      onFocus: () => {
        if (enabled && !focusedRef.current) {
          focusedRef.current = true;
          acquire();
        }
      },
      onBlur: () => {
        if (focusedRef.current) {
          focusedRef.current = false;
          release();
        }
      },
    }),
    [enabled, acquire, release]
  );
}
