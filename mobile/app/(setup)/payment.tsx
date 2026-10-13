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
import {
  useSubscriptionStore,
  useExternalCheckoutStore,
  useSetupStore,
  useToastStore,
} from '../../src/stores';
import { getMySubscription } from '../../src/services/subscriptions';
import { checkoutErrorMessage } from '../../src/utils/checkoutGuard';
import {
  classifyPurchaseError,
  purchase as purchaseWithApple,
  syncPendingPurchases,
} from '../../src/services/iap';
import { SubscriptionLegalDisclosure } from '../../src/components/subscription/SubscriptionLegalDisclosure';
import { goBackOrReplace } from '../../src/utils/backNav';
import {
  openExternalCheckout,
  shouldRequestCheckoutHandoff,
  buildBounceSuccessUrl,
  buildBounceCancelUrl,
} from '../../src/utils/externalCheckout';
import { PLAY_LINK_OUT_FALLBACK_BODY } from '../../src/constants/playLinkOutCopy';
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
// ★ S-01 (app sweep, 2026-10-13). This used to end "…then the App Store charges
// $7.99/month — manage your subscription in Settings", on every platform. The
// checkout this paragraph introduces is the WEBSITE one: it creates a Stripe
// subscription (staging `sub_1UQ7X55…`, provider `stripe`), and the bottom of
// this same screen already says it is managed in HouseHeld. The Apple purchase
// lives on the `consented` step, where this hero is hidden and
// SubscriptionLegalDisclosure carries Apple's own wording. Leke's decision:
// copy only — billed through the website, managed in HouseHeld.
function heroDisclosure(plan: SubscriptionPlan): string {
  return `We charge a non-refundable $1 today to verify your card and confirm parental consent. It does not pay for your subscription. Your 7-day trial costs nothing more, then you're billed ${renewalLabel(plan)} through the HouseHeld website — manage your subscription in HouseHeld.`;
}

