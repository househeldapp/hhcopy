/**
 * /(setup)/payment — opens Stripe Checkout for the $1 trial.
 *
 * User is authenticated here (just came back from /(setup)/account via
 * signup-and-claim). The screen:
 *   1. Fetches the Monthly plan to learn its id.
 *   2. Calls createCheckout({ withTrialFee: true, trialDays: 7 }) which
 *      returns a Stripe Checkout URL with two line items ($1 one-time +
 *      $7.99 recurring with a 7-day trial).
 *   3. Opens the URL via WebBrowser.openAuthSessionAsync (iOS) or
 *      window.location.href (web).
 *   4. On return from Stripe, polls /api/subscriptions/me/ until
 *      is_entitled flips true (TRIALING status from the webhook) or
 *      times out — same pattern as the existing /(admin)/subscription
 *      subscribe screen.
 *   5. Routes to /(setup)/complete on success.
 *
 * Mirrors mobile/app/(admin)/subscription/subscribe.tsx structurally.
 * Phase 3 difference: passes withTrialFee=true so the backend bills
 * the customer $1 upfront alongside the recurring price.
 */

import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { Button, ScreenFooter, Text } from '../../src/components/ui';
import { useSubscriptionStore } from '../../src/stores';
import { getMySubscription } from '../../src/services/subscriptions';
import { checkoutErrorMessage } from '../../src/utils/checkoutGuard';

function buildReturnUrl(path: string): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}${path}`;
  }
  // Use the househeld:// custom scheme registered via expo.scheme in
  // app.json:9. Going via https://househeld.app/... required an
  // Associated Domains entitlement that isn't on the current build, so
  // Stripe's redirect landed in Safari instead of bouncing back into
  // the app. The backend CheckoutRequestSerializer accepts househeld
  // explicitly (see ALLOWED_CHECKOUT_RETURN_URL_SCHEMES in
  // apps/subscriptions/serializers.py).
  return `househeld://${path.replace(/^\//, '')}`;
}

export default function SetupPayment() {
  const router = useRouter();
  const { plans, createCheckout, load, pollUntilEntitled } = useSubscriptionStore();
  const [step, setStep] = useState<'idle' | 'redirecting' | 'activating'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  // Phase 3 trial uses the monthly plan as the underlying recurring price.
  // The $1 line item is a separate one-time price added server-side via
  // the with_trial_fee flag.
  // Backend currently exposes one active plan (Monthly $7.99); pick the
  // first with a non-zero monthlyPrice. If yearly plans land later,
  // explicit filtering will be needed here.
  const monthlyPlan = plans.find(p => p.monthlyPrice > 0);

  const handleStart = async () => {
    if (!monthlyPlan) return;
    setStep('redirecting');
    setError(null);
    const successUrl = buildReturnUrl('/setup/complete');
    const cancelUrl = buildReturnUrl('/setup/payment');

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

      const result = await WebBrowser.openAuthSessionAsync(url, successUrl);
      if (result.type === 'dismiss' || result.type === 'cancel') {
        // User backed out of Stripe — keep them on this screen so they
        // can retry, no data loss.
        setStep('idle');
        return;
      }

      setStep('activating');
      await pollUntilEntitled();
      router.replace('/(setup)/complete' as Href);
    } catch (err) {
      // 409 (already subscribed) gets human copy instead of the raw axios
      // message; other failures keep their own message.
      setError(checkoutErrorMessage(err));
      setStep('idle');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Phase 3 hotfix 7 (Item 5): back from payment skips the now-
          stale (setup)/account.tsx (user is authenticated post-
          signup-and-claim, can't resubmit) and lands on (setup)/review
          so they can edit upstream sections (members/chores/rewards/
          allowance) before retrying payment. router.replace, not push,
          to avoid stacking a payment-can't-be-back-to entry. */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.replace('/(setup)/review' as Href)}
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
            We charge $1 today to verify your card and confirm parental consent. Your subscription
            renews at $7.99/month after the 7-day trial — cancel anytime in Settings.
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
            First-week trial · cancel anytime in Settings → Subscription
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
        <Button
          title={
            step === 'redirecting'
              ? 'Opening checkout…'
              : step === 'activating'
                ? 'Activating…'
                : 'Pay $1 and start trial'
          }
          fullWidth
          disabled={!monthlyPlan || step !== 'idle'}
          onPress={handleStart}
        />
      </ScreenFooter>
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
