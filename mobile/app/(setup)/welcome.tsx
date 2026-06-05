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
 */

import { Image, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Href, useRouter } from 'expo-router';

import { Colors, Spacing } from '../../src/constants';
import { Button, Text } from '../../src/components/ui';
import { WelcomeDecor } from '../../src/components/setup/WelcomeDecor';

export default function SetupWelcome() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {/* QA-10 #1: decorative background (behind content, non-interactive). */}
      <WelcomeDecor />
      <View style={styles.content}>
        <View style={styles.hero}>
          <Image
            source={require('../../assets/images/househeld-logo-white.png')}
            style={styles.logo}
            resizeMode="contain"
          />
          <Text variant="h1" style={styles.headline}>
            Welcome to HouseHeld
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
            Set up chores, rewards, and allowance for your family in a few minutes. Start your 7-day
            trial for $1 — you can cancel anytime before it ends.
          </Text>
        </View>

        <View style={styles.cta}>
          <Button
            title="Get Started"
            fullWidth
            onPress={() => router.push('/(setup)/intro' as Href)}
          />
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
        </View>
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
