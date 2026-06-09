/**
 * WelcomeHero — the animated, on-brand centerpiece for the setup welcome
 * screen. Replaces the throwaway emoji/gradient `WelcomeDecor` stopgap.
 *
 * Composition (three stacked layers in one decorative container):
 *   1. Drifting background blobs — soft token-colored circles at low opacity.
 *   2. A View-composed house (roof = border-triangle, body, door, windows).
 *   3. Four floating icon badges (XP star, completion check, reward gift,
 *      points coin) parked around the house.
 *
 * OTA-safe by construction (Tier 0): all motion is transform/opacity via
 * `react-native-reanimated` (4.1.6, in the 1.0.5 binary; worklets plugin is
 * auto-injected by babel-preset-expo). All art is composed RN `View`s +
 * `@expo/vector-icons` glyphs — NO react-native-svg / lottie / pager-view, so
 * nothing forces a native rebuild. Ships via `eas update`.
 *
 * Purely decorative: the whole layer is `pointerEvents="none"` and hidden from
 * screen readers. The interactive CTAs live in the screen, outside this tree.
 *
 * Reduced motion: when the OS "Reduce Motion" setting is on, every element
 * renders in its final resting state with no entrance and no idle loops.
 *
 * Final pixel placement of the badges is tuned on-device (Leke's device gate);
 * the positions here are the approved-concept approximation.
 */
import { useEffect } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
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
import { useReducedMotion } from '../../hooks';

// Springy pop used for both the house and the badge entrances — low damping
// gives a cartoon overshoot before settling at 1.
const POP_SPRING = { damping: 9, stiffness: 150, mass: 0.6 } as const;

/**
 * A soft background circle that drifts continuously. Color comes from a token;
 * the wash is achieved with the `opacity` style (no new tint hexes).
 */
function DriftBlob({
  base,
  driftX,
  driftY,
  duration,
  reduced,
}: {
  base: ViewStyle;
  driftX: number;
  driftY: number;
  duration: number;
  reduced: boolean;
}) {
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

type BadgeIcon =
  | { set: 'ion'; name: keyof typeof Ionicons.glyphMap }
  | { set: 'mci'; name: keyof typeof MaterialCommunityIcons.glyphMap };

/**
 * A circular icon badge that pops in (scale + fade), then idle-floats. The
 * star variant additionally twinkles (scale + opacity) once it has settled.
 */
function FloatingBadge({
  icon,
  color,
  position,
  delay,
  twinkle = false,
  reduced,
}: {
  icon: BadgeIcon;
  color: string;
  position: ViewStyle;
  delay: number;
  twinkle?: boolean;
  reduced: boolean;
}) {
  const pop = useSharedValue(0); // entrance scale 0 -> 1
  const opacity = useSharedValue(0); // entrance fade
  const float = useSharedValue(0); // idle vertical drift
  const tw = useSharedValue(1); // twinkle scale multiplier (star only)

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

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.badge, { backgroundColor: color }, position, style]}
    >
      {icon.set === 'ion' ? (
        <Ionicons name={icon.name} size={24} color={Colors.white} />
      ) : (
        <MaterialCommunityIcons name={icon.name} size={24} color={Colors.white} />
      )}
    </Animated.View>
  );
}

/**
 * A one-shot sparkle: a small dot that bursts outward (scale 0.2 -> 1.7)
 * while fading in and back out, once, around the time the house settles.
 * Under reduced motion it never appears (its resting state is invisible —
 * opacity ends at 0 either way).
 */
