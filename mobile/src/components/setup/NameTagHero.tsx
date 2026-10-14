/**
 * NameTagHero — the illustration for /(setup)/recover, "Welcome back — what
 * should we call you?".
 *
 * A "HELLO my name is" tag that drops in and sways gently, with a waving-hand
 * badge and the home/sparkle badges from the Welcome screen's visual language.
 * The tag fills in with the name as the parent types it, so the one question
 * on the screen is answered on the illustration too.
 *
 * Sized for the keyboard: the field autofocuses, so this is almost always seen
 * with the keyboard up. It is deliberately compact (WelcomeHero is 260pt).
 *
 * OTA-safe by construction: composed Views + @expo/vector-icons + Reanimated
 * only (see WelcomeHero). Purely decorative — pointerEvents none and hidden
 * from screen readers; the TextInput below carries the name for assistive
 * tech. Reduced motion renders the resting state with no entrance or loops.
 */
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { BorderRadius, Colors, Shadows, Spacing } from '../../constants';
import { useReducedMotion } from '../../hooks';
import { Text } from '../ui';
import { DriftBlob } from '../illustration/DriftBlob';
import { FloatingBadge, POP_SPRING } from '../illustration/FloatingBadge';

const TAG_WIDTH = 208;
const TAG_TILT_DEG = -4;
const DASH_COUNT = 9;

/** The waving hand: pops in, then waves a few degrees either side. */
function WavingHand({ reduced }: { reduced: boolean }) {
  const pop = useSharedValue(0);
  const wave = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(pop);
      cancelAnimation(wave);
      pop.value = 1;
      wave.value = 0;
      return;
    }
    pop.value = withDelay(420, withSpring(1, POP_SPRING));
    // Two quick waves, a rest, repeat — reads as a greeting, not a twitch.
    wave.value = withDelay(
      700,
      withRepeat(
        withSequence(
          withTiming(16, { duration: 180 }),
          withTiming(-8, { duration: 180 }),
          withTiming(16, { duration: 180 }),
          withTiming(0, { duration: 180 }),
          withTiming(0, { duration: 1600 })
        ),
        -1,
        false
      )
    );
    return () => {
      cancelAnimation(pop);
      cancelAnimation(wave);
    };
  }, [reduced, pop, wave]);

  const style = useAnimatedStyle(() => ({
    opacity: pop.value,
    transform: [{ scale: pop.value }, { rotate: `${wave.value}deg` }],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.hand, style]}>
      <MaterialCommunityIcons name="hand-wave" size={24} color={Colors.white} />
    </Animated.View>
  );
}

/** The tag itself: drops in with a tilt, then sways a degree or so. */
function NameTag({ name, reduced }: { name: string; reduced: boolean }) {
  const drop = useSharedValue(0); // 0 = above + transparent, 1 = resting
  const sway = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(drop);
      cancelAnimation(sway);
      drop.value = 1;
      sway.value = 0;
      return;
    }
    drop.value = withDelay(120, withSpring(1, POP_SPRING));
    sway.value = withDelay(
      900,
      withRepeat(withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }), -1, true)
    );
    return () => {
      cancelAnimation(drop);
      cancelAnimation(sway);
    };
  }, [reduced, drop, sway]);

  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, drop.value * 1.4),
    transform: [
      { translateY: (1 - drop.value) * -28 },
      { rotate: `${TAG_TILT_DEG + (1 - drop.value) * -8 + (sway.value - 0.5) * 3}deg` },
    ],
  }));

  const trimmed = name.trim();

  return (
    <Animated.View pointerEvents="none" style={[styles.tag, style]}>
      <View style={styles.tagBand}>
        <Text variant="h4" weight="bold" color={Colors.white} style={styles.tagHello}>
          HELLO
        </Text>
        <Text variant="caption" color={Colors.whiteHigh}>
          my name is
        </Text>
      </View>
      <View style={styles.tagBody}>
        {trimmed.length > 0 ? (
          <Text
            variant="h3"
            weight="bold"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={styles.tagName}
            testID="name-tag-name"
          >
            {trimmed}
          </Text>
        ) : (
          // Dashes, not a dashed border: Android ignores borderStyle 'dashed'
          // on a single edge, and this must look the same on both platforms.
          <View style={styles.dashRow} testID="name-tag-blank">
            {Array.from({ length: DASH_COUNT }, (_, i) => (
              <View key={i} style={styles.dash} />
            ))}
          </View>
        )}
      </View>
    </Animated.View>
  );
}

export function NameTagHero({ name, testID }: { name: string; testID?: string }) {
  const reduced = useReducedMotion();

  return (
    <View
      style={styles.container}
      testID={testID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <DriftBlob base={styles.blobLeft} driftX={-10} driftY={8} duration={8400} reduced={reduced} />
      <DriftBlob base={styles.blobRight} driftX={9} driftY={-8} duration={7600} reduced={reduced} />

      <NameTag name={name} reduced={reduced} />
      <WavingHand reduced={reduced} />

      <FloatingBadge
        icon={{ set: 'ion', name: 'home' }}
        color={Colors.primary}
        position={styles.badgeHome}
        delay={560}
        size={40}
        reduced={reduced}
      />
      <FloatingBadge
        icon={{ set: 'ion', name: 'sparkles' }}
        color={Colors.accent}
        position={styles.badgeSparkle}
        delay={680}
        size={34}
        twinkle
        reduced={reduced}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: 176,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // --- Blobs (token colors washed via opacity) ---
  blobLeft: {
    top: 6,
    left: '8%',
    width: 140,
    height: 140,
    backgroundColor: Colors.secondary,
    opacity: 0.14,
  },
  blobRight: {
    bottom: 0,
    right: '8%',
    width: 120,
    height: 120,
    backgroundColor: Colors.primary,
    opacity: 0.12,
  },

  // --- The tag ---
  tag: {
    width: TAG_WIDTH,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 2,
    borderColor: Colors.primary,
    overflow: 'hidden',
    ...Shadows.md,
  },
  tagBand: {
    backgroundColor: Colors.primary,
    alignItems: 'center',
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xxs,
  },
  tagHello: {
    letterSpacing: 3,
  },
  tagBody: {
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  tagName: {
    textAlign: 'center',
  },
  dashRow: {
    flexDirection: 'row',
    gap: Spacing.xxs,
    marginTop: Spacing.sm,
  },
  dash: {
    width: 12,
    height: 3,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.textTertiary,
  },

  // --- Badges (parked around the tag) ---
  hand: {
    position: 'absolute',
    top: 10,
    left: '14%',
    width: 44,
    height: 44,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeHome: {
    top: 18,
    right: '14%',
  },
  badgeSparkle: {
    bottom: 14,
    left: '20%',
  },
});
