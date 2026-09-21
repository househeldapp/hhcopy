import React, { useState, useEffect } from 'react';
import {
  View,
  Pressable,
  ScrollView,
  ActivityIndicator,
  AppState,
  Platform,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing } from '../../../src/constants';
import { useSubscriptionStore, useExternalCheckoutStore, useToastStore } from '../../../src/stores';
import {
  checkoutErrorMessage,
  checkoutErrorStatus,
  isAlreadySubscribed,
} from '../../../src/utils/checkoutGuard';
import {
  openExternalCheckout,
  shouldRequestCheckoutHandoff,
  buildBounceSuccessUrl,
  buildBounceCancelUrl,
} from '../../../src/utils/externalCheckout';
import { PLAY_LINK_OUT_FALLBACK_BODY } from '../../../src/constants/playLinkOutCopy';
import { Button, ScreenHero, Text } from '../../../src/components/ui';
import {
  isIapSupported,
  purchase as purchaseWithApple,
  restore as restoreApplePurchases,
} from '../../../src/services/iap';
import { SubscriptionLegalDisclosure } from '../../../src/components/subscription/SubscriptionLegalDisclosure';
import { PlanCard } from '../../../src/components/subscription/PlanCard';
import {
  ExternalCheckoutNotice,
  EXTERNAL_CHECKOUT_HINT,
} from '../../../src/components/subscription/ExternalCheckoutNotice';
import { ExternalCheckoutInterstitial } from '../../../src/components/subscription/ExternalCheckoutInterstitial';
import { CheckmarkAnimation } from '../../../src/components/subscription/CheckmarkAnimation';
import { FailureAnimation } from '../../../src/components/subscription/FailureAnimation';
import type { BillingCycle } from '../../../src/types';

type Step = 'select' | 'redirecting' | 'activating' | 'result';
type ResultType = 'success' | 'failure';

// Path A (3.1.1 link-out): native returns via the bounce page →
// househeld://payment-return (app/payment-return.tsx). This also retires the
// old https://househeld.app successUrl, which the in-app sheet could never
// intercept (no associatedDomains) — a successful resubscribe used to render
// the FAILURE screen (recon §1's pre-existing defect).
function buildReturnUrls(): { successUrl: string; cancelUrl: string } {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return {
      successUrl: `${window.location.origin}/(admin)/subscription?status=success`,
      cancelUrl: `${window.location.origin}/(admin)/subscription?status=cancel`,
    };
  }
  return {
    successUrl: buildBounceSuccessUrl('resubscribe'),
    cancelUrl: buildBounceCancelUrl('resubscribe'),
  };
}

