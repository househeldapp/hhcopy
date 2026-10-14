/**
 * FloatingBadge — a circular icon badge that pops in (scale + fade), then
 * idle-floats. The `twinkle` variant also pulses scale + opacity once settled.
 *
 * Shared by the setup heroes and the subscription PendingConfirmationHero.
 * Glyphs are @expo/vector-icons fonts (in the binary), motion is Reanimated —
 * OTA-safe. Under reduced motion it renders in its final resting state.
 */
import { useEffect } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { BorderRadius, Colors } from '../../constants';

// Springy pop — low damping gives a cartoon overshoot before settling at 1.
export const POP_SPRING = { damping: 9, stiffness: 150, mass: 0.6 } as const;

export type BadgeIcon =
  | { set: 'ion'; name: keyof typeof Ionicons.glyphMap }
  | { set: 'mci'; name: keyof typeof MaterialCommunityIcons.glyphMap };

const DEFAULT_SIZE = 48;

interface FloatingBadgeProps {
  icon: BadgeIcon;
  color: string;
  position: ViewStyle;
  delay: number;
  reduced: boolean;
  twinkle?: boolean;
  /** Diameter in points; the glyph scales with it. Defaults to 48. */
  size?: number;
}

export function FloatingBadge({
  icon,
  color,
  position,
  delay,
  reduced,
  twinkle = false,
  size = DEFAULT_SIZE,
}: FloatingBadgeProps) {
  const pop = useSharedValue(0); // entrance scale 0 -> 1
  const opacity = useSharedValue(0); // entrance fade
  const float = useSharedValue(0); // idle vertical drift
  const tw = useSharedValue(1); // twinkle scale multiplier

  useEffect(() => {
    if (reduced) {
      cancelAnimation(pop);
      cancelAnimation(opacity);
      cancelAnimation(float);
      cancelAnimation(tw);
      pop.value = 1;
      opacity.value = 1;
      float.value = 0;
      tw.value = 1;
      return;
    }
    pop.value = withDelay(delay, withSpring(1, POP_SPRING));
    opacity.value = withDelay(delay, withTiming(1, { duration: 360 }));
    // Idle float starts after the badge has popped in.
    float.value = withDelay(
      delay + 320,
      withRepeat(withTiming(-9, { duration: 1700, easing: Easing.inOut(Easing.sin) }), -1, true)
    );
    if (twinkle) {
      tw.value = withDelay(
        delay + 360,
        withRepeat(withTiming(1.2, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true)
      );
    }
    return () => {
      cancelAnimation(pop);
      cancelAnimation(opacity);
      cancelAnimation(float);
      cancelAnimation(tw);
    };
  }, [reduced, delay, twinkle, pop, opacity, float, tw]);

  const style = useAnimatedStyle(() => ({
    opacity: twinkle ? opacity.value * (0.7 + 0.3 * tw.value) : opacity.value,
    transform: [{ translateY: float.value }, { scale: pop.value * tw.value }],
  }));

  const glyphSize = Math.round(size / 2);

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.badge, { width: size, height: size, backgroundColor: color }, position, style]}
    >
      {icon.set === 'ion' ? (
        <Ionicons name={icon.name} size={glyphSize} color={Colors.white} />
      ) : (
        <MaterialCommunityIcons name={icon.name} size={glyphSize} color={Colors.white} />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    borderRadius: BorderRadius.circle,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