export default function SetupPayment() {
  const router = useRouter();
  const { externalReturn } = useLocalSearchParams<{ externalReturn?: string }>();
  const { plans, createCheckout, load } = useSubscriptionStore();
  // ★ `consented` = the $1 has settled but no subscription exists yet. Reached
  // three ways, all real: returning from the browser after the charge; a fresh
  // launch after abandoning between the two steps; and cancelling Apple's sheet.
  const [step, setStep] = useState<'idle' | 'redirecting' | 'activating' | 'consented'>('idle');
  // ★ Set when a purchase was expected but no transaction ever reached us. Drives
  // honest copy on the consented screen instead of a success we cannot support.
  const [purchaseNotReceived, setPurchaseNotReceived] = useState(false);
  // Set only when Apple's sheet was dismissed without buying — adds one line to
  // the `consented` screen. Never an error state: consent IS recorded.
  const [sheetDismissed, setSheetDismissed] = useState(false);
  // ★ D8. Ask-to-Buy: pending someone else's approval. Not a dismissal, not a
  // failure — its own line on the `consented` screen.
  const [deferredNote, setDeferredNote] = useState<string | null>(null);
  const [iapBusy, setIapBusy] = useState(false);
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
        if (cancelled) return;
        if (sub?.isEntitled) {
          // ★ Second, independent cut through the redirect ring. `/(setup)/
          // complete` is only a valid destination when there is a draft for it
          // to commit; with no draft it finds nothing to do and re-consults the
          // onboarding gate, which used to send the household straight back
          // here — a ~2.2s loop with no exit. The gate now also routes
          // known-entitled zero-profile households to recovery, so this branch
          // is belt-and-braces: it makes the ring unreachable even when the
          // caller could not tell the gate about entitlement, which is the case
          // for `app/index.tsx` (it gates inside a render path and cannot await
          // a fetch). See __tests__/screens/SetupRedirectRing.test.tsx.
          router.replace(
            (useSetupStore.getState().hasDraft() ? '/(setup)/complete' : '/(setup)/recover') as Href
          );
          return;
        }
        // ★ SERVER state, never local. A parent who paid the $1 and then closed
        // the app returns here on a cold launch with no client memory at all —
        // this is the only thing that stops them being charged a second time
        // for consent they have already given. The server stamp is idempotent,
        // so the flag is safe to trust and cheap to re-read.
        if (sub?.consentRecorded) {
          setStep('consented');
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
      // Entitled (or paid and pending) — they have a subscription. Route on,
      // exactly as before. ★ This branch must NOT be diverted to `consented`:
      // the foreground handler decides success by POLLING ENTITLEMENT, so
      // landing here means they really are subscribed, and sending them to a
      // buy-screen would strand a paying customer.
      router.replace('/(setup)/complete' as Href);
    } else {
      // ★ Not entitled. On iOS that is the EXPECTED outcome of step one: the $1
      // records consent and buys nothing, so the poll can never see entitlement.
      // Ask the server whether consent landed — if it did, this is the
      // `consented` hand-off, not a failed payment. Only a genuinely unfinished
      // checkout falls through to the note.
      void (async () => {
        try {
          const sub = await getMySubscription();
          if (sub?.consentRecorded && !sub.isEntitled) {
            setStep('consented');
            return;
          }
        } catch {
          // Transient — fall through to the note, which offers a retry.
        }
        setStep('idle');
        setReturnNote(
          'It looks like the payment wasn’t finished. Complete it in your browser, or try again.'
        );
      })();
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

  // ★ Step two. The Apple sheet is system-owned; entitlement arrives from the
  // SERVER via the transaction listener in services/iap.ts, never from anything
  // observed here. So this handler's only job is to open the sheet and route on
  // the answer — it deliberately does not set entitlement itself.
  const handleApplePurchase = async () => {
    if (!selectedPlan) return;
    setIapBusy(true);
    setError(null);
    setDeferredNote(null);
    try {
      const attempt = await purchaseWithApple(isAnnualPlan(selectedPlan) ? 'annual' : 'monthly');
      setSheetDismissed(false);
      setPurchaseNotReceived(false);

      // ★ RULE 2 / D19, and on THIS screen it is the more dangerous of the two
      // sites: the branches below complete onboarding. StoreKit resolved
      // without creating a transaction (already-subscribed, ineligible,
      // system-level dismissal), so nothing happened — terminate here rather
      // than entering `activating` and letting the drain decide.
      if (!attempt.transactionCreated) {
        setPurchaseNotReceived(true);
        setStep('consented');
        return;
      }

      setStep('activating');
      const entitled = await useSubscriptionStore.getState().pollUntilEntitled();
      if (entitled) {
        router.replace('/(setup)/complete' as Href);
        return;
      }

      // ★ The poll is PASSIVE — it re-asks the server, but something has to PUSH
      // the transaction there. Normally the StoreKit listener does. If the
      // listener never fired, polling for longer cannot help, which is exactly
      // how a purchase came back "successful" with no /apple/sync/ ever sent and
      // setup completed for an unentitled household.
      //
      // So drain explicitly. This is the same path the launch drain uses, and it
      // turns "wait for a push that may never come" into "push whatever we
      // hold" — which both RESCUES the slow case and, by its return value, tells
      // the two failures apart.
      // Push whatever StoreKit is holding, then ask the SERVER again. The poll
      // is passive — something has to deliver the transaction for it to have
      // anything to see.
      const { lastError } = await syncPendingPurchases();
      const nowEntitled = await useSubscriptionStore
        .getState()
        .pollUntilEntitled({ timeoutMs: 5_000 });
      if (nowEntitled) {
        router.replace('/(setup)/complete' as Href);
        return;
      }

      // ★ D20, matching subscribe.tsx. This used to complete setup whenever
      // `delivered > 0 || failed > 0` — a count taken from the APPLE ACCOUNT's
      // queue, which includes subscriptions bought long ago on other
      // households. A brand-new parent whose Apple ID already owned the
      // product therefore finished onboarding UNENTITLED, holding a toast that
      // said their purchase was "still confirming".
      //
      // The count is gone. What licenses this branch is
      // `attempt.transactionCreated` — checked above — so the claim is about a
      // transaction this attempt really made.
      if (lastError?.message) {
        setError(lastError.message);
        setStep('consented');
        return;
      }
      useToastStore
        .getState()
        .show(
          'Your purchase is still confirming. Reopen the app in a few minutes if it hasn’t unlocked.',
          'info'
        );
      router.replace('/(setup)/complete' as Href);
    } catch (err) {
      // ★ A dismissed sheet is NOT an error — consent is still recorded and the
      // only outstanding step is the subscription. Fall back to `consented`
      // with one extra line, never to a failure screen.
      //
      // ★ D7: classified on `error.code`, not on message text. The old
      // `/cancel/i` test held only because openiap's string happens to say
      // "cancelled"; when the native envelope is lost, expo-iap substitutes
      // 'Failed to request purchase' and a plain cancel read as a hard failure.
      switch (classifyPurchaseError(err)) {
        case 'cancelled':
          setSheetDismissed(true);
          break;
        case 'deferred':
          // ★ D8. Ask-to-Buy — the purchase is real and pending approval.
          // Neither a dismissal nor a failure, so it says its own true thing.
          setDeferredNote(
            'Your purchase is waiting for approval from the account holder. It will activate automatically once approved.'
          );
          break;
        case 'unavailable':
          // ★ D16. StoreKit returned no products for our SKUs.
          setError(
            'We couldn’t load subscriptions from the App Store. Please try again, or use the web instead.'
          );
          break;
        default:
          setError('We couldn’t reach the App Store. Please try again.');
      }
      setStep('consented');
    } finally {
      setIapBusy(false);
    }
  };

  const handleStart = async () => {
    if (!selectedPlan) return;
    setStep('redirecting');
    setError(null);
    setReturnNote(null);
    const { successUrl, cancelUrl } = buildReturnUrls();

    try {
      const { url, handoffCode } = await createCheckout(selectedPlan.id, {
        successUrl,
        cancelUrl,
        trialDays: 7,
        withTrialFee: true,
        withHandoff: shouldRequestCheckoutHandoff(),
      });

      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.location.href = url;
        return;
      }

      // Path A: real external browser — the app backgrounds here. There is
      // no promise to await; the return arrives via the payment-return deep
      // link or the AppState foreground fallback above.
      //
      // ★ Android can refuse: under Play's external content links programme we
      // fail CLOSED rather than link out without a reporting token. That is a
      // checkout failure like any other on this screen, so it uses the same
      // persistent inline error surface — not a toast, which would vanish
      // before a parent could read the hostname, and not a bespoke dialog,
      // which would duplicate a surface this screen already has.
      const outcome = await openExternalCheckout(url, 'setup', handoffCode);
      if (!outcome.opened) {
        setError(PLAY_LINK_OUT_FALLBACK_BODY);
        setStep('idle');
        return;
      }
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
          {step === 'consented' ? (
            <View style={styles.hero}>
              <View style={styles.consentedHeading}>
                <Ionicons name="checkmark-circle" size={22} color={Colors.success} />
                <Text variant="h2">Parental consent confirmed</Text>
              </View>
              <Text variant="body" color={Colors.textSecondary}>
                {/* ★ "Your subscription IS purchased" reads as past tense — as if
                    the purchase already happened — when this screen's whole
                    purpose is that it has NOT yet. Harmless-looking until it sits
                    directly above "we haven't received a purchase", where the two
                    flatly contradict. Reworded to state WHERE a subscription is
                    bought, which is true in every state this screen has. */}
                Your $1 verification is complete. Subscriptions are purchased through the App Store.
              </Text>
              {/* ★ Only when the sheet was dismissed. Says what is outstanding
                  without implying anything went wrong — nothing did. */}
              {sheetDismissed ? (
                <Text variant="body" color={Colors.textSecondary}>
                  You haven&apos;t started your subscription yet.
                </Text>
              ) : null}
              {/* ★ D8. True in the one reading it has: something IS pending. */}
              {deferredNote ? (
                <Text variant="body" color={Colors.textSecondary}>
                  {deferredNote}
                </Text>
              ) : null}
              {/* ★ The sheet ran but no transaction reached us. Worded to be true
                  in BOTH readings, because we cannot tell them apart: nothing was
                  bought, or something was bought and has not arrived. It must not
                  accuse a paying parent of not paying, and must not claim a
                  purchase we cannot see. */}
              {purchaseNotReceived ? (
                <Text variant="body" color={Colors.textSecondary}>
                  We haven&apos;t received a purchase from the App Store. If you were charged,
                  reopening the app will finish it — otherwise you can try again below.
                </Text>
              ) : null}
              {/* ★ Apple's required disclosure, on the screen that sells the
                  subscription: title, length, price, price-per-unit, auto-renew
                  and functional legal links. */}
              {selectedPlan ? (
                <SubscriptionLegalDisclosure
                  interval={isAnnualPlan(selectedPlan) ? 'yearly' : 'monthly'}
                />
              ) : null}
              {/* ★ The escape hatch. Someone who cannot or will not complete an
                  Apple purchase must not be stranded — the web path still sells
                  the same subscription (3.1.1(a), and the web build has no
                  StoreKit at all). */}
              <Pressable
                onPress={() => void handleStart()}
                hitSlop={8}
                accessibilityRole="link"
                accessibilityLabel="Use the web instead"
              >
                <Text variant="caption" weight="medium" color={Colors.primary}>
                  Use the web instead
                </Text>
              </Pressable>
            </View>
          ) : null}

          <View style={[styles.hero, step === 'consented' && styles.hidden]}>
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
          {selectablePlans.length > 1 && step !== 'consented' ? (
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

          {selectedPlan && step !== 'consented' ? (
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
            {step === 'consented' ? (
              /* ★ Not "Start your 7-day trial": Apple's sheet is what starts
                 it, and we must not promise a price the sheet could
                 contradict — that constraint is unchanged.
                 ★ D4: but it must not say "App Store" either. StoreKit presents
                 an IN-APP sheet; naming the App Store described a link-out that
                 does not happen, on an app rejected four times under 3.1.1.
                 Aligned with subscribe.tsx so the two cannot drift again. */
              <Button
                title={iapBusy ? 'Confirming with Apple…' : 'Subscribe with Apple'}
                fullWidth
                disabled={!selectedPlan || iapBusy}
                onPress={() => void handleApplePurchase()}
              />
            ) : (
              <Button
                title={
                  step === 'redirecting'
                    ? 'Finish payment in your browser…'
                    : step === 'activating'
                      ? 'Activating…'
                      : 'Pay $1 to continue'
                }
                fullWidth
                disabled={!selectedPlan || step !== 'idle'}
                onPress={() => setGateVisible(true)}
                accessibilityHint={step === 'idle' ? EXTERNAL_CHECKOUT_HINT : undefined}
              />
            )}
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
  hidden: { display: 'none' },
  consentedHeading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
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