export default function SubscribeScreen() {
  const router = useRouter();
  const { externalReturn } = useLocalSearchParams<{ externalReturn?: string }>();
  const { plans, subscription, createCheckout, load, pollUntilEntitled } = useSubscriptionStore();

  const [step, setStep] = useState<Step>('select');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [iapBusy, setIapBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [resultType, setResultType] = useState<ResultType>('success');
  // True once pollUntilEntitled times out without seeing is_entitled flip.
  // The webhook is still in flight at Stripe's end; user can manually
  // refresh or come back later.
  const [activationTimedOut, setActivationTimedOut] = useState(false);
  const [returnNote, setReturnNote] = useState<string | null>(null);
  // ★ Pre-tap hand-off screen (the other link-out site). No parental gate
  // here: this screen is behind the admin/master-PIN wall already, unlike
  // (setup)/payment which runs before any PIN exists.
  const [interstitialVisible, setInterstitialVisible] = useState(false);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link return (payment-return.tsx replaces here with the outcome as a
  // param — fresh mount, cold-start safe). The entitlement poll already ran
  // in the coordinator, so no re-poll here.
  useEffect(() => {
    if (externalReturn === 'success' || externalReturn === 'pending') {
      setResultType('success');
      setActivationTimedOut(externalReturn === 'pending');
      setStep('result');
    } else if (externalReturn === 'cancel') {
      setStep('select');
      setReturnNote('Checkout was cancelled — no charge was made.');
    }
  }, [externalReturn]);

  // Foreground fallback (recon §5): one entitlement check on re-foreground
  // while awaiting the external browser — paid proceeds (even if the bounce
  // failed), abandoned recovers to the plan picker.
  useEffect(() => {
    if (step !== 'redirecting') return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void useExternalCheckoutStore.getState().handleForegroundReturn();
      }
    });
    return () => sub.remove();
  }, [step]);

  // Consume FOREGROUND outcomes (deep-link outcomes arrive as the
  // externalReturn param instead — never both, so no double-handling).
  const ecPhase = useExternalCheckoutStore(s => s.phase);
  const ecSource = useExternalCheckoutStore(s => s.source);
  const ecOutcome = useExternalCheckoutStore(s => s.outcome);
  const ecFlow = useExternalCheckoutStore(s => s.flow);
  useEffect(() => {
    if (ecPhase !== 'done' || ecSource !== 'foreground' || ecFlow !== 'resubscribe') return;
    useExternalCheckoutStore.getState().reset();
    if (ecOutcome === 'success' || ecOutcome === 'success_pending') {
      setResultType('success');
      setActivationTimedOut(ecOutcome === 'success_pending');
      setStep('result');
    } else {
      setStep('select');
      setReturnNote(
        'It looks like the payment wasn’t finished. Complete it in your browser, or try again.'
      );
    }
  }, [ecPhase, ecSource, ecOutcome, ecFlow]);

  // Default to monthly, mirroring (setup)/payment.tsx exactly. Derived rather
  // than seeded by an effect so there is no first render with nothing selected.
  // ★ Before this, a parent landed on the money screen with two cards, a
  // browser caption and a greyed-out CTA — and no price disclosure or Apple
  // option at all, because both hang off `selectedPlan`. Nothing told them a
  // card had to be tapped first.
  const selectedPlan = plans.find(p => p.id === selectedPlanId) ?? plans[0] ?? null;

  // Guard every route into this screen (Change Plan row, lapsed banner,
  // deep links): a trialing/active/past_due household would only hit the
  // backend's 409 in checkout, so show a nothing-to-do state instead of
  // the plan picker.
  const alreadySubscribed = isAlreadySubscribed(subscription?.status);

  const selectedBillingCycle: BillingCycle =
    selectedPlan && selectedPlan.yearlyPrice > 0 && selectedPlan.monthlyPrice === 0
      ? 'yearly'
      : 'monthly';

  // Both the Apple CTA and its legal disclosure hang off this, and the web
  // group's divider keys off it too — one name so the three cannot drift.
  const applePathShown = isIapSupported() && Boolean(selectedPlan);

  // ★ Step-two equivalent for the re-subscribe path. Same discipline as
  // (setup)/payment.tsx: open Apple's sheet, then let the SERVER decide
  // entitlement via the transaction listener. A dismissed sheet is not an
  // error — it just leaves the screen as it was.
  const handleApplePurchase = async () => {
    if (!selectedPlan) return;
    setIapBusy(true);
    setError(null);
    try {
      await purchaseWithApple(selectedBillingCycle === 'yearly' ? 'annual' : 'monthly');
      setStep('activating');
      await pollUntilEntitled();
      setStep('result');
    } catch (err) {
      const message = String((err as Error)?.message ?? err);
      if (!/cancel/i.test(message)) {
        setError('We couldn’t reach the App Store. Please try again.');
      }
    } finally {
      setIapBusy(false);
    }
  };

  // ★ Restore lives on the PAYWALL, not the admin subscription screen, and that
  // is a correctness constraint rather than a layout preference: the customer
  // who needs it has reinstalled, is lapsed, and is locked out — the admin
  // screen is unreachable to them. Apple also requires a restore path for
  // auto-renewable subscriptions, and this app had none; `restore()` existed
  // with zero callers.
  const handleRestore = async () => {
    setRestoring(true);
    setError(null);
    try {
      const outcome = await restoreApplePurchases();
      if (outcome.status === 'restored') {
        useToastStore.getState().show('Subscription restored.', 'success');
        setStep('activating');
        await pollUntilEntitled();
        setStep('result');
        return;
      }
      if (outcome.status === 'nothing-to-restore') {
        useToastStore.getState().show('No previous purchases found.', 'info');
        return;
      }
      // ★ A rejection must NEVER render as "No previous purchases found". That
      // conflation is what made the sandbox-environment bug invisible from the
      // device: the server was refusing a valid purchase and the only message
      // available said everything was normal.
      //
      // ★ A toast, NOT `setError`. `error` is only rendered inside the 'result'
      // step's full-screen failure state, so setting it while the customer is
      // still on the plan picker displays nothing whatsoever — silent failure,
      // which is the very thing this branch exists to prevent. Caught by
      // SubscriptionRestoreControl.test.tsx rather than by reading the code.
      useToastStore
        .getState()
        .show('We couldn’t restore your purchase. Please try again.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleContinue = async () => {
    if (!selectedPlan) return;
    setStep('redirecting');
    setError(null);
    setReturnNote(null);

    const { successUrl, cancelUrl } = buildReturnUrls();

    try {
      // No trialDays here: trial policy is server-owned (R1) — the backend
      // decides $1 + 7-day trial vs none from the household's history.
      const { url, handoffCode } = await createCheckout(selectedPlan.id, {
        successUrl,
        cancelUrl,
        withHandoff: shouldRequestCheckoutHandoff(),
      });

      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') {
          window.location.href = url;
        }
        return;
      }

      // Path A: real external browser — the app backgrounds here. There is
      // no promise to await; the return arrives via the payment-return deep
      // link or the AppState foreground fallback above.
      //
      // ★ Android can refuse — see the same branch in (setup)/payment.tsx. A
      // fail-closed link-out is a checkout failure and reuses this screen's
      // persistent inline error, sharing one copy constant so the two surfaces
      // cannot drift.
      const outcome = await openExternalCheckout(url, 'resubscribe', handoffCode);
      if (!outcome.opened) {
        setError(PLAY_LINK_OUT_FALLBACK_BODY);
        return;
      }
    } catch (e: unknown) {
      if (checkoutErrorStatus(e) === 409) {
        // The local mirror was stale — refresh it so the select-step
        // already-subscribed guard engages on "Try Again".
        await load();
      }
      setError(checkoutErrorMessage(e));
      setResultType('failure');
      setStep('result');
    }
  };

  const renderAlreadySubscribed = () => (
    <View style={styles.confirmation}>
      <Ionicons name="checkmark-circle" size={40} color={Colors.success} />
      <Text variant="h2" style={styles.confirmTitleSpacing}>
        You&apos;re Already Subscribed
      </Text>
      <Text variant="body" color={Colors.textSecondary} style={styles.confirmSubtitleSpacing}>
        Your household already has an active subscription, so there&apos;s nothing to pay for here.
        You can manage it from the Subscription screen.
      </Text>
      <View style={styles.continueWrapper}>
        <Button
          title="Back to Subscription"
          onPress={() => router.replace('/(admin)/subscription' as Href)}
          fullWidth
        />
      </View>
    </View>
  );

  const renderSelect = () => (
    <>
      {returnNote ? (
        <Text variant="caption" color={Colors.textSecondary} style={styles.returnNote}>
          {returnNote}
        </Text>
      ) : null}
      {plans.length === 0 ? (
        <View style={styles.emptyState}>
          <ActivityIndicator color={Colors.primary} />
          <Text variant="body" color={Colors.textSecondary}>
            Loading plans…
          </Text>
        </View>
      ) : (
        plans.map(plan => (
          <PlanCard
            key={plan.id}
            plan={plan}
            billingCycle={selectedBillingCycle}
            isSelected={selectedPlan?.id === plan.id}
            onSelect={() => setSelectedPlanId(plan.id)}
          />
        ))
      )}
      <View style={styles.continueWrapper}>
        {/* ★ TWO ways to buy, and BOTH stay. Apple's own wording on the fourth
            rejection was "In-App Purchase implemented AS WELL AS having a
            purchase mechanism on your end" — and 3.1.1(a) permits the link-out
            on the US storefront. Removing the web path would also break the
            Expo web build and Android outright: neither has StoreKit.

            ★ No consent step here, unlike (setup)/payment.tsx. Any household
            reaching this screen already completed the $1 — it is the
            re-subscribe / lapsed path, not signup. */}
        {applePathShown ? (
          /* ★ Disclosure and button are ONE group, for the same reason the web
             pair below is. Apple requires this disclosure on the screen that
             sells the subscription, and it describes what THIS button buys —
             but appended after the plan cards it floated against whichever card
             happened to render last. Cards are in sort order (Monthly, Annual)
             and the disclosure follows all of them, so with Monthly selected a
             reviewer read "$39.99/yr · SAVE 58% vs monthly" immediately above
             "HouseHeld Family — Monthly · then $7.99 per month". Two prices,
             adjacent, nothing binding the caption to what it describes. Annual
             only looked right by accident — it is both selected and last.
             ★ Monthly is now the default, so the mis-bound case was the one
             every parent would have seen first. */
          <View style={styles.applePathGroup}>
            <SubscriptionLegalDisclosure interval={selectedBillingCycle} />
            <Button
              title={iapBusy ? 'Opening the App Store…' : 'Subscribe with Apple'}
              onPress={() => void handleApplePurchase()}
              fullWidth
              disabled={!selectedPlan || iapBusy}
            />
          </View>
        ) : null}

        {/* ★ The notice and the web CTA are ONE group, deliberately.
            ExternalCheckoutNotice is a 3.1.1 PRE-TAP disclosure about the
            link-out, so it must stay above the button it describes. In
            (setup)/payment.tsx that is unambiguous — the notice renders only at
            step 'idle' and the Apple CTA only at 'consented', so they are never
            on screen together. Here BOTH CTAs are shown at once by design, and
            the same "above the button" placement put the notice directly
            beneath "Subscribe with Apple", where proximity read it as that
            button's caption: "this is not an App Store purchase. Apple doesn't
            process it." On the review screenshot for the IAP product, on an app
            rejected four times under 3.1.1, that is the worst possible reading.
            Found by looking at the rendered image, not the source. The divider
            is applied ONLY when the Apple path is above it — with no second CTA
            (Android, Expo web) a rule floating above the only button is noise. */}
        <View style={[styles.webPathGroup, applePathShown && styles.webPathGroupDivided]}>
          {plans.length > 0 ? <ExternalCheckoutNotice /> : null}
          <Button
            title={isIapSupported() ? 'Subscribe on the web' : 'Continue'}
            onPress={() => setInterstitialVisible(true)}
            fullWidth
            variant={isIapSupported() ? 'secondary' : undefined}
            disabled={!selectedPlan}
            accessibilityHint={plans.length > 0 ? EXTERNAL_CHECKOUT_HINT : undefined}
          />
        </View>

        {/* ★ iOS only. Android buys through the web path, where there is no
            StoreKit queue to restore from — `restore()` no-ops there, so a
            button would be a control that cannot do anything. Same
            `isIapSupported()` gate the Apple CTA uses. */}
        {isIapSupported() ? (
          <View style={styles.restoreAction}>
            <Button
              title={restoring ? 'Restoring…' : 'Restore Purchases'}
              onPress={handleRestore}
              fullWidth
              variant="ghost"
              disabled={restoring || iapBusy}
              accessibilityHint="Recovers a subscription already purchased with this Apple ID"
            />
          </View>
        ) : null}
      </View>
    </>
  );

  const renderRedirecting = () => (
    <View style={styles.centered}>
      <ActivityIndicator size="large" color={Colors.primary} />
      <Text variant="h3" style={styles.centeredText}>
        Opening secure checkout…
      </Text>
      <Text variant="body" color={Colors.textSecondary} style={styles.centeredText}>
        Finish your payment in the browser — we&apos;ll pick up when you return.
      </Text>
    </View>
  );

  const renderActivating = () => (
    <View style={styles.centered}>
      <ActivityIndicator size="large" color={Colors.primary} />
      <Text variant="h3" style={styles.centeredText}>
        Activating your subscription…
      </Text>
      <Text variant="body" color={Colors.textSecondary} style={styles.centeredText}>
        Stripe is confirming the payment. This usually takes a few seconds.
      </Text>
    </View>
  );

  const renderResult = () => {
    if (resultType === 'success') {
      // Webhook lag fell through the 15s poll window. Local mirror still
      // shows the pre-checkout state. Manual refresh attempt button +
      // a softer copy so the user knows payment went through but
      // activation is still in progress server-side.
      if (activationTimedOut) {
        return (
          <View style={styles.confirmation}>
            <CheckmarkAnimation />
            <Text variant="h2" style={styles.confirmTitleSpacing}>
              Payment Received
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.confirmSubtitleSpacing}>
              Your payment went through but we&apos;re still waiting on Stripe to confirm
              activation. Tap refresh in a moment, or come back later — your subscription will be
              active soon.
            </Text>
            <View style={styles.continueWrapper}>
              <Button
                title="Refresh"
                onPress={async () => {
                  setStep('activating');
                  const ok = await pollUntilEntitled();
                  setActivationTimedOut(!ok);
                  setStep('result');
                }}
                fullWidth
              />
            </View>
            <Pressable
              onPress={() => router.replace('/(admin)/subscription' as Href)}
              style={styles.returnLink}
              accessibilityRole="button"
            >
              <Text variant="body" color={Colors.textTertiary}>
                Return to App
              </Text>
            </Pressable>
          </View>
        );
      }
      return (
        <View style={styles.confirmation}>
          <CheckmarkAnimation />
          <Text variant="h2" style={styles.confirmTitleSpacing}>
            Payment Confirmed!
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.confirmSubtitleSpacing}>
            Welcome to {selectedPlan?.name ?? 'HouseHeld'}! Your subscription is active.
          </Text>
          <View style={styles.continueWrapper}>
            <Button
              title="Return to App"
              onPress={() => router.replace('/(admin)/subscription' as Href)}
              fullWidth
            />
          </View>
        </View>
      );
    }
    return (
      <View style={styles.confirmation}>
        <FailureAnimation />
        <Text variant="h2" color={Colors.error} style={styles.confirmTitleSpacing}>
          Checkout Not Completed
        </Text>
        <Text variant="body" color={Colors.textSecondary} style={styles.confirmSubtitleSpacing}>
          {error ?? "Your subscription wasn't started. You can try again anytime."}
        </Text>
        <View style={styles.continueWrapper}>
          <Button title="Try Again" onPress={() => setStep('select')} fullWidth />
        </View>
        <Pressable
          onPress={() => router.replace('/(admin)/subscription' as Href)}
          style={styles.returnLink}
          accessibilityRole="button"
        >
          <Text variant="body" color={Colors.textTertiary}>
            Return to App
          </Text>
        </Pressable>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {step === 'select' && (
        <>
          <ScreenHero title="Choose a Plan" onBack={() => router.back()} />
          <ScrollView contentContainerStyle={styles.scrollContent}>
            {alreadySubscribed ? renderAlreadySubscribed() : renderSelect()}
          </ScrollView>
        </>
      )}
      {step === 'redirecting' && renderRedirecting()}
      {step === 'activating' && renderActivating()}
      {step === 'result' && (
        <ScrollView contentContainerStyle={styles.scrollContent}>{renderResult()}</ScrollView>
      )}

      {/* ★ Same hand-off screen as (setup)/payment.tsx, same imported copy. */}
      <ExternalCheckoutInterstitial
        visible={interstitialVisible}
        onContinue={() => {
          setInterstitialVisible(false);
          void handleContinue();
        }}
        onCancel={() => setInterstitialVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  returnNote: {
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  continueWrapper: {
    marginTop: Spacing.lg,
    alignSelf: 'stretch',
  },
  // Two delimited purchase blocks: [cards] ─── [disclosure + Apple] ───
  // [notice + web]. Each caption sits inside the block it describes.
  applePathGroup: {
    alignSelf: 'stretch',
    paddingTop: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  webPathGroup: {
    alignSelf: 'stretch',
  },
  // ★ Restore is a DIFFERENT action from the two purchase CTAs above it —
  // recovering something already bought, not buying. With no gap the three read
  // as one block and Restore looks like a third way to pay, which is the last
  // thing this screen should suggest to a 3.1.1 reviewer.
  restoreAction: {
    alignSelf: 'stretch',
    marginTop: Spacing.md,
  },
  // The visual break that stops ExternalCheckoutNotice reading as a caption on
  // the Apple button above it. Applied only when that button is actually there.
  webPathGroupDivided: {
    marginTop: Spacing.lg,
    paddingTop: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  emptyState: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  centeredText: {
    textAlign: 'center',
  },
  confirmation: {
    alignItems: 'center',
    paddingTop: Spacing.xl,
  },
  confirmTitleSpacing: {
    marginTop: Spacing.md,
  },
  confirmSubtitleSpacing: {
    marginTop: Spacing.xs,
    textAlign: 'center',
    paddingHorizontal: Spacing.md,
  },
  returnLink: {
    marginTop: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 44,
    justifyContent: 'center',
  },
});
