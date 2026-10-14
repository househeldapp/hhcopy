import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { useFocusEffect, useRouter, useLocalSearchParams, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { BorderRadius, Colors, Spacing } from '../../../src/constants';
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
import { Button, ScreenHero, ScrollFadeEdge, Text } from '../../../src/components/ui';
import { useScrollEndFade } from '../../../src/hooks/useScrollEndFade';
import {
  classifyPurchaseError,
  isIapSupported,
  purchase as purchaseWithApple,
  restore as restoreApplePurchases,
  syncPendingPurchases,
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
import { PendingConfirmationHero } from '../../../src/components/subscription/PendingConfirmationHero';
import type { BillingCycle } from '../../../src/types';

type Step = 'select' | 'redirecting' | 'activating' | 'result';
/**
 * ★ RULE 2: "nothing happened" is a first-class outcome with its own home.
 *
 * It had none, so it leaked into whichever adjacent state looked closest —
 * which is exactly how a refused StoreKit alert ended up rendering
 * "Activating… Stripe is confirming the payment" followed by "Payment
 * Received". Neither was true; both were simply the nearest state that existed.
 */
type ResultType = 'success' | 'failure' | 'nothing' | 'unconfirmed';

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
  // ★ D8. Ask-to-Buy is neither a failure nor a success, so it gets neither
  // terminal screen — it is a note on the picker the customer is already on.
  const [deferredNote, setDeferredNote] = useState<string | null>(null);
  // ★ Pre-tap hand-off screen (the other link-out site). No parental gate
  // here: this screen is behind the admin/master-PIN wall already, unlike
  // (setup)/payment which runs before any PIN exists.
  const [interstitialVisible, setInterstitialVisible] = useState(false);
  // "More below" cue for the clipped-content case D5 addresses.
  const scrollFade = useScrollEndFade();

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep-link return (payment-return.tsx replaces here with the outcome as a
  // param — fresh mount, cold-start safe). The entitlement poll already ran
  // in the coordinator, so no re-poll here.
  useEffect(() => {
    if (externalReturn === 'success') {
      // ★ Server-verified. `externalReturn=success` is only ever produced by
      // payment-return.tsx after the coordinator's `pollUntilEntitled()`
      // returned TRUE, so this claims a payment the SERVER confirmed.
      setResultType('success');
      setActivationTimedOut(false);
      setStep('result');
    } else if (externalReturn === 'pending') {
      // ★ #770. NOT server-verified, and this is the one that was lying.
      //
      // `pending` means the coordinator asked and the server said NO — the
      // poll timed out without entitlement. The only thing asserting a payment
      // happened is `status=success` in the bounce URL, which is CLIENT-built
      // (`buildBounceSuccessUrl`) and therefore forgeable: a hand-made
      // `househeld://payment-return?status=success` produced the same screen.
      //
      // It rendered "Payment Received — your payment went through". We were
      // telling someone their money had moved on the strength of a string we
      // wrote ourselves, at the exact moment the server declined to agree.
      //
      // Webhook lag is real and this is usually a customer who DID pay, so the
      // state stays — it just stops asserting the part we cannot know. Same
      // shape as the 'nothing' state PR3 added: give the outcome its own home
      // instead of leaking it into the nearest one that already existed.
      setResultType('unconfirmed');
      setActivationTimedOut(false);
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

  // ★ S-28 (app sweep, 2026-10-13): the dead end after a successful web
  // resubscribe. A deep-link return doesn't come back to THIS instance: the
  // payment-return route pushes a NEW subscribe screen (with `externalReturn`)
  // on top of it. This one was left on 'redirecting', "Opening secure
  // checkout…", which has no back affordance and only listens for FOREGROUND
  // outcomes. Back from the new instance (Android hardware back, or the old
  // Return to App → ‹ Back) landed here, frozen until the app was killed.
  //
  // On FOCUS (never on a step change: that runs during the checkout's own
  // network call, before the store is 'awaiting', and would cancel a live
  // checkout), a 'redirecting' screen with no checkout in flight has nothing
  // left to wait for, so it goes back to the plan picker.
  const stepRef = useRef(step);
  stepRef.current = step;
  useFocusEffect(
    useCallback(() => {
      if (stepRef.current !== 'redirecting') return;
      if (useExternalCheckoutStore.getState().phase !== 'idle') return;
      setStep('select');
    }, [])
  );

  // ★ S-28, the other half: every result state's "Return to App" POPS back to
  // the existing subscription screen instead of replacing just this one, so the
  // stale instance underneath goes with it. `dismissTo` falls back to a replace
  // when the subscription screen isn't in the stack (a cold-start deep link).
  const exitToSubscription = () => router.dismissTo('/(admin)/subscription' as Href);

  // Consume FOREGROUND outcomes (deep-link outcomes arrive as the
  // externalReturn param instead — never both, so no double-handling).
  const ecPhase = useExternalCheckoutStore(s => s.phase);
  const ecSource = useExternalCheckoutStore(s => s.source);
  const ecOutcome = useExternalCheckoutStore(s => s.outcome);
  const ecFlow = useExternalCheckoutStore(s => s.flow);
  useEffect(() => {
    if (ecPhase !== 'done' || ecSource !== 'foreground' || ecFlow !== 'resubscribe') return;
    useExternalCheckoutStore.getState().reset();
    if (ecOutcome === 'success') {
      // ★ Server-verified: `handleForegroundReturn` sets 'success' only when
      // `pollUntilEntitled()` returned true.
      setResultType('success');
      setActivationTimedOut(false);
      setStep('result');
    } else if (ecOutcome === 'success_pending') {
      // ★ #770. Unreachable on this branch today — the effect above requires
      // `ecSource === 'foreground'`, and `handleForegroundReturn` only ever
      // settles 'success' or 'abandoned'; 'success_pending' comes exclusively
      // from the DEEP-LINK path, which routes through the `externalReturn`
      // param instead. Handled anyway, and handled the same way, so the two
      // entry points cannot drift into disagreeing about what an unconfirmed
      // return means — which is how the Apple and web paths ended up with
      // opposite answers to that question in the first place.
      setResultType('unconfirmed');
      setActivationTimedOut(false);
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

  /**
   * ★ D2, in one place. The single legal way for this screen to report an Apple
   * failure. `setError` alone is NOT a surface: `error` is read only inside
   * `renderResult()`'s failure branch, so setting it while the customer is on
   * the plan picker displays nothing whatsoever — which is exactly the bug that
   * made six review rounds unreadable. Routing through here means a message can
   * never again be written to a screen that will not show it.
   */
  const failWith = (message: string) => {
    setError(message);
    setResultType('failure');
    setActivationTimedOut(false);
    setStep('result');
  };

  /**
   * ★ Step-two equivalent for the re-subscribe path. Same discipline as
   * (setup)/payment.tsx: open Apple's sheet, then let the SERVER decide
   * entitlement via the transaction listener.
   *
   * ★ This handler is the one App Review used (rejection 7, 2.1(b)) and it had
   * two critical defects, both now closed here:
   *
   *   D1 — `pollUntilEntitled()`'s boolean was discarded and `resultType` kept
   *        its 'success' default, so a purchase that never entitled rendered
   *        "Payment Confirmed! … Your subscription is active." The customer was
   *        told they had a subscription they did not have.
   *   D2 — the only failure surface was `setError`, and `error` is not read on
   *        the select step (`renderSelect`). Every failure was SILENT. That is
   *        why the review logs show two taps 55 seconds apart: the reviewer got
   *        no response at all and simply tried again.
   *
   * ★ The naive fix for D1 is worse than the bug: failing on `!entitled` would
   * strand a customer whose purchase merely lagged the 15s poll. So we drain
   * explicitly — the poll is passive, and something must PUSH the transaction
   * to the server. Draining both rescues the slow case and, by its return
   * value, tells the two apart. Ported from `(setup)/payment.tsx:326-376`.
   */
  const handleApplePurchase = async () => {
    if (!selectedPlan) return;
    setIapBusy(true);
    setError(null);
    setDeferredNote(null);
    try {
      const attempt = await purchaseWithApple(
        selectedBillingCycle === 'yearly' ? 'annual' : 'monthly'
      );

      // ★ RULE 2, and the fix for D19. StoreKit resolved without creating a
      // transaction — the already-subscribed alert, an ineligible offer, a
      // system-level dismissal. Nothing happened, so this terminates HERE, in a
      // state that says so. It must never reach `activating`: that step is
      // shared with Stripe and its copy says "Stripe is confirming the
      // payment", which is how a refused Apple alert came to render Stripe
      // copy on a flow where no payment existed.
      if (!attempt.transactionCreated) {
        setResultType('nothing');
        setActivationTimedOut(false);
        setStep('result');
        return;
      }

      setStep('activating');

      // ★ RULE 1. A transaction exists, but only the SERVER says whether this
      // household is entitled by it. Every branch below asks, and none infers.
      if (await pollUntilEntitled()) {
        setResultType('success');
        setActivationTimedOut(false);
        setStep('result');
        return;
      }

      const { lastError } = await syncPendingPurchases();
      if (await pollUntilEntitled({ timeoutMs: 5_000 })) {
        setResultType('success');
        setActivationTimedOut(false);
        setStep('result');
        return;
      }

      // ★ The server refused. Its copy is the only text that tells this
      // customer what to actually DO, so it wins over our generic line.
      if (lastError?.message) {
        failWith(lastError.message);
        return;
      }

      // ★ D20. This used to read `delivered > 0 || failed > 0 → success`, and
      // the premise was false: the drain reads the APPLE ACCOUNT's queue, so a
      // subscription bought months ago on another household delivers fine and
      // counts here. That is how "Payment Received — your payment went
      // through" rendered on a flow where no payment occurred.
      //
      // The count is gone as evidence. What licenses this branch instead is
      // `attempt.transactionCreated` — a transaction made by THIS attempt,
      // checked above — so "still confirming" is a true statement about a real
      // transaction, not an inference from someone else's.
      setResultType('success');
      setActivationTimedOut(true);
      setStep('result');
    } catch (err) {
      switch (classifyPurchaseError(err)) {
        case 'cancelled':
          // Not an error. Leave the customer exactly where they were.
          break;
        case 'deferred':
          // ★ D8. Ask-to-Buy: neither failure nor success. The purchase is
          // real and pending someone else's approval, and it will activate on
          // its own — so stay on the picker and say so.
          setDeferredNote(
            'Your purchase is waiting for approval from the account holder. It will activate automatically once approved.'
          );
          break;
        case 'unavailable':
          // ★ D16. StoreKit has no products for our SKUs.
          failWith(
            'We couldn’t load subscriptions from the App Store. Please try again, or subscribe on the web.'
          );
          break;
        default:
          failWith('We couldn’t reach the App Store. Please try again.');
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
        setStep('activating');
        // ★ RULE 1, and a defect PR1 left behind: this discarded
        // `pollUntilEntitled()`'s answer and fell into `result` with
        // `resultType` still on its 'success' default — so a restore that
        // delivered a transaction belonging to ANOTHER household rendered
        // "Payment Confirmed! Your subscription is active." That is D1
        // exactly, on the restore path, and PR1 fixed only the purchase path
        // beside it. The toast moved below the check for the same reason:
        // "Subscription restored." was being said before anyone had asked the
        // server whether it had been.
        if (await pollUntilEntitled()) {
          useToastStore.getState().show('Subscription restored.', 'success');
          setResultType('success');
          setActivationTimedOut(false);
          setStep('result');
          return;
        }
        // ★ Delivered AND accepted by the server, yet this household is still
        // not entitled — so the subscription exists but is expired, revoked, or
        // bound elsewhere. (A server REFUSAL cannot reach here: that arrives as
        // `failed` with the server's own copy, handled below.) Saying
        // "restored" would be the restore-path version of D1, so say what is
        // actually true instead.
        failWith(
          'We found a previous purchase, but it isn’t active on this account. It may have expired, or belong to a different HouseHeld account.'
        );
        return;
      }
      if (outcome.status === 'nothing-to-restore') {
        useToastStore.getState().show('No previous purchases found.', 'info');
        return;
      }
      // ★ D3. When the server said WHY, say what it said. "Please try again" is
      // advice that cannot work for a subscription bound to another account —
      // the server's copy is the only text that tells them the actual remedy.
      if (outcome.message) {
        useToastStore.getState().show(outcome.message, 'error');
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
      // failure state, sharing one copy constant so the two surfaces cannot
      // drift.
      //
      // ★ S-40: it must LEAVE 'redirecting'. `error` renders only in the
      // 'result' step, so setting it alone kept "Opening secure checkout…" up
      // for good, even on an instant refusal.
      const outcome = await openExternalCheckout(url, 'resubscribe', handoffCode);
      if (!outcome.opened) {
        setError(PLAY_LINK_OUT_FALLBACK_BODY);
        setResultType('failure');
        setStep('result');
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
      {/* ★ D8. On the picker, not a terminal screen — the purchase is pending
          approval, so there is nothing to conclude and nothing to retry. */}
      {deferredNote ? (
        <Text variant="caption" color={Colors.textSecondary} style={styles.returnNote}>
          {deferredNote}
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
            {/* ★ D4. "Opening the App Store…" on a StoreKit button was both
                false — the sheet is in-app — and, on an app rejected four times
                under 3.1.1, the single worst thing an in-app purchase control
                could claim to be doing. */}
            <Button
              title={iapBusy ? 'Confirming with Apple…' : 'Subscribe with Apple'}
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
      {/* ★ D19b. This said "Stripe is confirming the payment." The step is
          SHARED with the Apple path, so a StoreKit purchase — and, before the
          D19 fix, a StoreKit REFUSAL — rendered Stripe's name on a flow Stripe
          was never part of. Provider-agnostic, so it cannot be wrong on either
          path rather than being right on one. */}
      <Text variant="body" color={Colors.textSecondary} style={styles.centeredText}>
        Confirming your payment. This usually takes a few seconds.
      </Text>
    </View>
  );

  const renderResult = () => {
    /**
     * ★ RULE 2's terminal state. Neither success nor failure, because neither
     * is true: StoreKit declined to create a transaction and has already told
     * the customer why in its own alert.
     *
     * ★ Restore is offered alongside Try Again deliberately. The commonest
     * cause by far is "you already own this" — for that customer, retrying the
     * purchase can only reproduce the same alert, and Restore is the action
     * that actually resolves it. Offering only Try Again would be a loop with
     * no exit, which is the D21 complaint one screen over.
     */
    if (resultType === 'nothing') {
      return (
        <View style={styles.confirmation}>
          <Ionicons name="information-circle" size={40} color={Colors.textSecondary} />
          <Text variant="h2" style={styles.confirmTitleSpacing}>
            No Purchase Was Made
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.confirmSubtitleSpacing}>
            The App Store didn&apos;t complete a purchase, so you haven&apos;t been charged. If you
            already subscribed with this Apple ID, use Restore Purchases below.
          </Text>
          <View style={styles.continueWrapper}>
            <Button title="Restore Purchases" onPress={handleRestore} fullWidth />
          </View>
          <View style={styles.restoreAction}>
            <Button
              title="Try Again"
              onPress={() => setStep('select')}
              variant="secondary"
              fullWidth
            />
          </View>
          <Pressable
            onPress={exitToSubscription}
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
    /**
     * ★ #770's terminal state. We came back from checkout and the server has
     * NOT confirmed entitlement — so this says exactly that, and no more.
     *
     * The copy is the whole point. It must not assert that a payment happened
     * (we do not know) and must not assert that one did not (it usually did —
     * webhook lag is the common cause). Every sentence here is something we
     * can actually stand behind, and the reassurance comes from "you have not
     * been charged twice" and a working Refresh rather than from a claim.
     *
     * ★ UI polish: the copy below is the #770 copy WORD FOR WORD. Only the
     * layout changed — the last sentence moved into its own reassurance row so
     * it is the thing an anxious reader finds, rather than the tail of a
     * five-line paragraph. The illustration is brand blue only (no success
     * green, no error red) so the art asserts nothing the copy doesn't.
     */
    if (resultType === 'unconfirmed') {
      return (
        <View style={styles.confirmation}>
          <PendingConfirmationHero testID="still-confirming-hero" />
          <Text variant="h2" style={styles.confirmTitleSpacing} accessibilityRole="header">
            Still Confirming
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.confirmSubtitleSpacing}>
            We haven&apos;t been able to confirm your subscription yet. If a payment was taken, it
            can take a minute to reach us — tap Refresh, or come back shortly.
          </Text>
          <View style={styles.reassuranceRow}>
            <Ionicons
              name="shield-checkmark-outline"
              size={22}
              color={Colors.primary}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
            <Text variant="body" weight="semiBold" style={styles.reassuranceText}>
              You won&apos;t be charged twice for trying again.
            </Text>
          </View>
          <View style={styles.continueWrapper}>
            <Button
              title="Refresh"
              onPress={async () => {
                setStep('activating');
                const ok = await pollUntilEntitled();
                // ★ Confirmed → the success screen, honestly earned. Still not
                // confirmed → stay here rather than upgrading to a claim.
                setResultType(ok ? 'success' : 'unconfirmed');
                setActivationTimedOut(false);
                setStep('result');
              }}
              fullWidth
            />
          </View>
          <Pressable
            onPress={exitToSubscription}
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
    if (resultType === 'success') {
      // Webhook lag fell through the 15s poll window. Local mirror still
      // shows the pre-checkout state. Manual refresh attempt button +
      // a softer copy so the user knows payment went through but
      // activation is still in progress server-side.
      //
      // ★ #770. Reachable ONLY from the Apple path now (`handleApplePurchase`'s
      // final branch), where `attempt.transactionCreated` licenses the claim —
      // a transaction really was returned by StoreKit. The web return path no
      // longer lands here: it had no such evidence, only a URL parameter.
      if (activationTimedOut) {
        return (
          <View style={styles.confirmation}>
            <CheckmarkAnimation />
            <Text variant="h2" style={styles.confirmTitleSpacing}>
              Payment Received
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.confirmSubtitleSpacing}>
              Your payment went through but we&apos;re still waiting for confirmation. Tap refresh
              in a moment, or come back later — your subscription will be active soon.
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
              onPress={exitToSubscription}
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
            <Button title="Return to App" onPress={exitToSubscription} fullWidth />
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
          onPress={exitToSubscription}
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
          {/* ★ D5. This was a bare <ScrollView> with no `style` and no `flex: 1`
              wrapper, so on a short viewport it could not shrink and its content
              clipped — which is what App Review saw on an iPad Air M3 running
              the iPhone-only binary in compatibility mode. `(setup)/payment.tsx`
              already carries exactly this hardening, added under a comment
              naming that device class verbatim; it was never ported here.
              The ScrollView and the fade are siblings inside the flex:1 wrapper
              so the fade clips to the SCROLL REGION, never over the footer. */}
          <View style={styles.scrollArea}>
            <ScrollView
              style={styles.scrollFlex}
              contentContainerStyle={styles.scrollContent}
              {...scrollFade.scrollProps}
            >
              {alreadySubscribed ? renderAlreadySubscribed() : renderSelect()}
            </ScrollView>
            <ScrollFadeEdge visible={scrollFade.visible} />
          </View>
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
  // Positioning context for ScrollFadeEdge — the fade must clip to the scroll
  // region, not to the screen.
  scrollArea: {
    flex: 1,
  },
  scrollFlex: {
    flex: 1,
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
  reassuranceRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.smPlus,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.infoLight,
  },
  reassuranceText: {
    flex: 1,
  },
  returnLink: {
    marginTop: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 44,
    justifyContent: 'center',
  },
});
