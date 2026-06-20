/**
 * /(setup)/complete — post-payment commit + success.
 *
 * R2: this is where the buffered setup is committed. Both platforms land here
 * after the $1 confirms (native: payment.tsx router.replace; web: Stripe
 * successUrl redirect), and the login resume branch routes here too
 * (entitled + 0 profiles). On mount it runs commit-setup with a consent-wait:
 *
 *   - committed / already_committed → wipe the local draft → celebrate → /(app)
 *   - consent_pending past the window → "still processing" (NOT an error);
 *     commit-setup is idempotent + consent-gated, so the user can retry here or
 *     close the app and the resume branch finishes it next launch.
 *   - no buffered draft (lost on reinstall, or nothing to do) → wipe → /(app);
 *     the household is entitled + consented but empty, and members are rebuilt
 *     in-app (accepted residual of client-side-only PII).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { Button, Text } from '../../src/components/ui';
import { useSetupStore } from '../../src/stores';

const AUTO_REDIRECT_MS = 1800;
const COMMIT_WAIT_MS = 30_000; // Q2: ~30s consent-confirm window
const COMMIT_POLL_MS = 1_500; // reuse pollUntilEntitled cadence

type Phase = 'working' | 'done' | 'pending';

export default function SetupComplete() {
  const router = useRouter();
  const commitSetup = useSetupStore(s => s.commitSetup);
  const clearLocal = useSetupStore(s => s.clearLocal);
  const hasDraft = useSetupStore(s => s.hasDraft);

  const [phase, setPhase] = useState<Phase>('working');
  const cancelledRef = useRef(false);

  // Poll commit-setup until it commits (or already-committed), swallowing
  // consent_pending and transient errors, up to the wait window.
  const commitWithConsentWait = useCallback(async (): Promise<boolean> => {
    const deadline = Date.now() + COMMIT_WAIT_MS;
    while (Date.now() < deadline && !cancelledRef.current) {
      try {
        const outcome = await commitSetup();
        if (outcome === 'committed' || outcome === 'already_committed') return true;
        // consent_pending → webhook hasn't stamped yet; wait + retry.
      } catch {
        // transient (network / 5xx) → retry on the next tick.
      }
      await new Promise(resolve => setTimeout(resolve, COMMIT_POLL_MS));
    }
    return false;
  }, [commitSetup]);

  const finishToApp = useCallback(async () => {
    await clearLocal();
    if (cancelledRef.current) return;
    setPhase('done');
  }, [clearLocal]);

  const runCommit = useCallback(async () => {
    setPhase('working');
    // No buffered members (reinstall lost the draft, or it's already done) →
    // nothing to commit; just clean up and proceed.
    if (!hasDraft()) {
      await finishToApp();
      return;
    }
    const ok = await commitWithConsentWait();
    if (cancelledRef.current) return;
    if (ok) {
      await finishToApp();
    } else {
      setPhase('pending');
    }
  }, [hasDraft, commitWithConsentWait, finishToApp]);

  useEffect(() => {
    cancelledRef.current = false;
    void runCommit();
    return () => {
      cancelledRef.current = true;
    };
  }, [runCommit]);

  // Celebrate + auto-redirect once committed.
  useEffect(() => {
    if (phase !== 'done') return;
    const timer = setTimeout(() => router.replace('/(app)' as Href), AUTO_REDIRECT_MS);
    return () => clearTimeout(timer);
  }, [phase, router]);

  if (phase === 'working') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.content}>
          <ActivityIndicator color={Colors.primary} size="large" />
          <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
            Finishing setup…
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'pending') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.content}>
          <Ionicons name="time-outline" size={56} color={Colors.textSecondary} />
          <Text variant="h2" style={styles.headline}>
            Still processing
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
            We&apos;ll finish setting up your household as soon as your payment confirms. You can
            close the app and come back — nothing is lost.
          </Text>
        </View>
        <View style={styles.cta}>
          <Button title="Try again" fullWidth onPress={() => void runCommit()} />
          <View style={styles.ctaGap} />
          <Button
            title="Go to app"
            variant="secondary"
            fullWidth
            onPress={() => router.replace('/(app)' as Href)}
          />
        </View>
      </SafeAreaView>
    );
  }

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
  ctaGap: {
    height: Spacing.sm,
  },
});
