/**
 * PendingConfirmationHero — the illustration for subscribe.tsx's #770
 * "Still Confirming" state.
 *
 * Replaces a grey clock on a bare screen, shown to someone anxious about
 * money. The job is calm, not celebration: an hourglass that turns over every
 * couple of seconds inside a slowly breathing halo, with three dots ticking
 * underneath — "we're still working on it".
 *
 * ★ Colour is a claim. Brand blue only: no success green (that says "paid"),
 * no error red (that says "failed"). The server has confirmed neither, and the
 * copy beside this is careful to assert neither (#770) — the art must not
 * assert one either.
 *
 * OTA-safe by construction: composed Views + @expo/vector-icons + Reanimated
 * only (see setup/WelcomeHero). Purely decorative — pointerEvents none, hidden
 * from screen readers. Reduced motion shows the resting hourglass with no turn,
 * breath or dots animation.
 */
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { BorderRadius, Colors, Shadows, Spacing } from '../../constants';
import { useReducedMotion } from '../../hooks';
import { DriftBlob } from '../illustration/DriftBlob';

const DISC = 96;
const HALO_OUTER = 156;
const HALO_INNER = 124;
const TURN_MS = 700;
const REST_MS = 1500;
const DOT_COUNT = 3;

/** The outer halo: a slow in-and-out breath. */
function Halo({ reduced }: { reduced: boolean }) {
  const breath = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(breath);
      breath.value = 0.5;
      return;
    }
    breath.value = withRepeat(
      withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
    return () => cancelAnimation(breath);
  }, [reduced, breath]);

  const outer = useAnimatedStyle(() => ({
    transform: [{ scale: 0.92 + breath.value * 0.1 }],
  }));
  const inner = useAnimatedStyle(() => ({
    transform: [{ scale: 0.96 + breath.value * 0.06 }],
  }));

  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.haloOuter, outer]} />
      <Animated.View pointerEvents="none" style={[styles.haloInner, inner]} />
    </>
  );
}

/** The hourglass: rests, turns over, rests. A half turn looks identical to the
 * start, so the snap back to 0 between cycles is invisible. */
function Hourglass({ reduced }: { reduced: boolean }) {
  const turn = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(turn);
      turn.value = 0;
      return;
    }
    turn.value = withRepeat(
      withSequence(
        withDelay(
          REST_MS,
          withTiming(1, { duration: TURN_MS, easing: Easing.inOut(Easing.cubic) })
        ),
        withTiming(0, { duration: 0 })
      ),
      -1,
      false
    );
    return () => cancelAnimation(turn);
  }, [reduced, turn]);

  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.value * 180}deg` }],
  }));

  return (
    <View style={styles.disc}>
      <Animated.View style={style}>
        <Ionicons name="hourglass-outline" size={42} color={Colors.primary} />
      </Animated.View>
    </View>
  );
}

/** One of the three "still working" dots, lit in turn. */
function TickDot({ index, reduced }: { index: number; reduced: boolean }) {
  const lit = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(lit);
      lit.value = 0.5;
      return;
    }
    lit.value = withDelay(
      index * 220,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 360, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 360, easing: Easing.in(Easing.quad) }),
          withTiming(0, { duration: DOT_COUNT * 220 - 60 })
        ),
        -1,
        false
      )
    );
    return () => cancelAnimation(lit);
  }, [reduced, index, lit]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.3 + lit.value * 0.7,
    transform: [{ translateY: lit.value * -4 }],
  }));

  return <Animated.View pointerEvents="none" style={[styles.dot, style]} />;
}

export function PendingConfirmationHero({ testID }: { testID?: string }) {
  const reduced = useReducedMotion();

  return (
    <View
      style={styles.container}
      testID={testID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <DriftBlob base={styles.blobLeft} driftX={-8} driftY={7} duration={9200} reduced={reduced} />
      <DriftBlob base={styles.blobRight} driftX={8} driftY={-7} duration={8400} reduced={reduced} />

      <View style={styles.stage}>
        <Halo reduced={reduced} />
        <Hourglass reduced={reduced} />
      </View>
      <View style={styles.dotRow}>
        {Array.from({ length: DOT_COUNT }, (_, i) => (
          <TickDot key={i} index={i} reduced={reduced} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: 208,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // --- Blobs (brand blues only — see the colour note above) ---
  blobLeft: {
    top: 4,
    left: '10%',
    width: 120,
    height: 120,
    backgroundColor: Colors.primaryLight,
    opacity: 0.14,
  },
  blobRight: {
    bottom: 10,
    right: '10%',
    width: 110,
    height: 110,
    backgroundColor: Colors.primary,
    opacity: 0.08,
  },

  // --- Hourglass stage ---
  stage: {
    width: HALO_OUTER,
    height: HALO_OUTER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  haloOuter: {
    position: 'absolute',
    width: HALO_OUTER,
    height: HALO_OUTER,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.primary,
    opacity: 0.07,
  },
  haloInner: {
    position: 'absolute',
    width: HALO_INNER,
    height: HALO_INNER,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.infoLight,
  },
  disc: {
    width: DISC,
    height: DISC,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.surface,
    borderWidth: 3,
    borderColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.md,
  },

  // --- Dots ---
  dotRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginTop: Spacing.xs,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.primary,
  },
});
