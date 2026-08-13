/**
 * /(setup)/payment — opens Stripe Checkout for the $1 trial.
 *
 * User is authenticated here (just came back from /(setup)/account via
 * signup-and-claim). The screen:
 *   1. Fetches the Monthly plan to learn its id.
 *   2. Calls createCheckout({ withTrialFee: true, trialDays: 7 }) which
 *      returns a Stripe Checkout URL with two line items ($1 one-time +
 *      $7.99 recurring with a 7-day trial).
 *   3. Opens the URL in the REAL external browser via Linking.openURL
 *      (Path A, Apple 3.1.1 link-out) or window.location.href (web).
 *   4. The return arrives via the hosted bounce page →
 *      househeld://payment-return deep link (app/payment-return.tsx polls
 *      entitlement and routes), with an AppState re-foreground fallback on
 *      this screen for abandonment / paid-but-bounce-failed.
 *   5. Lands on /(setup)/complete on success.
 *
 * Mirrors mobile/app/(admin)/subscription/subscribe.tsx structurally.
 * Phase 3 difference: passes withTrialFee=true so the backend bills
 * the customer $1 upfront alongside the recurring price.
 */

import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useLocalSearchParams, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { BirthYearGate, Button, ScreenFooter, Text } from '../../src/components/ui';
import { useSubscriptionStore, useExternalCheckoutStore } from '../../src/stores';
import { getMySubscription } from '../../src/services/subscriptions';
import { checkoutErrorMessage } from '../../src/utils/checkoutGuard';
import { goBackOrReplace } from '../../src/utils/backNav';
import {
  openExternalCheckout,
  buildBounceSuccessUrl,
  buildBounceCancelUrl,
} from '../../src/utils/externalCheckout';

// Path A (3.1.1 link-out): native checkout opens in the REAL browser and
// returns via the hosted bounce page → househeld://payment-return deep link
// (app/payment-return.tsx). The web platform keeps its same-window redirect.
function buildReturnUrls(): { successUrl: string; cancelUrl: string } {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return {
      successUrl: `${window.location.origin}/setup/complete`,
      cancelUrl: `${window.location.origin}/setup/payment`,
    };
  }
  return {
    successUrl: buildBounceSuccessUrl('setup'),
    cancelUrl: buildBounceCancelUrl('setup'),
  };
}

