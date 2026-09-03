/**
 * useKeyboardHeight — keyboard height in DP, 0 while the keyboard is hidden.
 *
 * Sibling to [useKeyboardVisible], which listens to the same two events and
 * throws this number away. Split rather than merged because the boolean has
 * callers (ScreenFooter) that must NOT re-render on every height change.
 *
 * ★ Why the event's `height` and NOT KeyboardAvoidingView's math.
 * Expo SDK 54 targets Android 36, where edge-to-edge is enforced and cannot be
 * disabled (see the tier-3 entry in DEFERRED.md). Under edge-to-edge the window
 * no longer resizes for the IME, which makes `adjustResize` — and therefore
 * every `KeyboardAvoidingView` in this app — a no-op on Android.
 *
 * The obvious repair, `behavior="padding"` on Android, rests on
 * `endCoordinates.screenY`, which RN derives from
 * `getWindowVisibleDisplayFrame()` (ReactRootView.java:910-913). Whether that
 * frame still shrinks under edge-to-edge could not be established from source,
 * and a mechanism that might silently compute ~0 is worse than one that can't.
 *
 * `endCoordinates.height` has no such doubt: on API >= 30 RN computes it as
 * `imeInsets.bottom - barInsets.bottom` straight from
 * `WindowInsets.Type.ime()` (ReactRootView.java:890-904) — correct under
 * edge-to-edge by construction.
 *
 * Reports the raw keyboard height. Callers own whether to apply it, and on
 * which platform: iOS lifts content through KeyboardAvoidingView already, so
 * adding this on top there would double-count.
 */
import { useEffect, useState } from 'react';
import { Keyboard, KeyboardEvent } from 'react-native';

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (event: KeyboardEvent) =>
      setHeight(event.endCoordinates.height)
    );
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return height;
}
