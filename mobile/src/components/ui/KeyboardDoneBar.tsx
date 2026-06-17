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
 * keyboard-listener-bar pattern already used inline in SetupRewardEditor
 * and the allowance screens (PR-FIX-5 / PR #198), extracted so screens can
 * drop it in with a single element instead of re-implementing the state,
 * listener, and styles each time.
 *
 * Focus-scoped: `visible` should track the focus of the specific input
 * that lacks a native Done (a multiline field). It is deliberately NOT
 * shown for every open keyboard, so on a screen that also has numeric
 * inputs with their own native accessory (e.g. PointStepper) the two never
 * coexist — the bar only appears while the multiline is focused.
 *
 * Usage — drive `visible` from the multiline's onFocus/onBlur, render once
 * anywhere inside the screen's root (or, for a modal input, at the modal's
 * overlay level so it layers above the card):
 *
 *   const [noteFocused, setNoteFocused] = useState(false);
 *   <TextInput multiline onFocus={() => setNoteFocused(true)} onBlur={() => setNoteFocused(false)} />
 *   <KeyboardDoneBar visible={noteFocused} />
 *
 * Android keypads already show a Done/Return affordance, so this renders
 * nothing there. Absolutely positioned, so it needs no layout changes and
 * no KeyboardAvoidingView.
 */
import { useEffect, useState } from 'react';
import { Keyboard, KeyboardEvent, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Colors, Spacing } from '../../constants';
import { Text } from './Text';

interface KeyboardDoneBarProps {
  /** Show the bar — drive from the target multiline input's focus state. */
  visible: boolean;
}

export function KeyboardDoneBar({ visible }: KeyboardDoneBarProps) {
  // 0 = keyboard closed. When open, holds the keyboard's height so the bar
  // can sit flush on top of it (the height includes any native accessory).
  const [keyboardHeight, setKeyboardHeight] = useState(0);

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

  if (Platform.OS !== 'ios' || !visible || keyboardHeight === 0) return null;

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
