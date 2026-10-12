/**
 * CelebrationHero — the illustration for /(setup)/complete, "You're all set!".
 *
 * The emotional high point of onboarding: a success medallion pops in, two
 * rings pulse out from it, a burst of confetti flies, and the home/star badges
 * from the Welcome screen settle around it.
 *
 * ★ Timed for a short life. complete.tsx auto-redirects AUTO_REDIRECT_MS
 * (1800ms) after this mounts, so every entrance lands by ~1.2s — anything
 * slower would be cut off mid-flight.
 *
 * OTA-safe by construction: composed Views + @expo/vector-icons + Reanimated
 * only (see WelcomeHero). Purely decorative — pointerEvents none, hidden from
 * screen readers; the headline below carries the meaning. Reduced motion
 * shows the settled medallion and badges with no burst, rings or loops.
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
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { BorderRadius, Colors } from '../../constants';
import { useReducedMotion } from '../../hooks';
import { DriftBlob } from '../illustration/DriftBlob';
import { FloatingBadge, POP_SPRING } from '../illustration/FloatingBadge';

const MEDALLION = 104;
const HALO = 140;
const CONFETTI_COUNT = 18;
const CONFETTI_COLORS = [
  Colors.primary,
  Colors.secondary,
  Colors.accent,
  Colors.success,
  Colors.primaryLight,
];

interface ConfettiSpec {
  angle: number; // radians
  distance: number;
  spin: number; // degrees over the flight
  color: string;
  shape: 'strip' | 'dot';
  delay: number;
}

// Deterministic, not random: the burst looks the same on every render and in
// every screenshot, and a test can count it.
const CONFETTI: ConfettiSpec[] = Array.from({ length: CONFETTI_COUNT }, (_, i) => {
  const angle = (i / CONFETTI_COUNT) * Math.PI * 2 + (i % 2 === 0 ? 0.12 : -0.08);
  return {
    angle,
    distance: 96 + ((i * 37) % 44),
    spin: (i % 2 === 0 ? 1 : -1) * (180 + ((i * 53) % 180)),
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    shape: i % 3 === 0 ? 'dot' : 'strip',
    delay: 140 + (i % 4) * 35,
  };
});

/** One confetti piece: flies out along its angle, tumbles, drops a little, fades. */
function ConfettiPiece({ spec, reduced }: { spec: ConfettiSpec; reduced: boolean }) {
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(t);
      t.value = 0;
      return;
    }
    t.value = withDelay(
      spec.delay,
      withTiming(1, { duration: 1050, easing: Easing.out(Easing.cubic) })
    );
    return () => cancelAnimation(t);
  }, [reduced, spec.delay, t]);

  const dx = Math.cos(spec.angle) * spec.distance;
  const dy = Math.sin(spec.angle) * spec.distance;

  const style = useAnimatedStyle(() => ({
    // In fast, hold, then out over the back half. Resting state (t=0 or 1) is
    // invisible, so reduced motion simply never shows the burst.
    opacity:
      t.value === 0
        ? 0
        : t.value < 0.15
          ? t.value / 0.15
          : t.value < 0.55
            ? 1
            : (1 - t.value) / 0.45,
    transform: [
      { translateX: dx * t.value },
      // A little gravity on the way out so it reads as confetti, not a ring.
      { translateY: dy * t.value + 26 * t.value * t.value },
      { rotate: `${spec.spin * t.value}deg` },
    ],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        spec.shape === 'dot' ? styles.confettiDot : styles.confettiStrip,
        { backgroundColor: spec.color },
        style,
      ]}
    />
  );
}

/** A ring that expands out of the medallion once and fades. */
function PulseRing({ delay, reduced }: { delay: number; reduced: boolean }) {
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(t);
      t.value = 0;
      return;
    }
    t.value = withDelay(delay, withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) }));
    return () => cancelAnimation(t);
  }, [reduced, delay, t]);

  const style = useAnimatedStyle(() => ({
    opacity: t.value === 0 ? 0 : 0.55 * (1 - t.value),
    transform: [{ scale: 0.9 + t.value * 0.8 }],
  }));

  return <Animated.View pointerEvents="none" style={[styles.ring, style]} />;
}

