/**
 * WelcomeDecor — decorative-only background for the setup welcome screen.
 *
 * QA-10 #1, hybrid concept B: B's adult/trustworthy structure (a soft diagonal
 * gradient wash + two faint geometric circles) carrying a quiet playful nod
 * (2-3 emoji accents at low opacity with a gentle float). Tuned for a
 * parent-facing signup moment — personality without "kids-app-for-kids".
 *
 * OTA-safe by construction: core RN `Animated` + `expo-linear-gradient` only,
 * both verified in the 1.0.5 binary (Podfile.lock). NO react-native-svg (absent
 * from the binary), NO reanimated. `pointerEvents="none"` so the layer can
 * never intercept the CTA taps. Render it as the first child of the screen so
 * it sits behind the content.
 */
import { useEffect, useRef } from 'react';
import { Animated, type DimensionValue, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { Colors } from '../../constants';

type AccentPos = { top: DimensionValue; left?: DimensionValue; right?: DimensionValue };

const ACCENTS: ReadonlyArray<{ emoji: string; size: number; delay: number; pos: AccentPos }> = [
  { emoji: '🏠', size: 40, delay: 0, pos: { top: '13%', left: '12%' } },
  { emoji: '⭐', size: 32, delay: 1200, pos: { top: '29%', right: '14%' } },
  { emoji: '🎁', size: 38, delay: 600, pos: { top: '52%', left: '17%' } },
];

function FloatingAccent({
  emoji,
  size,
  delay,
  pos,
}: {
  emoji: string;
  size: number;
  delay: number;
  pos: AccentPos;
}) {
  const t = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // Gentle float — no livelier than a slow pulse (≈4.4s round trip, ±8px).
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, {
          toValue: 1,
          duration: 2200,
          delay,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(t, {
          toValue: 0,
          duration: 2200,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [t, delay]);

  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [0, -8] });

  return (
    <Animated.Text
      style={[styles.accent, pos, { fontSize: size, transform: [{ translateY }] }]}
      // Emoji are decorative; hide from screen readers.
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {emoji}
    </Animated.Text>
  );
}

export function WelcomeDecor({ testID }: { testID?: string }) {
  return (
    <View style={styles.layer} pointerEvents="none" testID={testID}>
      <LinearGradient
        colors={[Colors.primaryLight, Colors.secondary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.gradient}
      />
      <View style={[styles.circle, styles.circleTopRight]} />
      <View style={[styles.circle, styles.circleBottomLeft]} />
      {ACCENTS.map(a => (
        <FloatingAccent key={a.emoji} emoji={a.emoji} size={a.size} delay={a.delay} pos={a.pos} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  // Soft diagonal wash behind the hero — low opacity so it reads as a tint.
  gradient: {
    position: 'absolute',
    top: '6%',
    left: '6%',
    right: '6%',
    height: '42%',
    borderRadius: 36,
    opacity: 0.12,
  },
  circle: {
    position: 'absolute',
    borderRadius: 999,
  },
  circleTopRight: {
    top: '8%',
    right: '-12%',
    width: 200,
    height: 200,
    backgroundColor: Colors.primary,
    opacity: 0.08,
  },
  circleBottomLeft: {
    bottom: '14%',
    left: '-16%',
    width: 240,
    height: 240,
    backgroundColor: Colors.secondary,
    opacity: 0.07,
  },
  accent: {
    position: 'absolute',
    opacity: 0.15,
  },
});
