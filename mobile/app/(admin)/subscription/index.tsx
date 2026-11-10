import React, { useEffect, useState } from 'react';
import { View, Pressable, ScrollView, StyleSheet, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { Colors, Spacing, BorderRadius, Shadows, Layout } from '../../../src/constants';
import { openManageSubscriptions } from '../../../src/services/iap';
import { useSubscriptionStore } from '../../../src/stores';
import { isAlreadySubscribed } from '../../../src/utils/checkoutGuard';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { Button, ConfirmDialog, ProgressRing, ScreenHero, Text } from '../../../src/components/ui';
import { PlanCard } from '../../../src/components/subscription/PlanCard';
import {
  ExternalCheckoutNotice,
  EXTERNAL_CHECKOUT_HINT,
} from '../../../src/components/subscription/ExternalCheckoutNotice';
import { openExternalSubscriptionManagement } from '../../../src/utils/externalCheckout';
import { PlayLinkOutFallbackDialog } from '../../../src/components/subscription/PlayLinkOutFallbackDialog';

export default function SubscriptionScreen() {
  const router = useRouter();
  const {
    subscription,
    plans,
    load,
    cancelSubscription,
    resumeSubscription,
    switchPlan,
    cancelPlanChange,
    getDaysRemaining,
    getTrialLengthDays,
    getActivePlan,
  } = useSubscriptionStore();

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ★ Apple 3.1.1. Plan changes used to execute IN-APP: `Switch to Annual`
  // called stripe.Subscription.modify(proration_behavior="always_invoice"),
  // charging the saved card immediately with no browser hand-off — the literal
  // text of the third rejection. Resume / Switch to Monthly / Keep Annual are
  // the same class (they reinstate or reschedule a charge).
  //
  // ★ These are GATED, not deleted, because this file is ALSO the web build's
  // subscription screen (one shared component, no .native variant) — and the
  // web build is exactly where the native link-out now sends people. Deleting
  // them would land that link-out on a dead screen. So: native links out, web
  // keeps the controls and executes them through the same tested endpoints.
  // Cancel stays on BOTH: it only stops a charge, which 3.1.1 does not govern.
  const isWeb = Platform.OS === 'web';
  const showInAppBillingControls = isWeb;

  const plan = getActivePlan();
  const daysRemaining = getDaysRemaining();
  const trialLengthDays = getTrialLengthDays();
  const status = subscription?.status ?? 'none';
  // Cancel already scheduled (Stripe cancel_at_period_end). Status stays
  // trial/active until the period-end webhook flips it, so this flag is the
  // only signal that a cancel registered — without it the card kept showing
  // "Renews {date}" + Cancel as if the cancel did nothing.
  const cancelPending = subscription?.cancelAtPeriodEnd ?? false;
  const [cancelConfirmVisible, setCancelConfirmVisible] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [switchConfirmVisible, setSwitchConfirmVisible] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [downgradeConfirmVisible, setDowngradeConfirmVisible] = useState(false);
  const [downgrading, setDowngrading] = useState(false);
  const [keepingAnnual, setKeepingAnnual] = useState(false);
  // ★ Android can refuse the link-out (Play external content links: we fail
  // CLOSED rather than leave the app without a reporting token). Unlike the
  // two checkout screens this one has no inline error surface, so the refusal
  // gets a dialog — see PlayLinkOutFallbackDialog for why not a toast.
  const [linkOutBlocked, setLinkOutBlocked] = useState(false);

  // Path B (ANNUAL_PURCHASABLE_RECON): in-place monthly→annual upgrade.
  // Offered only on a live monthly sub with no pending cancel — an annual
  // sub has nothing to upgrade to, and cancelled/expired go through
  // Resubscribe → Choose-a-Plan (which already reaches annual). The
  // backend enforces all of this server-side; this is display gating.
  const annualPlan = plans.find(p => p.yearlyPrice > 0 && p.monthlyPrice === 0) ?? null;
  const monthlyPlan = plans.find(p => p.monthlyPrice > 0) ?? null;
  // A downgrade is scheduled but not yet effective (ANNUAL_DOWNGRADE_RECON).
  // The household is STILL annual until this date, so billingCycle stays
  // 'yearly' and the "Current plan" marker stays on Annual.
  const pendingSwitchDate = subscription?.pendingPlanEffectiveAt ?? null;
  const downgradePending = pendingSwitchDate !== null;
  const canSwitchToAnnual =
    annualPlan !== null &&
    subscription?.billingCycle === 'monthly' &&
    !cancelPending &&
    !downgradePending;
  // The inverted mirror of the above. Hidden while a change is already
  // parked — "Keep Annual" is the only action from that state.
  const canSwitchToMonthly =
    monthlyPlan !== null &&
    subscription?.billingCycle === 'yearly' &&
    !cancelPending &&
    !downgradePending;

  const handleCancel = () => setCancelConfirmVisible(true);

  // Mirrors handleResume below: await + surface failure + in-flight guard.
  // Un-awaited, a failed POST /subscriptions/cancel/ was an unhandled
  // rejection — dialog closed, no error, card kept saying "Renews {date}"
  // while Stripe kept billing. The dialog closes BEFORE the await so the
  // failure toast isn't hidden behind the open modal (recon B4).
  const handleCancelConfirm = async () => {
    if (cancelling) return;
    setCancelConfirmVisible(false);
    setCancelling(true);
    try {
      await cancelSubscription();
    } catch (err) {
      apiErrorAlert(err, 'Could Not Cancel Subscription');
    } finally {
      setCancelling(false);
    }
  };

  // Un-cancel: POST /subscriptions/resume/ flips cancel_at_period_end back
  // off on the EXISTING Stripe sub — never a new checkout, so nothing can
  // stack a second subscription.
  const handleResume = async () => {
    if (resuming) return;
    setResuming(true);
    try {
      await resumeSubscription();
    } catch (err) {
      apiErrorAlert(err, 'Could Not Resume Subscription');
    } finally {
      setResuming(false);
    }
  };

  const handleSwitchToAnnual = () => setSwitchConfirmVisible(true);

  // Mirrors handleCancelConfirm: dialog closes BEFORE the await so a
  // failure alert isn't hidden behind the modal; failures surface via
  // apiErrorAlert (real error, never a false success — D1 discipline).
  const handleSwitchConfirm = async () => {
    if (switching || !annualPlan) return;
    setSwitchConfirmVisible(false);
    setSwitching(true);
    try {
      await switchPlan(annualPlan.id);
    } catch (err) {
      apiErrorAlert(err, 'Could Not Switch Plans');
    } finally {
      setSwitching(false);
    }
  };

  const handleSwitchToMonthly = () => setDowngradeConfirmVisible(true);

  // Same discipline as handleSwitchConfirm: dialog closes BEFORE the await,
  // failures surface via apiErrorAlert, in-flight guard, never a false
  // success. Nothing is charged by this call — the backend parks a Stripe
  // schedule that takes effect at the renewal date.
  const handleDowngradeConfirm = async () => {
    if (downgrading || !monthlyPlan) return;
    setDowngradeConfirmVisible(false);
    setDowngrading(true);
    try {
      await switchPlan(monthlyPlan.id);
    } catch (err) {
      apiErrorAlert(err, 'Could Not Switch Plans');
    } finally {
      setDowngrading(false);
    }
  };

  // Undo the scheduled downgrade — releases the Stripe schedule and leaves
  // the annual subscription exactly as it was. No confirm dialog: this is
  // the reverting action, and it costs nothing.
  const handleKeepAnnual = async () => {
    if (keepingAnnual) return;
    setKeepingAnnual(true);
    try {
      await cancelPlanChange();
    } catch (err) {
      apiErrorAlert(err, 'Could Not Cancel Plan Change');
    } finally {
      setKeepingAnnual(false);
    }
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return '';
    try {
      return format(parseISO(iso), 'MMM d, yyyy');
    } catch {
      return '';
    }
  };

  /**
   * ★ D21. A label plus a date that may not exist.
   *
   * `formatDate` returns '' for a null or unparseable date, which is right for
   * a date and wrong for a SENTENCE: "Access until" + '' rendered as a dangling
   * **"Access until "** on every household with no verified expiry — which is
   * every account that has never completed an Apple purchase, the review demo
   * account included.
   *
   * The server half of this now falls back from `apple_expires_at` to the
   * Stripe column, but it cannot invent a date that does not exist. So absence
   * is stated in words here instead of concatenated into a half-sentence. The
   * label is never rendered without something after it.
   */
  const accessLine = (label: string, iso: string | null) => {
    const when = formatDate(iso);
    return when ? `${label} ${when}` : 'No active billing period';
  };

  /**
   * ★ The single native affordance that replaces all four in-app billing
   * actions (Switch to Annual / Switch to Monthly / Resume / Keep Annual).
   *
   * Carries ExternalCheckoutNotice — the same approved disclosure the two
   * checkout link-outs use. The asymmetry that made the old screen indefensible
   * was that the link-outs disclosed the hand-off and the in-app charge actions
   * disclosed nothing; the fix is for every billing affordance to be a link-out.
   */
  const renderManageExternally = () => {
    if (showInAppBillingControls) return null;

    // ★ APPLE-BILLED ROWS GO TO APPLE, NOT TO OUR WEB APP.
    //
    // Every billing endpoint we own — cancel, resume, switch-plan,
    // cancel-plan-change — calls `stripe.Subscription.modify` and RAISES on a
    // row with no Stripe subscription behind it. An Apple subscription has
    // none: Apple owns the billing relationship outright, and cancellation
    // happens in iOS Settings.
    //
    // So the web link-out is wrong here too — it would land the parent on a
    // management screen whose every control 500s against their subscription.
    // Same "render the affordance that actually works, never one that can only
    // error" precedent as `is_billing_managed` below.
    if (subscription?.provider === 'apple') {
      return (
        <View style={styles.statusAction}>
          {/* ★ Composed rather than changing `statusNote` itself: that style is
              shared by five call sites and only this one sits directly above a
              button, where a zero gap made the disclosure read as the button's
              own label. */}
          <Text
            variant="caption"
            color={Colors.textSecondary}
            style={[styles.statusNote, styles.statusNoteAboveAction]}
          >
            Your subscription is billed by Apple. Use Manage Subscription to change or cancel it.
          </Text>
          <Button
            title="Manage Subscription"
            maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
            onPress={() => void openManageSubscriptions()}
            variant="secondary"
            fullWidth
          />
        </View>
      );
    }
    // ★ No Stripe subscription behind this row (the seeded demo household).
    // Every billing call would raise, so render TEXT — never a control that
    // can only error. This is the exact defect a reviewer tapped.
    if (!subscription?.isBillingManaged) {
      return (
        <Text variant="caption" color={Colors.textSecondary} style={styles.statusNote}>
          This subscription isn&apos;t linked to a billing account, so there&apos;s nothing to
          manage here.
        </Text>
      );
    }
    return (
      <View style={styles.statusAction}>
        <ExternalCheckoutNotice />
        <Button
          title="Manage subscription in your browser"
          onPress={() => void handleManageSubscription()}
          variant="secondary"
          fullWidth
          accessibilityHint={EXTERNAL_CHECKOUT_HINT}
        />
      </View>
    );
  };

  const handleManageSubscription = async () => {
    const outcome = await openExternalSubscriptionManagement();
    if (!outcome.opened) setLinkOutBlocked(true);
  };

  // Plan-switch actions shared by the trial and active cards. Exactly one of
  // the three branches can render — the gating flags are mutually exclusive
  // by construction, so the card never shows two switch buttons.
  // "Keep Annual" is the promoted action in the pending state for the same
  // reason "Resume Subscription" is in the pending-cancel state: it restores
  // the status quo. A downgrade offer is deliberately NOT promoted.
  const renderPlanSwitchActions = () => {
    // Native: nothing here. renderManageExternally() below is the affordance.
    if (!showInAppBillingControls) return null;
    if (downgradePending) {
      return (
        <>
          <Text variant="caption" color={Colors.textSecondary} style={styles.statusNote}>
            Switching to {subscription?.pendingPlanName ?? 'Monthly'} on{' '}
            {formatDate(pendingSwitchDate)}
          </Text>
          <View style={styles.statusAction}>
            <Button
              title="Keep Annual"
              maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
              onPress={handleKeepAnnual}
              fullWidth
              loading={keepingAnnual}
            />
          </View>
        </>
      );
    }
    if (canSwitchToAnnual) {
      return (
        <View style={styles.statusAction}>
          <Button
            title="Switch to Annual"
            maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
            onPress={handleSwitchToAnnual}
            fullWidth
            loading={switching}
          />
        </View>
      );
    }
    if (canSwitchToMonthly) {
      return (
        <View style={styles.statusAction}>
          <Button
            title="Switch to Monthly"
            maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
            onPress={handleSwitchToMonthly}
            variant="secondary"
            fullWidth
            loading={downgrading}
          />
        </View>
      );
    }
    return null;
  };

  const renderStatusCard = () => {
    switch (status) {
      case 'none':
        return (
          <View style={[styles.statusCard, { backgroundColor: Colors.surfaceSecondary }]}>
            <Ionicons name="card-outline" size={40} color={Colors.textTertiary} />
            <Text variant="h3" style={styles.statusTitleSpacing}>
              No Active Subscription
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.statusSubtitleSpacing}>
              Subscribe to unlock all features
            </Text>
            <View style={styles.statusAction}>
              <Button
                title="Subscribe Now"
                maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
                onPress={() => router.push('/(admin)/subscription/subscribe' as Href)}
                fullWidth
              />
            </View>
          </View>
        );

      case 'trial':
        return (
          <View style={[styles.statusCard, { backgroundColor: Colors.infoLight }]}>
            <ProgressRing
              progress={Math.min(1, daysRemaining / trialLengthDays)}
              size={80}
              strokeWidth={8}
              color={Colors.primary}
              trackColor={Colors.border}
              centerColor={Colors.infoLight}
              numerator={daysRemaining}
              denominator={trialLengthDays}
            />
            <Text variant="h3" style={styles.statusTitleSpacing}>
              {plan?.name ?? 'Trial'}
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.statusSubtitleSpacing}>
              Trial ends in {daysRemaining} day{daysRemaining !== 1 ? 's' : ''}
            </Text>
            {/* No Subscribe button here: a trialing household already holds
                the subscription (it converts automatically after the trial),
                and the checkout endpoint would reject it with 409. */}
            {cancelPending ? (
              <>
                <Text variant="caption" color={Colors.textSecondary} style={styles.statusNote}>
                  Your trial ends{' '}
                  {formatDate(subscription?.trialEndsAt ?? subscription?.renewsAt ?? null)} and
                  won&apos;t renew — you won&apos;t be charged.
                </Text>
                {showInAppBillingControls ? (
                  <View style={styles.statusAction}>
                    <Button
                      title="Resume Subscription"
                      maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
                      onPress={handleResume}
                      loading={resuming}
                      fullWidth
                    />
                  </View>
                ) : (
                  renderManageExternally()
                )}
              </>
            ) : (
              <>
                <Text variant="caption" color={Colors.textSecondary} style={styles.statusNote}>
                  You&apos;re already subscribed — your plan continues automatically after the
                  trial.
                </Text>
                {renderPlanSwitchActions()}
                {renderManageExternally()}
                {/* ★ Suppressed for Apple-billed rows: POST /subscriptions/cancel/
                    calls stripe.Subscription.modify and raises when there is no
                    Stripe subscription. The Apple deep link above is the working
                    affordance. Stripe rows keep it — Cancel only STOPS a charge,
                    which 3.1.1 does not govern, so it stays on native. */}
                {subscription?.provider === 'apple' ? null : (
                  <View style={styles.statusAction}>
                    <Button
                      title="Cancel Subscription"
                      maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
                      onPress={handleCancel}
                      variant="secondary"
                      fullWidth
                      loading={cancelling}
                    />
                  </View>
                )}
              </>
            )}
          </View>
        );

      case 'active':
        return (
          <View style={[styles.statusCard, { backgroundColor: Colors.successLight }]}>
            <Ionicons name="checkmark-circle" size={40} color={Colors.success} />
            <Text variant="h3" style={styles.statusTitleSpacing}>
              {plan?.name ?? 'Active'}
            </Text>
            {cancelPending ? (
              <>
                <Text
                  variant="body"
                  color={Colors.textSecondary}
                  style={styles.statusSubtitleSpacing}
                >
                  Cancels {formatDate(subscription?.renewsAt ?? null)} — you&apos;ll keep access
                  until then
                </Text>
                {showInAppBillingControls ? (
                  <View style={styles.statusAction}>
                    <Button
                      title="Resume Subscription"
                      maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
                      onPress={handleResume}
                      loading={resuming}
                      fullWidth
                    />
                  </View>
                ) : (
                  renderManageExternally()
                )}
              </>
            ) : (
              <>
                {/* ★ Apple rows state the DATE without claiming what happens at
                    it. `apple_auto_renew` is only ever written from a
                    notification's renewalInfo, and the client-sync path
                    (assn.py `verify_signed_transaction`) decodes the transaction
                    alone — so the flag is stuck at its `True` default and
                    "Renews" would be asserted even for a customer who has
                    cancelled. The expiry itself IS verified, so it is shown;
                    the renew/cancel claim is not, so it is not made. Restore
                    the ternary here once renewalInfo reaches this path. */}
                <Text
                  variant="body"
                  color={Colors.textSecondary}
                  style={styles.statusSubtitleSpacing}
                >
                  {subscription?.provider === 'apple'
                    ? accessLine('Access through', subscription?.renewsAt ?? null)
                    : accessLine('Renews', subscription?.renewsAt ?? null)}
                </Text>
                {renderPlanSwitchActions()}
                {renderManageExternally()}
                {/* ★ Suppressed for Apple-billed rows: POST /subscriptions/cancel/
                    calls stripe.Subscription.modify and raises when there is no
                    Stripe subscription. The Apple deep link above is the working
                    affordance. Stripe rows keep it — Cancel only STOPS a charge,
                    which 3.1.1 does not govern, so it stays on native. */}
                {subscription?.provider === 'apple' ? null : (
                  <View style={styles.statusAction}>
                    <Button
                      title="Cancel Subscription"
                      maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
                      onPress={handleCancel}
                      variant="secondary"
                      fullWidth
                      loading={cancelling}
                    />
                  </View>
                )}
              </>
            )}
          </View>
        );

      case 'cancelled':
        return (
          <View style={[styles.statusCard, { backgroundColor: Colors.warningLight }]}>
            <Ionicons name="alert-circle" size={40} color={Colors.warning} />
            <Text variant="h3" style={styles.statusTitleSpacing}>
              Cancelled
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.statusSubtitleSpacing}>
              {accessLine('Access until', subscription?.renewsAt ?? null)}
            </Text>
            <View style={styles.statusAction}>
              <Button
                title="Resubscribe"
                maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
                onPress={() => router.push('/(admin)/subscription/subscribe' as Href)}
                fullWidth
              />
            </View>
          </View>
        );

      case 'expired':
        return (
          <View style={[styles.statusCard, { backgroundColor: Colors.errorLight }]}>
            <Ionicons name="close-circle" size={40} color={Colors.error} />
            <Text variant="h3" style={styles.statusTitleSpacing}>
              Expired
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.statusSubtitleSpacing}>
              Your subscription has expired
            </Text>
            <View style={styles.statusAction}>
              <Button
                title="Resubscribe"
                maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
                onPress={() => router.push('/(admin)/subscription/subscribe' as Href)}
                fullWidth
              />
            </View>
          </View>
        );
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero title="Subscription" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {renderStatusCard()}

        {/* Plan comparison (PLAN_COMPARISON_RECON). Always visible so nobody
            switches (or subscribes) blind: both plans from the store's
            existing /subscriptions/plans/ load — prices, annual per-month
            math, BEST VALUE + SAVE 58% all come from the plan data, no
            literals here. Informational only (no onSelect): the ACTIONS stay
            where they already live — Switch to Annual in the status card
            (Path B gating, #550) and Subscribe/Resubscribe for non-live
            states. Current plan keyed on billingCycle, not plan identity —
            the sub's plan FK can be NULL after price-id churn — AND on the
            live subscription state, never on billingCycle alone: a cancelled
            sub keeps its billingCycle, so the old check left "Current plan" +
            the blue highlight sitting on a plan the household is no longer
            on. isAlreadySubscribed() excludes cancelled/expired/none;
            !cancelPending excludes a scheduled cancel. Resume clears
            cancelAtPeriodEnd, which restores the marker on the next render —
            no separate resume path needed. */}
        {plans.length > 0 && (
          <View style={styles.plansSection}>
            <Text variant="h3" style={styles.plansHeading}>
              Plans
            </Text>
            {plans.map(p => {
              const cardIsAnnual = p.yearlyPrice > 0 && p.monthlyPrice === 0;
              const isCurrent =
                subscription !== null &&
                isAlreadySubscribed(status) &&
                !cancelPending &&
                (cardIsAnnual
                  ? subscription.billingCycle === 'yearly'
                  : subscription.billingCycle === 'monthly');
              return (
                <PlanCard
                  key={p.id}
                  plan={p}
                  billingCycle={subscription?.billingCycle ?? 'monthly'}
                  isSelected={false}
                  currentPlan={isCurrent}
                />
              );
            })}
          </View>
        )}

        {/* Navigation links */}
        <Pressable
          style={({ pressed }) => [styles.navRow, pressed && styles.navRowPressed]}
          onPress={() => router.push('/(admin)/subscription/history' as Href)}
          accessibilityRole="button"
        >
          <Ionicons name="receipt-outline" size={22} color={Colors.textPrimary} />
          <Text variant="body" weight="semiBold" style={styles.navText}>
            Payment History
          </Text>
          <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
        </Pressable>
        {/* Hidden while the subscription is live (trialing/active/past_due):
            the row leads to checkout, which the backend rejects with 409 for
            an already-subscribed household. It stays for cancelled/expired/
            none, where it acts as the resubscribe entry. */}
        {!isAlreadySubscribed(status) && (
          <Pressable
            style={({ pressed }) => [styles.navRow, pressed && styles.navRowPressed]}
            onPress={() => router.push('/(admin)/subscription/subscribe' as Href)}
            accessibilityRole="button"
          >
            <Ionicons name="swap-horizontal-outline" size={22} color={Colors.textPrimary} />
            <Text variant="body" weight="semiBold" style={styles.navText}>
              Change Plan
            </Text>
            <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
          </Pressable>
        )}
      </ScrollView>
      <ConfirmDialog
        visible={cancelConfirmVisible}
        title="Cancel Subscription"
        // Trial copy must match what cancel_at_period_end actually does for a
        // trialing sub: access continues to trial end, then it ends with no
        // renewal charge. Active subs keep the period-end copy unchanged.
        message={
          status === 'trial'
            ? "You'll keep access until your trial ends — then your subscription ends and you won't be charged."
            : 'Are you sure you want to cancel? You will still have access until your current period ends.'
        }
        confirmLabel="Cancel"
        cancelLabel="Keep Subscription"
        destructive
        onConfirm={handleCancelConfirm}
        onCancel={() => setCancelConfirmVisible(false)}
      />
      <ConfirmDialog
        visible={switchConfirmVisible}
        title="Switch to Annual"
        // Copy must match what the prorated in-place swap actually does:
        // trial → nothing charged until trial end, then the annual price;
        // active → immediate switch with unused monthly days credited.
        // Never call the trial "free": it was bought with the non-refundable
        // $1 at signup. What's deferred is the RECURRING price, not the week.
        message={
          status === 'trial'
            ? `Your trial runs until ${formatDate(subscription?.trialEndsAt ?? null)} with nothing more to pay. After that you'll be billed ${annualPlan ? `$${annualPlan.yearlyPrice.toFixed(2)}` : 'the annual price'}/year instead of monthly.`
            : `You'll switch to the annual plan now — the unused part of your current month is credited toward it. Your plan becomes ${annualPlan ? `$${annualPlan.yearlyPrice.toFixed(2)}` : 'the annual price'}/year.`
        }
        confirmLabel="Switch"
        cancelLabel="Keep Monthly"
        onConfirm={handleSwitchConfirm}
        onCancel={() => setSwitchConfirmVisible(false)}
      />
      <ConfirmDialog
        visible={downgradeConfirmVisible}
        title="Switch to Monthly"
        // Copy must match what the backend actually does — a period-end
        // Stripe schedule, NOT an immediate swap. Nothing is charged,
        // credited or refunded today; the paid year is kept in full. Saying
        // anything else here would be the misleading version of this feature.
        message={
          status === 'trial'
            ? `Your trial runs until ${formatDate(subscription?.trialEndsAt ?? null)} with nothing more to pay. After that you'll be billed ${monthlyPlan ? `$${monthlyPlan.monthlyPrice.toFixed(2)}` : 'the monthly price'}/month instead of yearly. Nothing is charged today.`
            : `You'll stay on the annual plan until ${formatDate(subscription?.renewsAt ?? null)}. After that you'll be billed ${monthlyPlan ? `$${monthlyPlan.monthlyPrice.toFixed(2)}` : 'the monthly price'}/month${annualPlan ? ` instead of $${annualPlan.yearlyPrice.toFixed(2)}/year` : ''}. Nothing is charged or refunded today.`
        }
        confirmLabel="Switch"
        cancelLabel="Keep Annual"
        onConfirm={handleDowngradeConfirm}
        onCancel={() => setDowngradeConfirmVisible(false)}
      />
      <PlayLinkOutFallbackDialog
        visible={linkOutBlocked}
        onDismiss={() => setLinkOutBlocked(false)}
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
  statusCard: {
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    alignItems: 'center',
    marginBottom: Spacing.lg,
    ...Shadows.sm,
  },
  statusTitleSpacing: {
    marginTop: Spacing.sm,
  },
  statusSubtitleSpacing: {
    marginTop: 4,
    textAlign: 'center',
  },
  statusAction: {
    width: '100%',
    marginTop: Spacing.md,
  },
  statusNote: {
    marginTop: Spacing.md,
    textAlign: 'center',
  },
  // Separates the Apple-billing disclosure from the button underneath it.
  // Deliberately smaller than the note's own `marginTop` so the note stays
  // grouped WITH its button rather than floating equidistant between the two.
  statusNoteAboveAction: {
    marginBottom: Spacing.smPlus,
  },
  plansSection: {
    marginBottom: Spacing.lg,
  },
  plansHeading: {
    marginBottom: Spacing.sm,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
    minHeight: 52,
    ...Shadows.sm,
  },
  navRowPressed: {
    opacity: 0.85,
  },
  navText: {
    flex: 1,
  },
});