/** The medallion: a soft halo with the success disc and tick popping in on it. */
function Medallion({ reduced }: { reduced: boolean }) {
  const pop = useSharedValue(0);
  const tick = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(pop);
      cancelAnimation(tick);
      pop.value = 1;
      tick.value = 1;
      return;
    }
    pop.value = withSpring(1, POP_SPRING);
    // The tick lands a beat after the disc, so it reads as "checked".
    tick.value = withDelay(220, withSpring(1, POP_SPRING));
    return () => {
      cancelAnimation(pop);
      cancelAnimation(tick);
    };
  }, [reduced, pop, tick]);

  const discStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, pop.value * 1.5),
    transform: [{ scale: pop.value }],
  }));
  const tickStyle = useAnimatedStyle(() => ({
    opacity: tick.value,
    transform: [{ scale: tick.value }, { rotate: `${(1 - tick.value) * -30}deg` }],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.halo, discStyle]}>
      <View style={styles.disc}>
        <Animated.View style={tickStyle}>
          <Ionicons name="checkmark" size={60} color={Colors.white} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

export function CelebrationHero({ testID }: { testID?: string }) {
  const reduced = useReducedMotion();

  return (
    <View
      style={styles.container}
      testID={testID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <DriftBlob base={styles.blobLeft} driftX={-10} driftY={9} duration={8600} reduced={reduced} />
      <DriftBlob
        base={styles.blobRight}
        driftX={10}
        driftY={-8}
        duration={7800}
        reduced={reduced}
      />

      <PulseRing delay={180} reduced={reduced} />
      <PulseRing delay={420} reduced={reduced} />
      {CONFETTI.map((spec, i) => (
        <ConfettiPiece key={i} spec={spec} reduced={reduced} />
      ))}
      <Medallion reduced={reduced} />

      <FloatingBadge
        icon={{ set: 'ion', name: 'star' }}
        color={Colors.secondary}
        position={styles.badgeStar}
        delay={520}
        size={40}
        twinkle
        reduced={reduced}
      />
      <FloatingBadge
        icon={{ set: 'ion', name: 'home' }}
        color={Colors.primary}
        position={styles.badgeHome}
        delay={620}
        size={40}
        reduced={reduced}
      />
      <FloatingBadge
        icon={{ set: 'ion', name: 'gift' }}
        color={Colors.accent}
        position={styles.badgeGift}
        delay={720}
        size={34}
        reduced={reduced}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // --- Blobs (token colors washed via opacity) ---
  blobLeft: {
    top: 10,
    left: '6%',
    width: 150,
    height: 150,
    backgroundColor: Colors.success,
    opacity: 0.12,
  },
  blobRight: {
    bottom: 6,
    right: '6%',
    width: 140,
    height: 140,
    backgroundColor: Colors.secondary,
    opacity: 0.14,
  },

  // --- Medallion ---
  halo: {
    width: HALO,
    height: HALO,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.successLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disc: {
    width: MEDALLION,
    height: MEDALLION,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: HALO,
    height: HALO,
    borderRadius: BorderRadius.circle,
    borderWidth: 3,
    borderColor: Colors.success,
  },

  // --- Confetti (absolutely centred; transforms carry them out) ---
  confettiStrip: {
    position: 'absolute',
    width: 8,
    height: 14,
    borderRadius: BorderRadius.sm,
  },
  confettiDot: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: BorderRadius.circle,
  },

  // --- Badges ---
  badgeStar: {
    top: 18,
    right: '20%',
  },
  badgeHome: {
    bottom: 22,
    left: '18%',
  },
  badgeGift: {
    top: 34,
    left: '22%',
  },
});