function SparkleBurst({
  color,
  position,
  delay,
  reduced,
  testID,
}: {
  color: string;
  position: ViewStyle;
  delay: number;
  reduced: boolean;
  testID?: string;
}) {
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(t);
      t.value = 0;
      return;
    }
    t.value = withDelay(delay, withTiming(1, { duration: 800, easing: Easing.out(Easing.cubic) }));
    return () => cancelAnimation(t);
  }, [reduced, delay, t]);

  const style = useAnimatedStyle(() => ({
    // Fade in over the first 45% of the burst, back out over the rest —
    // mirrors the concept's `burst` keyframes (opacity 0 -> 1@45% -> 0).
    opacity: t.value <= 0.45 ? t.value / 0.45 : 1 - (t.value - 0.45) / 0.55,
    transform: [{ scale: 0.2 + t.value * 1.5 }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      testID={testID}
      style={[styles.sparkle, { backgroundColor: color }, position, style]}
    />
  );
}

/** The View-composed house: roof triangle + body + door + two windows. */
function House({ reduced }: { reduced: boolean }) {
  const scale = useSharedValue(0.55); // entrance pop
  const opacity = useSharedValue(0);
  const bob = useSharedValue(0); // idle vertical bob

  useEffect(() => {
    if (reduced) {
      cancelAnimation(scale);
      cancelAnimation(opacity);
      cancelAnimation(bob);
      scale.value = 1;
      opacity.value = 1;
      bob.value = 0;
      return;
    }
    scale.value = withDelay(350, withSpring(1, POP_SPRING));
    opacity.value = withDelay(350, withTiming(1, { duration: 400 }));
    bob.value = withDelay(
      750,
      withRepeat(withTiming(-7, { duration: 1800, easing: Easing.inOut(Easing.sin) }), -1, true)
    );
    return () => {
      cancelAnimation(scale);
      cancelAnimation(opacity);
      cancelAnimation(bob);
    };
  }, [reduced, scale, opacity, bob]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: bob.value }, { scale: scale.value }],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.house, style]}>
      <View style={styles.roof} />
      <View style={styles.body}>
        <View style={styles.windowRow}>
          <View style={[styles.window, styles.windowPink]} />
          <View style={[styles.window, styles.windowBlue]} />
        </View>
        <View style={styles.door} />
      </View>
    </Animated.View>
  );
}

export function WelcomeHero({ testID }: { testID?: string }) {
  const reduced = useReducedMotion();

  return (
    <View
      style={styles.container}
      testID={testID}
      pointerEvents="none"
      // Decorative — keep the whole hero out of the accessibility tree.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {/* Layer 1 — drifting background blobs (token colors, low opacity). */}
      <DriftBlob
        base={styles.blobTopRight}
        driftX={10}
        driftY={8}
        duration={8200}
        reduced={reduced}
      />
      <DriftBlob
        base={styles.blobBottomLeft}
        driftX={-12}
        driftY={10}
        duration={9000}
        reduced={reduced}
      />
      <DriftBlob
        base={styles.blobBottomRight}
        driftX={8}
        driftY={-9}
        duration={7600}
        reduced={reduced}
      />
      <DriftBlob
        base={styles.blobSmallA}
        driftX={9}
        driftY={-7}
        duration={7000}
        reduced={reduced}
      />
      <DriftBlob
        base={styles.blobSmallB}
        driftX={-8}
        driftY={8}
        duration={8600}
        reduced={reduced}
      />

      {/* Layer 2 — the house, with one-shot sparkle bursts as it settles. */}
      <House reduced={reduced} />
      <SparkleBurst
        color={Colors.secondary}
        position={styles.sparkleA}
        delay={900}
        reduced={reduced}
        testID={testID ? `${testID}-sparkle-a` : undefined}
      />
      <SparkleBurst
        color={Colors.primary}
        position={styles.sparkleB}
        delay={1000}
        reduced={reduced}
        testID={testID ? `${testID}-sparkle-b` : undefined}
      />
      <SparkleBurst
        color={Colors.accent}
        position={styles.sparkleC}
        delay={1050}
        reduced={reduced}
        testID={testID ? `${testID}-sparkle-c` : undefined}
      />
      <SparkleBurst
        color={Colors.success}
        position={styles.sparkleD}
        delay={1100}
        reduced={reduced}
        testID={testID ? `${testID}-sparkle-d` : undefined}
      />

      {/* Layer 3 — four floating icon badges. */}
      <FloatingBadge
        icon={{ set: 'mci', name: 'currency-usd' }}
        color={Colors.primary}
        position={styles.badgeCoin}
        delay={850}
        reduced={reduced}
      />
      <FloatingBadge
        icon={{ set: 'ion', name: 'star' }}
        color={Colors.secondary}
        position={styles.badgeStar}
        delay={950}
        twinkle
        reduced={reduced}
      />
      <FloatingBadge
        icon={{ set: 'ion', name: 'checkmark' }}
        color={Colors.success}
        position={styles.badgeCheck}
        delay={1000}
        reduced={reduced}
      />
      <FloatingBadge
        icon={{ set: 'ion', name: 'gift' }}
        color={Colors.accent}
        position={styles.badgeGift}
        delay={1100}
        reduced={reduced}
      />
    </View>
  );
}

