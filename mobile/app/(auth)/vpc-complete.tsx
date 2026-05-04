import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Colors, Spacing } from '../../src/constants';
import { Text } from '../../src/components/ui';
import { useProfileStore } from '../../src/stores';
import * as auth from '../../src/services/auth';
import { nextRouteAfterAuth } from '../../src/utils/onboardingGate';

// Stripe Checkout (web) success-redirect landing for the last child in the
// COPPA/VPC chain. Stripe redirects the BROWSER here after payment; the
// previous React component tree is gone, so the in-app handleContinue gate
// in vpc-verification doesn't run on web. This screen exists purely to
// re-hydrate the auth/profile stores and route through nextRouteAfterAuth
// the same way add-members.tsx, vpc-verification.tsx (native), and login.tsx
// do — so households with onboarding still pending land on the chore step
// instead of /profile-select.
export default function VPCCompleteScreen() {
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await auth.me();
        if (cancelled) return;
        useProfileStore.getState().loadFromApiUser(me);
        const { household, profiles } = useProfileStore.getState();
        const gate = nextRouteAfterAuth(household, profiles);
        if (gate.shouldStampCompletion) {
          await auth.completeOnboarding().catch(() => {
            // Best-effort — gate re-evaluates correctly on next entry.
          });
        }
        if (!cancelled) router.replace(gate.href);
      } catch {
        if (!cancelled) {
          // If we can't fetch /auth/me/ (token issue, network), fall back
          // to /profile-select. The user's payment already succeeded
          // server-side; we don't want to trap them on this page.
          setErrorMsg('Finalizing setup…');
          router.replace('/profile-select');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.content}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text variant="body" color={Colors.textSecondary} style={styles.label}>
          {errorMsg ?? 'Finalizing verification…'}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  label: { textAlign: 'center' },
});
