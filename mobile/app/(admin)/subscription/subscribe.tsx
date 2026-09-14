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
import { useSubscriptionStore, useExternalCheckoutStore } from '../../../src/stores';
import {
  checkoutErrorMessage,
  checkoutErrorStatus,
  isAlreadySubscribed,
} from '../../../src/utils/checkoutGuard';
import {
  openExternalCheckout,
  buildBounceSuccessUrl,
  buildBounceCancelUrl,
} from '../../../src/utils/externalCheckout';
import { Button, ScreenHero, Text } from '../../../src/components/ui';
import { isIapSupported, purchase as purchaseWithApple } from '../../../src/services/iap';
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

  const selectedPlan = plans.find(p => p.id === selectedPlanId);

  // Guard every route into this screen (Change Plan row, lapsed banner,
  // deep links): a trialing/active/past_due household would only hit the
  // backend's 409 in checkout, so show a nothing-to-do state instead of
  // the plan picker.
  const alreadySubscribed = isAlreadySubscribed(subscription?.status);

  const selectedBillingCycle: BillingCycle =
    selectedPlan && selectedPlan.yearlyPrice > 0 && selectedPlan.monthlyPrice === 0
      ? 'yearly'
      : 'monthly';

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

  const handleContinue = async () => {
    if (!selectedPlan) return;
    setStep('redirecting');
    setError(null);
    setReturnNote(null);

    const { successUrl, cancelUrl } = buildReturnUrls();

    try {
      // No trialDays here: trial policy is server-owned (R1) — the backend
      // decides $1 + 7-day trial vs none from the household's history.
      const { url } = await createCheckout(selectedPlan.id, {
        successUrl,
        cancelUrl,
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
      await openExternalCheckout(url, 'resubscribe');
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
            isSelected={selectedPlanId === plan.id}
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
        {isIapSupported() && selectedPlan ? (
          <>
            {/* Apple's required disclosure, on the screen that sells it. */}
            <SubscriptionLegalDisclosure interval={selectedBillingCycle} />
            <Button
              title={iapBusy ? 'Opening the App Store…' : 'Subscribe with Apple'}
              onPress={() => void handleApplePurchase()}
              fullWidth
              disabled={!selectedPlanId || iapBusy}
            />
          </>
        ) : null}

        {/* ★ 3.1.1 pre-tap disclosure — same component, same string as
            (setup)/payment.tsx. This CTA is the app's other link-out to Stripe
            Checkout (the lapsed/re-subscribe path) and had no disclosure
            either. Shown only when there is a plan to pay for: with plans
            empty the button is a disabled placeholder beside a spinner. */}
        {plans.length > 0 ? <ExternalCheckoutNotice /> : null}
        <Button
          title={isIapSupported() ? 'Subscribe on the web' : 'Continue'}
          onPress={() => setInterstitialVisible(true)}
          fullWidth
          variant={isIapSupported() ? 'secondary' : undefined}
          disabled={!selectedPlanId}
          accessibilityHint={plans.length > 0 ? EXTERNAL_CHECKOUT_HINT : undefined}
        />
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
