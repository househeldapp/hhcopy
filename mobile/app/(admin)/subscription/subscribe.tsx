import React, { useState, useEffect } from 'react';
import { View, Text, Pressable, ScrollView, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useSubscriptionStore } from '../../../src/stores';
import { Button } from '../../../src/components/ui';
import { PlanCard } from '../../../src/components/subscription/PlanCard';
import { CheckmarkAnimation } from '../../../src/components/subscription/CheckmarkAnimation';
import { FailureAnimation } from '../../../src/components/subscription/FailureAnimation';
import type { BillingCycle } from '../../../src/types';

type Step = 1 | 2 | 3;
type ResultType = 'success' | 'failure';

export default function SubscribeScreen() {
  const router = useRouter();
  const { plans, subscribe, loadMockData } = useSubscriptionStore();

  const [step, setStep] = useState<Step>(1);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [browserLoading, setBrowserLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [mockPaymentSuccess, setMockPaymentSuccess] = useState(true);
  const [resultType, setResultType] = useState<ResultType>('success');

  useEffect(() => {
    loadMockData();
  }, []);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId);

  const selectedBillingCycle: BillingCycle =
    selectedPlan && selectedPlan.yearlyPrice > 0 && selectedPlan.monthlyPrice === 0
      ? 'yearly'
      : 'monthly';

  const isAnnual = selectedBillingCycle === 'yearly';
  const price = isAnnual
    ? selectedPlan?.yearlyPrice ?? 0
    : selectedPlan?.monthlyPrice ?? 0;

  const handleContinue = () => {
    if (!selectedPlan) return;
    setBrowserLoading(true);
    setStep(2);
    // Simulate loading redirect
    setTimeout(() => setBrowserLoading(false), 1000);
  };

  const handlePay = () => {
    if (!selectedPlan) return;
    setProcessing(true);
    setTimeout(() => {
      if (mockPaymentSuccess) {
        subscribe(selectedPlan.id, selectedBillingCycle);
        setResultType('success');
      } else {
        setResultType('failure');
      }
      setProcessing(false);
      setStep(3);
    }, 1500);
  };

  // ---- Step 1: Plan Selection ----
  const renderStep1 = () => (
    <>
      {plans.map((plan) => (
        <PlanCard
          key={plan.id}
          plan={plan}
          billingCycle={selectedBillingCycle}
          isSelected={selectedPlanId === plan.id}
          onSelect={() => setSelectedPlanId(plan.id)}
        />
      ))}

      <View style={styles.continueWrapper}>
        <Button
          title="Continue"
          onPress={handleContinue}
          fullWidth
          disabled={!selectedPlanId}
        />
      </View>
    </>
  );

  // ---- Step 2: Mock In-App Browser + Stripe ----
  const renderStep2 = () => (
    <View style={styles.browserContainer}>
      {/* Browser chrome */}
      <View style={styles.browserChrome}>
        <Pressable onPress={() => setStep(1)} style={styles.browserCloseButton}>
          <Ionicons name="close" size={22} color={Colors.textPrimary} />
        </Pressable>
        <View style={styles.urlBar}>
          <Ionicons name="lock-closed" size={12} color={Colors.success} />
          <Text style={styles.urlText}>payment.househeld.com</Text>
        </View>
        <View style={styles.browserCloseButton}>
          <Ionicons name="lock-closed" size={18} color={Colors.textTertiary} />
        </View>
      </View>
      <View style={styles.browserProgressBar}>
        <View style={styles.browserProgressFill} />
      </View>

      {/* Content area */}
      {browserLoading ? (
        <View style={styles.browserLoadingContainer}>
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.browserLoadingText}>Redirecting to secure payment...</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.stripeContent}>
          <Text style={styles.stripeHeading}>Checkout</Text>

          {/* Plan summary card */}
          <View style={styles.stripeSummary}>
            <Text style={styles.stripeSummaryLabel}>
              {selectedPlan?.name} Plan
            </Text>
            <Text style={styles.stripeSummaryPrice}>
              ${price.toFixed(2)}/{isAnnual ? 'year' : 'month'}
            </Text>
          </View>

          {/* Card information */}
          <Text style={styles.stripeFieldLabel}>Card information</Text>
          <View style={styles.stripeCardField}>
            <Ionicons name="card" size={18} color={Colors.textTertiary} />
            <Text style={styles.stripeCardText}>4242 4242 4242 4242</Text>
          </View>
          <View style={styles.stripeCardRow}>
            <View style={[styles.stripeCardField, styles.stripeCardHalf]}>
              <Text style={styles.stripeCardText}>12/28</Text>
            </View>
            <View style={[styles.stripeCardField, styles.stripeCardHalf]}>
              <Text style={styles.stripeCardText}>123</Text>
            </View>
          </View>

          {/* Pay button */}
          <View style={styles.continueWrapper}>
            <Button
              title={`Pay $${price.toFixed(2)}`}
              onPress={handlePay}
              fullWidth
              loading={processing}
            />
          </View>

          {/* Stripe branding */}
          <Text style={styles.stripeBranding}>Powered by Stripe</Text>

          {/* Dev toggle */}
          <Pressable
            onPress={() => setMockPaymentSuccess((prev) => !prev)}
            style={styles.devToggle}
          >
            <Text style={styles.devToggleText}>
              Toggle: {mockPaymentSuccess ? 'Success' : 'Failure'}
            </Text>
          </Pressable>
        </ScrollView>
      )}
    </View>
  );

  // ---- Step 3: Result ----
  const renderStep3 = () => {
    if (resultType === 'success') {
      return (
        <View style={styles.confirmation}>
          <CheckmarkAnimation />
          <Text style={styles.confirmTitle}>Payment Confirmed!</Text>
          <Text style={styles.confirmSubtitle}>
            Welcome to {selectedPlan?.name}! Your {selectedBillingCycle} subscription is active.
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
        <Text style={styles.failureTitle}>Payment Failed</Text>
        <Text style={styles.confirmSubtitle}>
          There was an issue processing your payment. Please try again.
        </Text>
        <View style={styles.continueWrapper}>
          <Button
            title="Try Again"
            onPress={() => {
              setBrowserLoading(true);
              setStep(2);
              setTimeout(() => setBrowserLoading(false), 1000);
            }}
            fullWidth
          />
        </View>
        <Pressable
          onPress={() => router.replace('/(admin)/subscription' as Href)}
          style={styles.returnLink}
        >
          <Text style={styles.returnLinkText}>Return to App</Text>
        </Pressable>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header — only shown on step 1 */}
      {step === 1 && (
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.headerBackButton}>
            <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>Choose a Plan</Text>
          <View style={styles.headerBackButton} />
        </View>
      )}

      {step === 1 && (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {renderStep1()}
        </ScrollView>
      )}
      {step === 2 && renderStep2()}
      {step === 3 && (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {renderStep3()}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  headerBackButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  continueWrapper: {
    marginTop: Spacing.lg,
  },

  // Browser chrome
  browserContainer: {
    flex: 1,
  },
  browserChrome: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSecondary,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    gap: Spacing.xs,
  },
  browserCloseButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  urlBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.sm,
    paddingVertical: 8,
    paddingHorizontal: Spacing.sm,
    gap: 6,
  },
  urlText: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
  },
  browserProgressBar: {
    height: 2,
    backgroundColor: Colors.border,
  },
  browserProgressFill: {
    height: 2,
    width: '100%',
    backgroundColor: Colors.primary,
  },

  // Browser loading
  browserLoadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    padding: Spacing.lg,
  },
  browserLoadingText: {
    ...Typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
  },

  // Stripe checkout
  stripeContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  stripeHeading: {
    ...Typography.h2,
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
  stripeSummary: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    ...Shadows.sm,
  },
  stripeSummaryLabel: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.semiBold,
  },
  stripeSummaryPrice: {
    ...Typography.h4,
    color: Colors.primary,
  },
  stripeFieldLabel: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily.semiBold,
    marginBottom: Spacing.xs,
  },
  stripeCardField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    height: 48,
    marginBottom: Spacing.xs,
  },
  stripeCardText: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
  stripeCardRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  stripeCardHalf: {
    flex: 1,
  },
  stripeBranding: {
    ...Typography.caption,
    color: Colors.textTertiary,
    textAlign: 'center',
    marginTop: Spacing.md,
  },
  devToggle: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    marginTop: Spacing.sm,
  },
  devToggleText: {
    fontSize: 11,
    color: Colors.textTertiary,
  },

  // Result screens
  confirmation: {
    alignItems: 'center',
    paddingTop: Spacing.xl,
  },
  confirmTitle: {
    ...Typography.h2,
    color: Colors.textPrimary,
    marginTop: Spacing.md,
  },
  failureTitle: {
    ...Typography.h2,
    color: Colors.error,
    marginTop: Spacing.md,
  },
  confirmSubtitle: {
    ...Typography.body,
    color: Colors.textSecondary,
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
  returnLinkText: {
    ...Typography.body,
    color: Colors.textTertiary,
  },
});
