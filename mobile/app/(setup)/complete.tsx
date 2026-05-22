/**
 * /(setup)/complete — success state after the Stripe webhook flips
 * the subscription to TRIALING and pollUntilEntitled() picks that up
 * on /(setup)/payment.
 *
 * Auto-routes to /(app)/index after a brief celebration so the user
 * lands on the home tab with their fresh trial. A manual "Go to app"
 * button is available immediately for users who want to skip the
 * delay.
 */

import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { Button, Text } from '../../src/components/ui';
import { useSetupStore } from '../../src/stores';

const AUTO_REDIRECT_MS = 1800;

export default function SetupComplete() {
  const router = useRouter();
  const resetSetup = useSetupStore(s => s.reset);

  useEffect(() => {
    // Phase 3 hotfix 9 Item 1: deferred setupStore wipe lives here now
    // instead of inside claim(). By the time the user reaches this
    // screen, the Stripe webhook has flipped the subscription to
    // TRIALING and the household is real — the local setup cache is
    // safe to drop. Running on mount (no dep on router) so a
    // back-button retreat from this screen still doesn't restore data.
    resetSetup();
    const timer = setTimeout(() => {
      router.replace('/(app)' as Href);
    }, AUTO_REDIRECT_MS);
    return () => clearTimeout(timer);
  }, [router, resetSetup]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.content}>
        <View style={styles.circle}>
          <Ionicons name="checkmark" size={56} color={Colors.white} />
        </View>
        <Text variant="h2" style={styles.headline}>
          You&apos;re all set!
        </Text>
        <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
          Welcome to HouseHeld. Your trial is active and your household is ready to go.
        </Text>
      </View>

      <View style={styles.cta}>
        <Button title="Go to app" fullWidth onPress={() => router.replace('/(app)' as Href)} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  circle: {
    width: 96,
    height: 96,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  headline: {
    textAlign: 'center',
  },
  subhead: {
    textAlign: 'center',
    paddingHorizontal: Spacing.md,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
});
