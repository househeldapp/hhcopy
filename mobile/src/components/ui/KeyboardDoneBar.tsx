/**
 * KeyboardDoneBar — a shared iOS "Done" bar for dismissing the keyboard.
 *
 * iOS gives multiline (and numeric) keyboards no Return "Done" key, so a
 * user who opens one can be stranded. This renders a single Done bar that
 * floats directly above the open keyboard and calls `Keyboard.dismiss()`.
 *
 * It is driven by keyboard-frame listeners — deliberately NOT an
 * `InputAccessoryView`. Multiple inputs sharing one `inputAccessoryViewID`
 * hit a known RN ≥0.76 regression where the native bar vanishes when focus
 * moves between them (facebook/react-native#47865). This is the same
 * keyboard-listener-bar pattern (PR-FIX-5 / PR #198), extracted and made
 * global: it reads the shared keyboardBarStore rather than a per-screen
 * prop, so screens never wire it. Mount it once at the app root (covers all
 * screens) and once inside PortalSafeModal (covers modal inputs, which a
 * root-level bar can't reach over a native modal window).
 *
 * Focus-scoped via the store: it shows only while a TEXT input that opted in
 * (via useKeyboardDoneBarHandlers) is focused, so on a screen that also has
 * numeric inputs with their own native accessory (e.g. PointStepper) the two
 * never coexist.
 *
 * Android keypads already show a Done/Return affordance, so this renders
 * nothing there. Absolutely positioned, so it needs no layout changes and
 * no KeyboardAvoidingView.
 */
import { useEffect, useState } from 'react';
import { Keyboard, KeyboardEvent, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Colors, Spacing } from '../../constants';
import { useKeyboardBarStore } from '../../stores/keyboardBarStore';
import { Text } from './Text';

export function KeyboardDoneBar() {
  // 0 = keyboard closed. When open, holds the keyboard's height so the bar
  // can sit flush on top of it (the height includes any native accessory).
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const active = useKeyboardBarStore(s => s.activeCount > 0);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const onShow = (e: KeyboardEvent) => setKeyboardHeight(e.endCoordinates.height);
    const onHide = () => setKeyboardHeight(0);
    // `Will*` fires before the keyboard animates in, so the bar rides up
    // with it rather than popping in late.
    const willShow = Keyboard.addListener('keyboardWillShow', onShow);
    const didShow = Keyboard.addListener('keyboardDidShow', onShow);
    const willHide = Keyboard.addListener('keyboardWillHide', onHide);
    return () => {
      willShow.remove();
      didShow.remove();
      willHide.remove();
    };
  }, []);

  if (Platform.OS !== 'ios' || !active || keyboardHeight === 0) return null;

  return (
    <View style={[styles.bar, { bottom: keyboardHeight }]} pointerEvents="box-none">
      <Pressable
        onPress={() => Keyboard.dismiss()}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Dismiss keyboard"
        style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
      >
        <Text variant="button" color={Colors.primary}>
          Done
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  button: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xxs,
  },
  buttonPressed: {
    opacity: 0.6,
  },
});
