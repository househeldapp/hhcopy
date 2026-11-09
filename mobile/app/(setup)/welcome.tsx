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
import { Image, ScrollView, StyleSheet, View } from 'react-native';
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

import { Colors, Layout, Spacing } from '../../src/constants';
import { Button, Text } from '../../src/components/ui';
import { WelcomeHero } from '../../src/components/setup/WelcomeHero';
import { useCompactScale, useReducedMotion } from '../../src/hooks';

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
  // Short window (SE, Display Zoom) or large text → shrink the logo + hero so
  // the copy and CTAs stay on screen; the ScrollView covers whatever is left.
  const artScale = useCompactScale();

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
      {/* Only the logo / hero / copy scroll. The CTAs live in a pinned footer
          below, so "Get Started" and "Log in" are on screen at every window
          size and Text Size — they can never be pushed off the bottom edge. */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingTop: Spacing.xl * artScale }]}
        alwaysBounceVertical={false}
      >
        <View style={styles.hero}>
          <Image
            source={require('../../assets/images/househeld-logo-white.png')}
            style={[styles.logo, { width: LOGO_WIDTH * artScale, height: LOGO_HEIGHT * artScale }]}
            resizeMode="contain"
          />

          {/* Animated decorative centerpiece — house + floating badges + blobs. */}
          <WelcomeHero scale={artScale} />

          {/* TODO(bryson): proposed headline copy — pending approval. Swap to
              "Chores, made fun for the whole family." + subhead
              "Earn points, unlock rewards, build streaks." only on sign-off.
              Bryson UR #9 (Jun-26 QA batch) explicitly cut the 7-day-trial
              line from the subhead — it now ends at "…a few minutes". */}
          <Animated.View style={[styles.textBlock, headlineStyle]}>
            <Text
              variant="h1"
              style={styles.headline}
              maxFontSizeMultiplier={Layout.headlineMaxFontScale}
            >
              Welcome to HouseHeld
            </Text>
          </Animated.View>

          <Animated.View style={[styles.textBlock, subheadStyle]}>
            <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
              Set up chores, rewards, and allowance for your family in a few minutes.
            </Text>
          </Animated.View>
        </View>
      </ScrollView>

      <Animated.View style={[styles.cta, ctaStyle]}>
        <Animated.View style={pulseStyle}>
          <Button
            title="Get Started"
            fullWidth
            maxFontSizeMultiplier={Layout.pinnedFooterMaxFontScale}
            onPress={() => router.push('/(setup)/intro' as Href)}
          />
        </Animated.View>
        <View style={styles.loginRow}>
          <Text
            variant="body"
            color={Colors.textSecondary}
            maxFontSizeMultiplier={Layout.pinnedFooterMaxFontScale}
          >
            Already have an account?{' '}
          </Text>
          <Text
            variant="body"
            color={Colors.primary}
            weight="semiBold"
            maxFontSizeMultiplier={Layout.pinnedFooterMaxFontScale}
            onPress={() => router.push('/(auth)/login' as Href)}
          >
            Log in
          </Text>
        </View>
      </Animated.View>
    </SafeAreaView>
  );
}

// Full-size logo box; scaled with the hero on short windows.
const LOGO_WIDTH = 200;
const LOGO_HEIGHT = 80;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  hero: {
    alignItems: 'center',
    gap: Spacing.md,
  },
  logo: {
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
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  loginRow: {
    flexDirection: 'row',
    // Large text: "Log in" drops to its own line instead of running off-screen.
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: Spacing.xs,
  },
});