const HOUSE_WIDTH = 124;
const ROOF_HALF = 64; // roof overhangs the body slightly on each side
const BADGE_SIZE = 48;

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: 260,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // --- Blobs (token colors washed via opacity — no new hexes) ---
  blob: {
    position: 'absolute',
    borderRadius: BorderRadius.circle,
  },
  blobTopRight: {
    top: 4,
    right: 18,
    width: 150,
    height: 150,
    backgroundColor: Colors.primary,
    opacity: 0.12,
  },
  blobBottomLeft: {
    bottom: 2,
    left: 6,
    width: 170,
    height: 170,
    backgroundColor: Colors.secondary,
    opacity: 0.14,
  },
  blobBottomRight: {
    bottom: 18,
    right: 28,
    width: 110,
    height: 110,
    backgroundColor: Colors.accent,
    opacity: 0.1,
  },
  blobSmallA: {
    top: 40,
    left: 28,
    width: 92,
    height: 92,
    backgroundColor: Colors.primaryLight,
    opacity: 0.12,
  },
  blobSmallB: {
    top: 86,
    right: 44,
    width: 80,
    height: 80,
    backgroundColor: Colors.success,
    opacity: 0.1,
  },

  // --- House ---
  house: {
    alignItems: 'center',
  },
  roof: {
    width: 0,
    height: 0,
    borderLeftWidth: ROOF_HALF,
    borderRightWidth: ROOF_HALF,
    borderBottomWidth: 44,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: Colors.primary,
  },
  body: {
    width: HOUSE_WIDTH,
    height: 96,
    marginTop: -2,
    backgroundColor: Colors.surface,
    borderWidth: 3,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    paddingTop: 16,
  },
  windowRow: {
    flexDirection: 'row',
    gap: 16,
  },
  window: {
    width: 22,
    height: 22,
    borderRadius: BorderRadius.circle,
  },
  windowPink: {
    backgroundColor: Colors.accent,
  },
  windowBlue: {
    backgroundColor: Colors.primaryLight,
  },
  door: {
    position: 'absolute',
    bottom: 0,
    width: 30,
    height: 40,
    backgroundColor: Colors.secondary,
    borderTopLeftRadius: BorderRadius.sm,
    borderTopRightRadius: BorderRadius.sm,
  },

  // --- Sparkles (one-shot bursts around the house, concept `spk`) ---
  sparkle: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: BorderRadius.circle,
  },
  sparkleA: {
    top: 48,
    left: '34%',
  },
  sparkleB: {
    top: 58,
    right: '32%',
  },
  sparkleC: {
    top: '58%',
    left: '30%',
  },
  sparkleD: {
    top: '62%',
    right: '30%',
  },

  // --- Badges (positions are the concept approximation; on-device tuned) ---
  badge: {
    position: 'absolute',
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: BorderRadius.circle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeCoin: {
    top: 36,
    left: '20%',
  },
  badgeStar: {
    top: 22,
    right: '18%',
  },
  badgeCheck: {
    top: '46%',
    right: '12%',
  },
  badgeGift: {
    bottom: 34,
    left: '16%',
  },
});
