import React, { useState, useEffect } from 'react';
import {
  View,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Platform,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';

import { Colors, Spacing } from '../../../src/constants';
import { useSubscriptionStore } from '../../../src/stores';
import { Button, ScreenHero, Text } from '../../../src/components/ui';
import { PlanCard } from '../../../src/components/subscription/PlanCard';
import { CheckmarkAnimation } from '../../../src/components/subscription/CheckmarkAnimation';
import { FailureAnimation } from '../../../src/components/subscription/FailureAnimation';
import type { BillingCycle } from '../../../src/types';

type Step = 'select' | 'redirecting' | 'result';
type ResultType = 'success' | 'failure';

function buildReturnUrl(path: string): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}${path}`;
  }
  return `https://househeld.app${path}`;
}

export default function SubscribeScreen() {
  const router = useRouter();
  const { plans, createCheckout, load } = useSubscriptionStore();

  const [step, setStep] = useState<Step>('select');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultType, setResultType] = useState<ResultType>('success');

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedPlan = plans.find(p => p.id === selectedPlanId);

  const selectedBillingCycle: BillingCycle =
    selectedPlan && selectedPlan.yearlyPrice > 0 && selectedPlan.monthlyPrice === 0
      ? 'yearly'
      : 'monthly';

  const handleContinue = async () => {
    if (!selectedPlan) return;
    setStep('redirecting');
    setError(null);

    const successUrl = buildReturnUrl('/(admin)/subscription?status=success');
    const cancelUrl = buildReturnUrl('/(admin)/subscription?status=cancel');

    try {
      const { url } = await createCheckout(selectedPlan.id, {
        successUrl,
        cancelUrl,
        trialDays: 14,
      });

      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') {
          window.location.href = url;
        }
        return;
      }

      const result = await WebBrowser.openAuthSessionAsync(url, successUrl);
      await load();
      if (result.type === 'success') {
        setResultType('success');
      } else if (result.type === 'dismiss' || result.type === 'cancel') {
        setResultType('failure');
      } else {
        setResultType('success');
      }
      setStep('result');
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Could not start checkout. Please try again.';
      setError(msg);
      setResultType('failure');
      setStep('result');
    }
  };

  const renderSelect = () => (
    <>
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
        <Button title="Continue" onPress={handleContinue} fullWidth disabled={!selectedPlanId} />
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
        You&apos;ll be redirected to Stripe.
      </Text>
    </View>
  );

  const renderResult = () => {
    if (resultType === 'success') {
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
          <ScrollView contentContainerStyle={styles.scrollContent}>{renderSelect()}</ScrollView>
        </>
      )}
      {step === 'redirecting' && renderRedirecting()}
      {step === 'result' && (
        <ScrollView contentContainerStyle={styles.scrollContent}>{renderResult()}</ScrollView>
      )}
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
