/**
 * ScrollFadeEdge — a decorative "more below" fade over the bottom edge of a
 * scroll region that a pinned footer clips.
 *
 * Host contract: the ScrollView and this component are siblings inside a
 * `flex: 1` wrapper (this positions itself absolutely against that wrapper, NOT
 * against the screen — it must never overlap the footer itself). Drive
 * `visible` from useScrollEndFade so the fade is absent when the content fits
 * and when the user has reached the end; a fade with nothing below it is a
 * false affordance.
 *
 * Decorative and non-interactive: pointerEvents none so taps pass through to
 * the content underneath, and hidden from the accessibility tree — a
 * screen-reader user is never in the clipped-content trap this addresses.
 *
 * expo-linear-gradient is already in ios/Podfile.lock (OTA-safe, no binary
 * implication).
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { Colors, Spacing } from '../../constants';

interface ScrollFadeEdgeProps {
  visible: boolean;
}

export function ScrollFadeEdge({ visible }: ScrollFadeEdgeProps) {
  if (!visible) return null;
  return (
    <LinearGradient
      // backgroundFade is the zero-alpha form of `background`, not
      // 'transparent' — see the token's comment.
      colors={[Colors.backgroundFade, Colors.background]}
      style={styles.fade}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

const styles = StyleSheet.create({
  fade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: Spacing.lg,
  },
});
