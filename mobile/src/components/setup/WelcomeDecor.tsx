/**
 * WelcomeDecor — decorative-only background for the setup welcome screen.
 *
 * QA-10 #1 → playful crank (1.0.5 OTA): the original hybrid-B was a quiet
 * "parent-facing" tint (0.12 gradient wash + 0.15 emoji). This pushes it to
 * its playful ceiling within the shipped binary's limits — emoji rendered as
 * full-size, full-opacity CHARACTERS (not a faint wash), springy cartoon-timed
 * motion (pop-in + bob + wobble + scale-breath, not the old subtle pulse), and
 * a bolder warm sunburst gradient. Goal: reads as "kiddy + pop" while still
 * sitting behind the hero copy.
 *
 * OTA-safe by construction: core RN `Animated` (transform + opacity only, all
 * native-driver) + `expo-linear-gradient` only, both verified in the 1.0.5
 * binary (Podfile.lock). NO react-native-svg (absent from the binary), NO
 * reanimated, NO Lottie. The real cartoon illustration (Lottie/SVG) is the
 * 1.0.6 flagship item — see DEFERRED.md, it needs a native rebuild + an art
 * asset. `pointerEvents="none"` so the layer can never intercept the CTA taps.
 * Render it as the first child of the screen so it sits behind the content.
 */
import { useEffect, useRef } from 'react';
import { Animated, type DimensionValue, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { Colors } from '../../constants';

type AccentPos = { top: DimensionValue; left?: DimensionValue; right?: DimensionValue };

type Accent = {
  emoji: string;
  size: number;
  delay: number;
  pos: AccentPos;
  // Cartoon-motion personality — each accent bobs/wobbles/breathes its own way.
  bob: number; // vertical travel (px)
  spin: number; // wobble amplitude (deg)
  scaleTo: number; // breathing peak scale
  period: number; // loop half-period (ms)
};

// Full-opacity, full-size kid-friendly characters parked in the side margins
// and corners so they frame — never cover — the centered hero copy + CTAs.
const ACCENTS: readonly Accent[] = [
  { emoji: '🏠', size: 56, delay: 0, pos: { top: '11%', left: '7%' }, bob: 14, spin: 7, scaleTo: 1.1, period: 1500 }, // prettier-ignore
  { emoji: '⭐', size: 44, delay: 220, pos: { top: '8%', right: '9%' }, bob: 10, spin: 16, scaleTo: 1.18, period: 1150 }, // prettier-ignore
  { emoji: '🎁', size: 52, delay: 440, pos: { top: '45%', left: '6%' }, bob: 16, spin: 9, scaleTo: 1.12, period: 1700 }, // prettier-ignore
  { emoji: '🎉', size: 48, delay: 320, pos: { top: '40%', right: '7%' }, bob: 13, spin: 12, scaleTo: 1.15, period: 1300 }, // prettier-ignore
  { emoji: '🚀', size: 46, delay: 660, pos: { top: '66%', left: '11%' }, bob: 18, spin: 6, scaleTo: 1.1, period: 1600 }, // prettier-ignore
  { emoji: '✨', size: 40, delay: 540, pos: { top: '62%', right: '12%' }, bob: 9, spin: 20, scaleTo: 1.22, period: 1050 }, // prettier-ignore
];

function FloatingAccent({ emoji, size, delay, pos, bob, spin, scaleTo, period }: Accent) {
  // Entrance: spring pop-in from nothing (cartoon overshoot + fade).
  const enter = useRef(new Animated.Value(0)).current;
  // Loop: one driver for bob + wobble, one for the breathing scale.
  const t = useRef(new Animated.Value(0)).current;
  const s = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const popIn = Animated.spring(enter, {
      toValue: 1,
      delay,
      friction: 4, // low friction → bouncy cartoon overshoot
      tension: 90,
      useNativeDriver: true,
    });

    const bobLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, {
          toValue: 1,
          duration: period,
          delay,
          // Elastic overshoot reads as a springy bounce, not a smooth pulse.
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(t, {
          toValue: 0,
          duration: period,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );

    const breatheLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(s, {
          toValue: 1,
          duration: period * 0.85,
          delay,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(s, {
          toValue: 0,
          duration: period * 0.85,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    popIn.start();
    bobLoop.start();
    breatheLoop.start();
    return () => {
      popIn.stop();
      bobLoop.stop();
      breatheLoop.stop();
    };
  }, [enter, t, s, delay, period]);

  // bob: up-and-down travel; small phase offset via the [0,0.5,1] stops gives
  // a livelier hop than a straight 0→1 ramp.
  const translateY = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -bob, 0] });
  const rotate = t.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [`-${spin}deg`, `${spin}deg`, `-${spin}deg`],
  });
  const breathe = s.interpolate({ inputRange: [0, 1], outputRange: [1, scaleTo] });
  // Final scale = entrance pop × breathing, so it springs in then keeps living.
  const scale = Animated.multiply(enter, breathe);

  return (
    <Animated.Text
      style={[
        styles.accent,
        pos,
        { fontSize: size, opacity: enter, transform: [{ translateY }, { rotate }, { scale }] },
      ]}
      // Emoji are decorative; hide from screen readers.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {emoji}
    </Animated.Text>
  );
}

// Slow "breathing" scale for the soft background blobs — adds quiet life behind
// the bouncy emoji without competing with them. Native-driver (transform only).
function BreathingCircle({ style, period }: { style: object; period: number }) {
  const b = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(b, { toValue: 1, duration: period, easing: Easing.inOut(Easing.sin), useNativeDriver: true }), // prettier-ignore
        Animated.timing(b, { toValue: 0, duration: period, easing: Easing.inOut(Easing.sin), useNativeDriver: true }), // prettier-ignore
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [b, period]);
  const scale = b.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  return <Animated.View style={[styles.circle, style, { transform: [{ scale }] }]} />;
}

export function WelcomeDecor({ testID }: { testID?: string }) {
  return (
    <View style={styles.layer} pointerEvents="none" testID={testID}>
      {/* Bolder warm sunburst — gold → amber → coral, behind the hero. */}
      <LinearGradient
        colors={['#FFE08A', '#FFB347', '#FF8A65']}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={styles.gradient}
      />
      <BreathingCircle style={styles.circleTopRight} period={3200} />
      <BreathingCircle style={styles.circleBottomLeft} period={3800} />
      {ACCENTS.map(a => (
        <FloatingAccent key={a.emoji} {...a} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  // Bolder warm wash behind the hero — higher opacity + bigger footprint than
  // the original 0.12 tint, but still soft enough that the dark logo/headline
  // stay legible on top.
  gradient: {
    position: 'absolute',
    top: '3%',
    left: '3%',
    right: '3%',
    height: '50%',
    borderRadius: 44,
    opacity: 0.32,
  },
  circle: {
    position: 'absolute',
    borderRadius: 999,
  },
  circleTopRight: {
    top: '6%',
    right: '-12%',
    width: 210,
    height: 210,
    backgroundColor: Colors.secondary,
    opacity: 0.16,
  },
  circleBottomLeft: {
    bottom: '12%',
    left: '-16%',
    width: 250,
    height: 250,
    backgroundColor: Colors.accent,
    opacity: 0.12,
  },
  accent: {
    position: 'absolute',
    // Real, full-strength characters now — not the old 0.15 ghost wash.
    opacity: 1,
  },
});
