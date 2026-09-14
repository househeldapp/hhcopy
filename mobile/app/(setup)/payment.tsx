/**
 * /(setup)/payment — opens Stripe Checkout for the $1 trial.
 *
 * User is authenticated here (just came back from /(setup)/account via
 * signup-and-claim). The screen:
 *   1. Fetches the plans and lets the parent pick monthly or annual
 *      (default monthly). Only ONE card renders when the backend exposes a
 *      single interval, so a monthly-only backend looks exactly as before.
 *   2. Calls createCheckout({ withTrialFee: true, trialDays: 7 }) which
 *      returns a Stripe Checkout URL with two line items ($1 one-time +
 *      the selected recurring price with a 7-day trial).
 *   3. Opens the URL in the REAL external browser via Linking.openURL
 *      (Path A, Apple 3.1.1 link-out) or window.location.href (web).
 *   4. The return arrives via the hosted bounce page →
 *      househeld://payment-return deep link (app/payment-return.tsx polls
 *      entitlement and routes), with an AppState re-foreground fallback on
 *      this screen for abandonment / paid-but-bounce-failed.
 *   5. Lands on /(setup)/complete on success.
 *
 * Mirrors mobile/app/(admin)/subscription/subscribe.tsx structurally — its
 * plan picker is the pattern this screen follows. What is deliberately NOT
 * copied from it: its `https` successUrl (the known Path A defect); the
 * bounce-page URLs below stay.
 * Phase 3 difference: passes withTrialFee=true so the backend bills
 * the customer $1 upfront alongside the recurring price.
 *
 * ★ The trial policy is SERVER-owned (R1, subscriptions/views.py:135-159):
 * trialDays / withTrialFee sent from here are ignored, and the never-subscribed
 * test is household-scoped and never reads plan.interval. Annual therefore gets
 * the identical $1 + 7-day COPPA-consent treatment as monthly with no server
 * change — asserted end-to-end in
 * backend/apps/subscriptions/tests/test_r1_consent_and_trial.py.
 */

import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useLocalSearchParams, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { BirthYearGate, Button, ScreenFooter, ScrollFadeEdge, Text } from '../../src/components/ui';
import { PlanCard } from '../../src/components/subscription/PlanCard';
import {
  ExternalCheckoutNotice,
  EXTERNAL_CHECKOUT_HINT,
} from '../../src/components/subscription/ExternalCheckoutNotice';
import { ExternalCheckoutInterstitial } from '../../src/components/subscription/ExternalCheckoutInterstitial';
import { useScrollEndFade } from '../../src/hooks/useScrollEndFade';
import { useSubscriptionStore, useExternalCheckoutStore } from '../../src/stores';
import { getMySubscription } from '../../src/services/subscriptions';
import { checkoutErrorMessage } from '../../src/utils/checkoutGuard';
import { goBackOrReplace } from '../../src/utils/backNav';
import {
  openExternalCheckout,
  buildBounceSuccessUrl,
  buildBounceCancelUrl,
} from '../../src/utils/externalCheckout';
import type { SubscriptionPlan } from '../../src/types';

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

// The established annual predicate (app/(admin)/subscription/index.tsx:58-59,
// subscribe.tsx:131): subscriptionStore.mapPlanToUi puts the backend's single
// interval on one field and zeroes the other, so annual is yearly-only.
function isAnnualPlan(plan: SubscriptionPlan): boolean {
  return plan.yearlyPrice > 0 && plan.monthlyPrice === 0;
}

/**
 * ★ Disclosure copy. `SetupFunnelChargeDisclosure.test.tsx` pins these against
 * two legal invariants: the $1 is disclosed as NON-REFUNDABLE, and the paid
 * first week is never called "free". The per-plan delta is ONLY the recurring
 * price + its interval — every other word is byte-identical to the monthly copy
 * that has been through review. The price is read off the selected plan rather
 * than re-hardcoded so this text can never disagree with the plan card above it.
 */
function renewalLabel(plan: SubscriptionPlan): string {
  return isAnnualPlan(plan)
    ? `$${plan.yearlyPrice.toFixed(2)}/year`
    : `$${plan.monthlyPrice.toFixed(2)}/month`;
}

/** Same number, the line-item's spaced format ("$7.99 / month"). */
function afterTrialLabel(plan: SubscriptionPlan): string {
  return isAnnualPlan(plan)
    ? `$${plan.yearlyPrice.toFixed(2)} / year`
    : `$${plan.monthlyPrice.toFixed(2)} / month`;
}

