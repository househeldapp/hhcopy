/**
 * Level-up celebration.
 *
 * ★ NO NATIVE DEPENDENCY. Built entirely from Reanimated + RN primitives.
 *
 * `lottie-react-native` and `react-native-svg` are absent from the compiled
 * binary AND absent from package.json — adding either is a native module, so
 * it cannot ship over-the-air and would block this behind a binary cut. What
 * IS in the binary (verified in ios/Podfile.lock): RNReanimated,
 * RNWorklets, RNGestureHandler, ExpoLinearGradient. The burst below is plain
 * <View> squares on transforms; the ring is a bordered View. No vector assets.
 *
 * Animation precedent copied from `components/setup/WelcomeHero.tsx` — same
 * Reanimated 4 API surface, same `useReducedMotion` opt-out.
 *
 * ★ Copy deliberately does NOT mention a coupon or token unlock. No coupon or
 * battle-pass concept exists anywhere in the app yet, so announcing an unlock
 * the app cannot grant would be worse than a plain celebration. The token line
 * is deferred until a redemption surface exists — see
 * docs/sweeps/XP_ENGINE_PHASE_A.md §7.
 */
import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { BorderRadius, Colors, Spacing } from '../../constants';
import { Button, Text } from '../ui';
import { useReducedMotion } from '../../hooks';

interface Props {
  visible: boolean;
  level: number;
  onDismiss: () => void;
}

/** Fixed offsets so the burst is deterministic (and snapshot-stable). */
const SPARKS = [
  { x: -68, y: -46, delay: 0 },
  { x: 64, y: -54, delay: 40 },
  { x: -80, y: 28, delay: 80 },
  { x: 76, y: 34, delay: 120 },
  { x: -18, y: -78, delay: 60 },
  { x: 24, y: 72, delay: 100 },
];

function Spark({
  x,
  y,
  delay,
  reduced,
}: {
  x: number;
  y: number;
  delay: number;
  reduced: boolean;
}) {
  const t = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    t.value = withDelay(delay, withTiming(1, { duration: 620, easing: Easing.out(Easing.quad) }));
  }, [t, delay, reduced]);

  const style = useAnimatedStyle(() => ({
    opacity: 1 - t.value,
    transform: [
      { translateX: x * t.value },
      { translateY: y * t.value },
      { scale: 0.4 + 0.6 * (1 - t.value) },
    ],
  }));

  // Reduced motion: no travelling particles at all.
  if (reduced) return null;
  return <Animated.View style={[styles.spark, style]} />;
}

export function LevelUpCelebration({ visible, level, onDismiss }: Props) {
  const reduced = useReducedMotion();
  const pop = useSharedValue(0);

  useEffect(() => {
    if (!visible) {
      pop.value = 0;
      return;
    }
    if (reduced) {
      pop.value = 1;
      return;
    }
    pop.value = withSequence(
      withSpring(1.06, { damping: 9, stiffness: 170 }),
      withSpring(1, { damping: 14, stiffness: 200 })
    );
  }, [visible, reduced, pop]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: pop.value === 0 ? 0 : 1,
    transform: [{ scale: pop.value === 0 ? 0.9 : pop.value }],
  }));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <Pressable style={styles.backdrop} onPress={onDismiss} accessibilityRole="button">
        {/* Inner Pressable swallows taps so a press on the card doesn't dismiss. */}
        <Pressable onPress={() => {}} accessible={false}>
          <Animated.View style={[styles.card, cardStyle]}>
            <View style={styles.burstArea}>
              {SPARKS.map(s => (
                <Spark key={`${s.x}:${s.y}`} {...s} reduced={reduced} />
              ))}
              <View style={styles.ring}>
                <Ionicons name="star" size={38} color={Colors.secondary} />
              </View>
            </View>

            <Text variant="h2" color={Colors.textPrimary} style={styles.centered}>
              Level {level}
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.centered}>
              You levelled up for last week&apos;s chores. Nice work!
            </Text>

            {/* Button takes neither accessibilityLabel nor style — its
                `title` is already the accessible name. Spacing is applied by
                a wrapper so the shared Button stays untouched. */}
            <View style={styles.cta}>
              <Button title="Nice!" onPress={onDismiss} />
            </View>
          </Animated.View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
  },
  burstArea: {
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  ring: {
    width: 84,
    height: 84,
    borderRadius: BorderRadius.full,
    borderWidth: 3,
    borderColor: Colors.secondary,
    backgroundColor: Colors.primaryTint10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spark: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 2,
    backgroundColor: Colors.secondary,
  },
  centered: {
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  cta: {
    marginTop: Spacing.md,
    alignSelf: 'stretch',
  },
});
