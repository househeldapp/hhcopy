/**
 * useKeyboardVisible — boolean keyboard-visibility signal
 * (keyboardDidShow/keyboardDidHide → true/false).
 *
 * Exists for keyboard-aware LAYOUT decisions — e.g. the setup allowance CTA
 * drops its home-indicator inset while the keyboard is up (#457 removed the
 * screen-local keyboardOpen flag together with the retired listener Done
 * bar, which regressed that padding to unconditional). Deliberately NOT a
 * dismiss affordance: Done bars are the per-instance native accessories and
 * the shared <KeyboardDoneBar>; this hook only reports visibility.
 */
import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return visible;
}