// Not exported: expo-router treats a route module's named exports as router
// config, so the disclosure tests assert the literal strings instead (which is
// what a legal-copy pin should do anyway).
function heroDisclosure(plan: SubscriptionPlan): string {
  return `We charge a non-refundable $1 today to verify your card and confirm parental consent. It does not pay for your subscription. Your 7-day trial costs nothing more, then the App Store charges ${renewalLabel(plan)} — manage your subscription in Settings.`;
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
  // ★ Hand-off step between the parental gate and the browser. Order is
  // deliberate: gate FIRST (a grown-up must be present before we disclose or
  // leave), interstitial SECOND (the leaving-the-app acknowledgement).
  const [interstitialVisible, setInterstitialVisible] = useState(false);
  // null = "no explicit choice yet" → resolves to monthly below. Kept as an id
  // rather than an interval so a plans reload (Retry) can't leave a selection
  // pointing at a row that no longer exists.
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  // "More below" cue. The content is taller than the viewport on every device
  // (worst on iPad in iPhone compatibility mode), and iOS's scroll indicator is
  // invisible until touch — so without this the clipped Annual card reads as
  // cut off behind the CTA rather than scrollable.
  const scrollFade = useScrollEndFade();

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

  // The selected plan supplies the underlying recurring price. The $1 line item
  // is a separate one-time price the server appends to whichever recurring
  // price it is handed, so this selection cannot affect the consent charge.
  const monthlyPlan = plans.find(p => p.monthlyPrice > 0);
  const annualPlan = plans.find(isAnnualPlan);
  // Monthly first — it is the default, and it matches the backend's sort_order.
  const selectablePlans = [monthlyPlan, annualPlan].filter(
    (p): p is SubscriptionPlan => p !== undefined
  );
  // Default to monthly. Derived rather than seeded by an effect so there is no
  // first render with nothing selected (which would flash a disabled CTA).
  const selectedPlan =
    selectablePlans.find(p => p.id === selectedPlanId) ?? selectablePlans[0] ?? null;
  const plansFailed = plansSettled && !selectedPlan;

  const handleGatePassed = () => {
    setGateVisible(false);
    setInterstitialVisible(true);
  };

  const handleInterstitialContinue = () => {
    setInterstitialVisible(false);
    void handleStart();
  };

  const handleStart = async () => {
    if (!selectedPlan) return;
    setStep('redirecting');
    setError(null);
    setReturnNote(null);
    const { successUrl, cancelUrl } = buildReturnUrls();

    try {
      const { url } = await createCheckout(selectedPlan.id, {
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
      {/* The ScrollView and its fade share a flex:1 wrapper so the fade
          positions against the SCROLL REGION, never over the footer. */}
      <View style={styles.scrollArea}>
        <ScrollView
          style={styles.content}
          contentContainerStyle={styles.contentInner}
          {...scrollFade.scrollProps}
        >
          <View style={styles.hero}>
            <Text variant="h2">Start your trial</Text>
            {/* ★ Legal disclosure — per-plan price, everything else fixed. Hidden
                only when no plan resolved at all (the plansFailed state below):
                never disclose a renewal price we failed to load. */}
            {selectedPlan ? (
              <Text variant="body" color={Colors.textSecondary}>
                {heroDisclosure(selectedPlan)}
              </Text>
            ) : null}
          </View>

          {/* Picker only when the backend actually exposes both intervals — a
              single-option picker is noise, and it keeps a monthly-only backend
              rendering exactly as it did before. */}
          {selectablePlans.length > 1 ? (
            <View style={styles.picker}>
              <Text variant="body" weight="semiBold">
                Choose your plan
              </Text>
              {selectablePlans.map(plan => (
                <PlanCard
                  key={plan.id}
                  plan={plan}
                  billingCycle={isAnnualPlan(plan) ? 'yearly' : 'monthly'}
                  isSelected={selectedPlan?.id === plan.id}
                  onSelect={() => setSelectedPlanId(plan.id)}
                  // ★ Height trim so BOTH cards clear the fold — the feature
                  // bullets are identical across the two plans here and are
                  // already sold on /(setup)/intro. Picker context only; the
                  // manage/re-subscribe screens keep the full card.
                  compact
                />
              ))}
            </View>
          ) : null}

          {selectedPlan ? (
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
                Non-refundable · parental consent only · not a subscription payment
              </Text>

              <View style={styles.divider} />

              <View style={styles.lineItem}>
                <Text variant="body">After day 7</Text>
                <Text variant="body">{afterTrialLabel(selectedPlan)}</Text>
              </View>
              <Text variant="caption" color={Colors.textSecondary}>
                Auto-renews until cancelled.
              </Text>
            </View>
          ) : null}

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
        </ScrollView>
        <ScrollFadeEdge visible={scrollFade.visible} />
      </View>

      <ScreenFooter style={styles.cta}>
        {plansFailed ? (
          <Button
            title="Try Again"
            fullWidth
            onPress={() => setPlansAttempt(attempt => attempt + 1)}
          />
        ) : (
          <>
            {/* ★ 3.1.1 pre-tap disclosure. Inside the footer, ABOVE the button:
                the one position on this screen that cannot be scrolled out of
                view — which is precisely how the reviewer missed everything
                below the fold. Suppressed in the plansFailed branch above (a
                Retry button links out to nothing) and once the link-out has
                already happened. */}
            {step === 'idle' ? <ExternalCheckoutNotice /> : null}
            <Button
              title={
                step === 'redirecting'
                  ? 'Finish payment in your browser…'
                  : step === 'activating'
                    ? 'Activating…'
                    : 'Pay $1 and start trial'
              }
              fullWidth
              disabled={!selectedPlan || step !== 'idle'}
              onPress={() => setGateVisible(true)}
              accessibilityHint={step === 'idle' ? EXTERNAL_CHECKOUT_HINT : undefined}
            />
          </>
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

      {/* ★ Pre-tap hand-off. The price stays on the CTA and in the pinned
          disclosure above it — this screen deliberately restates neither.
          continueLabel names the browser rather than the amount so the
          tappable element itself carries the hand-off. */}
      <ExternalCheckoutInterstitial
        visible={interstitialVisible}
        onContinue={handleInterstitialContinue}
        onCancel={() => setInterstitialVisible(false)}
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
  // Positioning context for ScrollFadeEdge — the fade must clip to the scroll
  // region, not to the screen.
  scrollArea: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  // Scrollable now that the plan picker can add two cards to this screen.
  contentInner: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    // Spacing.lg, matching all six sibling (setup) screens — this screen was
    // the lone Spacing.md outlier, so its last element terminated flush at the
    // clip edge and read as cut off rather than scrollable.
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  hero: {
    gap: Spacing.xs,
  },
  picker: {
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
