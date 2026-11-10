/**
 * /(setup)/complete — post-payment commit + success.
 *
 * R2: this is where the buffered setup is committed. Both platforms land here
 * after the $1 confirms (native: payment.tsx router.replace; web: Stripe
 * successUrl redirect), and the login resume branch routes here too
 * (entitled + 0 profiles). On mount it runs commit-setup with a consent-wait:
 *
 *   - committed / already_committed → wipe the local draft → the SERVER
 *     confirms entitlement (else → 'pending', never a celebration) → celebrate →
 *     nextRouteAfterAuth (Bryson #3: the SAME gate login uses — lands on
 *     /profile-select so activeProfile gets set and the #7 personal-PIN
 *     gate fires; also stamps onboarding_completed_at via the gate's
 *     shouldStampCompletion, which CommitSetupView never does).
 *   - consent_pending past the window → "still processing" (NOT an error);
 *     commit-setup is idempotent + consent-gated, so the user can retry here or
 *     close the app and the resume branch finishes it next launch.
 *   - no buffered draft (lost on reinstall, or nothing to do) → wipe → the
 *     same entitlement check → the gate; with zero profiles it self-corrects
 *     to /(setup)/payment rather
 *     than a broken empty profile-select.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { Colors, Spacing } from '../../src/constants';
import { CelebrationHero } from '../../src/components/setup/CelebrationHero';
import { Button, Text } from '../../src/components/ui';
import { useProfileStore, useSetupStore } from '../../src/stores';
import * as auth from '../../src/services/auth';
import { getMySubscription } from '../../src/services/subscriptions';
import { nextRouteAfterAuth } from '../../src/utils/onboardingGate';

const AUTO_REDIRECT_MS = 1800;
const COMMIT_WAIT_MS = 30_000; // Q2: ~30s consent-confirm window
const COMMIT_POLL_MS = 1_500; // reuse pollUntilEntitled cadence
// ★ How long to wait for the SERVER to confirm entitlement before celebrating.
// Same budget as subscribe.tsx's activation poll: long enough to ride out
// normal webhook lag, short enough that a real failure isn't hidden for long.
const ENTITLEMENT_WAIT_MS = 15_000;

type Phase = 'working' | 'done' | 'pending';

export default function SetupComplete() {
  const router = useRouter();
  const commitSetup = useSetupStore(s => s.commitSetup);
  const clearLocal = useSetupStore(s => s.clearLocal);
  const hasDraft = useSetupStore(s => s.hasDraft);

  const [phase, setPhase] = useState<Phase>('working');
  const cancelledRef = useRef(false);

  // Bryson #3: route through the SAME gate login uses (mirrors
  // login.tsx). commitSetup already re-hydrated profileStore from /auth/me/,
  // so the gate sees the committed profiles: committed household → the gate
  // returns /profile-select (activeProfile gets set there; the pinless new
  // parent hits the #7 forced personal-PIN creation) and, since
  // CommitSetupView never stamps onboarding_completed_at, the gate's
  // shouldStampCompletion path stamps it now instead of on next login.
  // Zero-profile edge (draft lost / commit pending) → /(setup)/payment,
  // which self-corrects — never a broken empty profile-select.
  //
  // ★ Two changes here, and they are ONE fix — do not land the second without
  // the first. See __tests__/screens/SetupRedirectRing.test.tsx.
  //
  //   (1) The gate is told whether the household has paid. A zero-profile
  //       household that HAS paid cannot be resumed through payment: payment
  //       bounces entitled households back here, this screen finds no draft and
  //       re-consults the gate, and the two cycled every ~2.2s forever with no
  //       exit — not even "Go to app", which calls this same function.
  //
  //   (2) `profiles` is re-read from /auth/me/ instead of trusted from the
  //       store, because a commit-setup that succeeded while its re-hydration
  //       failed leaves `profiles` empty with the draft already wiped.
  //
  // ★ (2) alone would be strictly WORSE than shipping nothing: it removes the
  // common cause of an empty `profiles` while leaving the genuine
  // zero-profile-after-reinstall case intact, converting a reliable loop into
  // an intermittent one. It is necessary and not sufficient. Ship it with (1).
  const navigateNext = useCallback(async () => {
    try {
      const user = await auth.me();
      useProfileStore.getState().loadFromApiUser(user);
    } catch {
      // Best-effort: fall through to whatever the store already holds rather
      // than blocking navigation on a network blip.
    }
    const { household, profiles } = useProfileStore.getState();
    // ★ SERVER state, never the store — the same rule payment.tsx follows for
    // the same flag. This boolean is what breaks the redirect ring, so reading
    // it from a store that may be stale or never populated would rebuild the
    // ring out of a different stale input.
    const isEntitled = await getMySubscription()
      .then(sub => sub?.isEntitled === true)
      .catch(() => false);
    const gate = nextRouteAfterAuth(household, profiles, { isEntitled });
    if (gate.shouldStampCompletion) {
      await auth.completeOnboarding().catch(() => {
        // Best-effort — gate re-evaluates correctly on next login if this
        // failed. Do not block navigation.
      });
    }
    router.replace(gate.href);
  }, [router]);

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

  // ★ The #770 shape on the setup path (found by the sweep session). "You're
  // all set! … Your subscription is active" used to render on ANY arrival with
  // no draft — and payment-return.tsx sends every `flow=setup` success return
  // here, including `success_pending` (the server said NO) and a hand-forged
  // `househeld://payment-return?flow=setup&status=success`. Committing the
  // household proves consent, not a subscription. So the celebration is now
  // earned the same way subscribe.tsx earns "Payment Confirmed!": the server
  // says entitled. Otherwise this lands on the honest 'pending' state, whose
  // Try again re-asks and whose Go to app exits through the gate.
  const confirmEntitled = useCallback(async (): Promise<boolean> => {
    const deadline = Date.now() + ENTITLEMENT_WAIT_MS;
    while (!cancelledRef.current) {
      const entitled = await getMySubscription()
        .then(sub => sub?.isEntitled === true)
        .catch(() => false);
      if (entitled) return true;
      if (Date.now() + COMMIT_POLL_MS >= deadline) return false;
      await new Promise(resolve => setTimeout(resolve, COMMIT_POLL_MS));
    }
    return false;
  }, []);

  const finishToApp = useCallback(async () => {
    await clearLocal();
    if (cancelledRef.current) return;
    const entitled = await confirmEntitled();
    if (cancelledRef.current) return;
    setPhase(entitled ? 'done' : 'pending');
  }, [clearLocal, confirmEntitled]);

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
    const timer = setTimeout(() => void navigateNext(), AUTO_REDIRECT_MS);
    return () => clearTimeout(timer);
  }, [phase, navigateNext]);

  if (phase === 'working') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          alwaysBounceVertical={false}
        >
          <ActivityIndicator color={Colors.primary} size="large" />
          <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
            Finishing setup…
          </Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (phase === 'pending') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          alwaysBounceVertical={false}
        >
          <Ionicons name="time-outline" size={56} color={Colors.textSecondary} />
          <Text variant="h2" style={styles.headline}>
            Still processing
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
            We&apos;ll finish setting up your household as soon as your payment confirms. You can
            close the app and come back — nothing is lost.
          </Text>
        </ScrollView>
        <View style={styles.cta}>
          <Button title="Try again" fullWidth onPress={() => void runCommit()} />
          <View style={styles.ctaGap} />
          <Button
            title="Go to app"
            variant="secondary"
            fullWidth
            onPress={() => void navigateNext()}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {/* Scrolls at large Text Sizes / short windows; the CTA below stays pinned. */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        alwaysBounceVertical={false}
      >
        {/* Timed to land inside AUTO_REDIRECT_MS — see CelebrationHero. */}
        <CelebrationHero testID="complete-hero" />
        <Text variant="h1" style={styles.headline} accessibilityRole="header">
          You&apos;re all set!
        </Text>
        {/* ★ Not "your trial is active": this screen is shared by BOTH purchase
            paths and only ONE of them has a trial. The Stripe $1 flow opens a
            7-day trial; an Apple IAP has none — Run A landed here with
            `trial_ends_at: null` and the copy claimed a trial that did not
            exist. "Subscription is active" is true on both paths, since a
            trialing subscription is an active one. */}
        <Text variant="bodyLarge" color={Colors.textSecondary} style={styles.subhead}>
          Welcome to HouseHeld. Your subscription is active and your household is ready to go.
        </Text>
      </ScrollView>

      <View style={styles.cta}>
        <Button title="Go to app" fullWidth onPress={() => void navigateNext()} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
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
