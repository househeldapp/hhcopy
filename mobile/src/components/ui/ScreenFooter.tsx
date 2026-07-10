/**
 * ScreenFooter — the single owner of a bottom CTA's safe-area inset.
 *
 * The #463 pattern, landed once (KEYBOARD_DONE_APPWIDE_RECON §3-B): while
 * the keyboard is up the footer drops its home-indicator inset so the CTA
 * sits snug above the keyboard instead of floating on a ~34pt empty band;
 * keyboard down, it owns `insets.bottom` itself.
 *
 * Host contract: the screen's SafeAreaView must NOT include 'bottom' in its
 * edges (the inset would double-stack), and the passed style must not set
 * paddingBottom (this component applies it last, conditionally).
 * useKeyboardVisible is a boolean-only layout signal — Done bars are the
 * per-instance native accessories, never a listener-positioned view.
 */
import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spacing } from '../../constants';
import { useKeyboardVisible } from '../../hooks/useKeyboardVisible';

interface ScreenFooterProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function ScreenFooter({ children, style, testID }: ScreenFooterProps) {
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardVisible();
  return (
    <View
      testID={testID}
      style={[style, { paddingBottom: keyboardOpen ? Spacing.xs : insets.bottom + Spacing.xs }]}
    >
      {children}
    </View>
  );
}
