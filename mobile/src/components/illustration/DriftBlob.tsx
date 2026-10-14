/**
 * DriftBlob — a soft background circle that drifts continuously.
 *
 * Shared by the setup heroes (WelcomeHero, NameTagHero, CelebrationHero) and
 * the subscription PendingConfirmationHero. Color and size come from the
 * caller's `base` style (token colors, washed via `opacity` — no new tint
 * hexes). OTA-safe: transform-only Reanimated motion, no native art deps.
 * Under reduced motion it rests at its origin.
 */
import { useEffect } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { BorderRadius } from '../../constants';

interface DriftBlobProps {
  base: ViewStyle;
  driftX: number;
  driftY: number;
  duration: number;
  reduced: boolean;
}

export function DriftBlob({ base, driftX, driftY, duration, reduced }: DriftBlobProps) {
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(t);
      t.value = 0;
      return;
    }
    t.value = withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(t);
  }, [reduced, duration, t]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: t.value * driftX }, { translateY: t.value * driftY }],
  }));

  return <Animated.View pointerEvents="none" style={[styles.blob, base, style]} />;
}

const styles = StyleSheet.create({
  blob: {
    position: 'absolute',
    borderRadius: BorderRadius.circle,
  },
});
