/**
 * /(setup)/welcome — entry point for unauthenticated visitors.
 *
 * Two CTAs:
 *   - Get Started → /(setup)/intro (lazily mints an anonymous session
 *     via ensureSession() on the intro mount, not here — keeps the
 *     welcome screen idempotent for visitors who bounce away)
 *   - Log in → /(auth)/login (existing user path, unchanged)
 *
 * If the visitor already has a stored UUID (resumed setup), they're
 * still routed here on cold start — the welcome copy is friendly +
 * non-blocking, and "Get Started" just moves them forward without
 * creating a duplicate session.
 *
 * The animated <WelcomeHero/> is the decorative centerpiece (replaces the
 * retired emoji/gradient WelcomeDecor). Headline, subhead, and the CTA region
 * fade + slide up on entrance; all motion is OTA-safe Reanimated and falls
 * back to a static final state under "Reduce Motion".
 */

import { useEffect } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Href, useRouter } from 'expo-router';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Colors, Spacing } from '../../src/constants';
import { Button, Text } from '../../src/components/ui';
import { WelcomeHero } from '../../src/components/setup/WelcomeHero';
import { useReducedMotion } from '../../src/hooks';

// Small fade + slide-up entrance shared by the text blocks and the CTA region.
// Under reduced motion it snaps straight to the final resting state.
function useFadeSlideUp(delay: number, reduced: boolean, fromY: number) {
  const progress = useSharedValue(0);
  useEffect(() => {
    if (reduced) {
      progress.value = 1;
      return;
    }
    progress.value = withDelay(
      delay,
      withTiming(1, { duration: 460, easing: Easing.out(Easing.cubic) })
    );
  }, [reduced, delay, progress]);
  return useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * fromY }],
  }));
}

export default function SetupWelcome() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const headlineStyle = useFadeSlideUp(1000, reduced, 14);
  const subheadStyle = useFadeSlideUp(1150, reduced, 14);
  const ctaStyle = useFadeSlideUp(1200, reduced, 40);

  // Concept `pulse`: once everything has settled (~2.2s), the primary CTA
  // breathes gently (scale 1 -> 1.035) forever. Transform-only, so the
  // button stays fully tappable; suppressed entirely under reduced motion.
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (reduced) {
      cancelAnimation(pulse);
      pulse.value = 1;
      return;
    }
    pulse.value = withDelay(
      2200,
      withRepeat(withTiming(1.035, { duration: 1300, easing: Easing.inOut(Easing.sin) }), -1, true)
    );
    return () => cancelAnimation(pulse);
  }, [reduced, pulse]);
  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.content}>
        <View style={styles.hero}>
          <Image
            source={require('../../assets/images/househeld-logo-white.png')}
            style={styles.logo}
            resizeMode="contain"
          />

          {/* Animated decorative centerpiece — house + floating badges + blobs. */}
          <WelcomeHero />

          {/* TODO(bryson): proposed headline copy — pending approval. Swap to
              "Chores, made fun for the whole family." + subhead
              "Earn points, unlock rewards, build streaks." only on sign-off.
              The $1 / 7-day trial line below is conversion-critical client
              copy and must stay verbatim unless explicitly changed. */}
          <Animated.View style={[styles.textBlock, headlineStyle]}>
            <Text variant="h1" style={styles.headline}>
              Welcome to HouseHeld
            </Text>
          </Animated.View>

          <Animated.View style={[styles.textBlock, subheadStyle]}>
            <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
              Set up chores, rewards, and allowance for your family in a few minutes. Start your
              7-day trial for $1 — you can cancel anytime before it ends.
            </Text>
          </Animated.View>
        </View>

        <Animated.View style={[styles.cta, ctaStyle]}>
          <Animated.View style={pulseStyle}>
            <Button
              title="Get Started"
              fullWidth
              onPress={() => router.push('/(setup)/intro' as Href)}
            />
          </Animated.View>
          <View style={styles.loginRow}>
            <Text variant="body" color={Colors.textSecondary}>
              Already have an account?{' '}
            </Text>
            <Text
              variant="body"
              color={Colors.primary}
              weight="semiBold"
              onPress={() => router.push('/(auth)/login' as Href)}
            >
              Log in
            </Text>
          </View>
        </Animated.View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.md,
    justifyContent: 'space-between',
  },
  hero: {
    alignItems: 'center',
    gap: Spacing.md,
  },
  logo: {
    width: 200,
    height: 80,
    marginBottom: Spacing.sm,
    tintColor: Colors.textPrimary,
  },
  textBlock: {
    width: '100%',
  },
  headline: {
    textAlign: 'center',
  },
  subhead: {
    textAlign: 'center',
    paddingHorizontal: Spacing.sm,
  },
  cta: {
    gap: Spacing.md,
  },
  loginRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: Spacing.xs,
  },
});