export default function SetupPayment() {
  const router = useRouter();
  const { externalReturn } = useLocalSearchParams<{ externalReturn?: string }>();
  const { plans, createCheckout, load } = useSubscriptionStore();
  const [step, setStep] = useState<'idle' | 'redirecting' | 'activating'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [returnNote, setReturnNote] = useState<string | null>(null);
  // FINAL_POLISH §5 #3: the store's load() swallows fetch errors (plans just
  // stay empty), so track settlement locally — settled + no plan = the fetch
  // failed and the CTA must offer a RETRY, never a permanently dead button
  // at the money step.
  const [plansSettled, setPlansSettled] = useState(false);
  const [plansAttempt, setPlansAttempt] = useState(0);
  // ★ Apple 1.3 GAP-4: the $1 CTA links out to Stripe Checkout and, until now,
  // had no gate of any kind in front of it. No master PIN exists this early in
  // signup, so this is the designated gate for this surface.
  const [gateVisible, setGateVisible] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPlansSettled(false);
    load().finally(() => {
      if (!cancelled) setPlansSettled(true);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plansAttempt]);

  // R2 resume self-correct: a user routed here by the login/index gate (0
  // profiles) who has ALREADY paid (entitled) shouldn't re-checkout — jump
  // straight to /(setup)/complete to commit the buffered draft. A fresh
  // signup-lite arrival is not entitled yet, so this is a no-op for them.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sub = await getMySubscription();
        if (!cancelled && sub?.isEntitled) {
          router.replace('/(setup)/complete' as Href);
        }
      } catch {
        // No subscription yet / transient — stay on the pay screen.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link cancel return (payment-return.tsx replaces here with the
  // param): fresh mount at idle — surface the no-charge note.
  useEffect(() => {
    if (externalReturn === 'cancel') {
      setStep('idle');
      setReturnNote('Checkout was cancelled — no charge was made. Try again when you’re ready.');
    }
  }, [externalReturn]);

  // Foreground fallback (recon §5): while we're waiting on the external
  // browser, a re-foreground with no deep link runs one entitlement check —
  // paid (even if the bounce failed) proceeds, abandoned recovers to idle.
  useEffect(() => {
    if (step !== 'redirecting') return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void useExternalCheckoutStore.getState().handleForegroundReturn();
      }
    });
    return () => sub.remove();
  }, [step]);

  // Consume FOREGROUND outcomes (deep-link outcomes arrive as navigation
  // params from payment-return.tsx instead — never both, so no double-route).
  const ecPhase = useExternalCheckoutStore(s => s.phase);
  const ecSource = useExternalCheckoutStore(s => s.source);
  const ecOutcome = useExternalCheckoutStore(s => s.outcome);
  const ecFlow = useExternalCheckoutStore(s => s.flow);
  useEffect(() => {
    if (ecPhase !== 'done' || ecSource !== 'foreground' || ecFlow !== 'setup') return;
    useExternalCheckoutStore.getState().reset();
    if (ecOutcome === 'success' || ecOutcome === 'success_pending') {
      router.replace('/(setup)/complete' as Href);
    } else {
      setStep('idle');
      setReturnNote(
        'It looks like the payment wasn’t finished. Complete it in your browser, or try again.'
      );
    }
  }, [ecPhase, ecSource, ecOutcome, ecFlow, router]);

  // Phase 3 trial uses the monthly plan as the underlying recurring price.
  // The $1 line item is a separate one-time price added server-side via
  // the with_trial_fee flag.
  // Backend currently exposes one active plan (Monthly $7.99); pick the
  // first with a non-zero monthlyPrice. If yearly plans land later,
  // explicit filtering will be needed here.
  const monthlyPlan = plans.find(p => p.monthlyPrice > 0);
  const plansFailed = plansSettled && !monthlyPlan;

  const handleGatePassed = () => {
    setGateVisible(false);
    void handleStart();
  };

  const handleStart = async () => {
    if (!monthlyPlan) return;
    setStep('redirecting');
    setError(null);
    setReturnNote(null);
    const { successUrl, cancelUrl } = buildReturnUrls();

    try {
      const { url } = await createCheckout(monthlyPlan.id, {
        successUrl,
        cancelUrl,
        trialDays: 7,
        withTrialFee: true,
      });

      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.location.href = url;
        return;
      }

      // Path A: real external browser — the app backgrounds here. There is
      // no promise to await; the return arrives via the payment-return deep
      // link or the AppState foreground fallback above.
      await openExternalCheckout(url, 'setup');
    } catch (err) {
      // 409 (already subscribed) gets human copy instead of the raw axios
      // message; other failures keep their own message.
      setError(checkoutErrorMessage(err));
      setStep('idle');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Step-chain back (FINAL_POLISH §3, supersedes hotfix 7 Item 5's
          unconditional replace, which wiped history and created the
          resume-path dead-cluster): real history pops — and that entry IS
          review, since account.tsx replaces itself away when continuing to
          payment, so the stale-form skip is preserved. No history (resume
          gate / Path A cancel return) replaces to review so the user can
          still edit upstream sections. */}
      <View style={styles.header}>
        <Pressable
          onPress={() => goBackOrReplace(router, '/(setup)/review' as Href)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
      </View>
      <View style={styles.content}>
        <View style={styles.hero}>
          <Text variant="h2">Start your trial</Text>
          <Text variant="body" color={Colors.textSecondary}>
            We charge a non-refundable $1 today to verify your card and confirm parental consent.
            Your subscription renews at $7.99/month after the 7-day trial — cancel anytime in
            Settings.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.lineItem}>
            <Text variant="body" weight="semiBold">
              Today
            </Text>
            <Text variant="body" weight="semiBold">
              $1.00
            </Text>
          </View>
          <Text variant="caption" color={Colors.textSecondary}>
            Non-refundable · first-week trial · cancel anytime in Settings → Subscription
          </Text>

          <View style={styles.divider} />

          <View style={styles.lineItem}>
            <Text variant="body">After day 7</Text>
            <Text variant="body">$7.99 / month</Text>
          </View>
          <Text variant="caption" color={Colors.textSecondary}>
            Auto-renews until cancelled.
          </Text>
        </View>

        {error ? (
          <Text variant="caption" color={Colors.error} style={styles.errorText}>
            {error}
          </Text>
        ) : null}

        {plansFailed ? (
          <Text variant="caption" color={Colors.error} style={styles.errorText}>
            We couldn&apos;t load your plan details. Check your connection and try again.
          </Text>
        ) : null}

        {returnNote ? (
          <Text variant="caption" color={Colors.textSecondary} style={styles.errorText}>
            {returnNote}
          </Text>
        ) : null}

        {step === 'activating' ? (
          <View style={styles.activating}>
            <ActivityIndicator color={Colors.primary} />
            <Text variant="body" color={Colors.textSecondary}>
              Activating your trial…
            </Text>
          </View>
        ) : null}
      </View>

      <ScreenFooter style={styles.cta}>
        {plansFailed ? (
          <Button
            title="Try Again"
            fullWidth
            onPress={() => setPlansAttempt(attempt => attempt + 1)}
          />
        ) : (
          <Button
            title={
              step === 'redirecting'
                ? 'Finish payment in your browser…'
                : step === 'activating'
                  ? 'Activating…'
                  : 'Pay $1 and start trial'
            }
            fullWidth
            disabled={!monthlyPlan || step !== 'idle'}
            onPress={() => setGateVisible(true)}
          />
        )}
      </ScreenFooter>

      {/* ★ Apple 1.3 GAP-4: designated parental gate immediately before the
          link-out to Stripe Checkout.

          ★ REVERT PATH: this was <ParentalGateChallenge ... /> — the math
          challenge that shipped in the 1.0.8 binary under review. If App Review
          objects to a birth-year gate, swap the component name back on the line
          below and nothing else moves; the props and the description are
          identical between the two. ParentalGateChallenge is retained and still
          exported for exactly this. */}
      <BirthYearGate
        visible={gateVisible}
        onSuccess={handleGatePassed}
        onCancel={() => setGateVisible(false)}
        description="This next step takes a payment. Answer this to confirm a grown-up is here."
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  header: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
  },
  content: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    gap: Spacing.md,
  },
  hero: {
    gap: Spacing.xs,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  lineItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: Spacing.xs,
  },
  errorText: {
    textAlign: 'center',
  },
  activating: {
    flexDirection: 'row',
    gap: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    // paddingBottom owned by ScreenFooter (keyboard-aware inset)
  },
});
