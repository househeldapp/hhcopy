import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import type { SubscriptionPlan, BillingCycle } from '../../types';

interface PlanCardProps {
  plan: SubscriptionPlan;
  billingCycle: BillingCycle;
  isSelected: boolean;
  // Omitted = "manage" context (subscription screen): the card is
  // informational, not a choice — no press affordance is announced.
  onSelect?: () => void;
  // Manage context: marks the plan the household is currently on. Rendered
  // as its own row so it can coexist with the BEST VALUE badge (an annual
  // subscriber's current plan IS the recommended one).
  currentPlan?: boolean;
  // ★ Picker-context height trim (Apple 3.1.1 resubmit). Drops the feature
  // bullet list, which is byte-identical across monthly and annual save for
  // annual's "SAVE 58% vs monthly" — ~136pt of duplicated rows per card, and
  // the reason the second card fell below the fold on the signup pay screen.
  // The identity of the plans (badge, name, price, per-month) is untouched.
  //
  // ★ Defaults OFF: (admin)/subscription/index.tsx (manage) and
  // subscribe.tsx (re-subscribe) pass nothing and keep today's full card.
  // Asserted in __tests__/components/PlanCardCompact.test.tsx.
  compact?: boolean;
}

export const PlanCard: React.FC<PlanCardProps> = ({
  plan,
  billingCycle: _billingCycle,
  isSelected,
  onSelect,
  currentPlan = false,
  compact = false,
}) => {
  const isAnnual = plan.yearlyPrice > 0 && plan.monthlyPrice === 0;
  const price = isAnnual ? plan.yearlyPrice : plan.monthlyPrice;
  const period = isAnnual ? '/yr' : '/mo';
  const perMonthLabel = isAnnual ? `$${(plan.yearlyPrice / 12).toFixed(2)}/mo` : null;

  return (
    <Pressable
      style={[styles.card, (isSelected || currentPlan) && styles.cardSelected]}
      onPress={onSelect}
      disabled={!onSelect}
      accessibilityRole={onSelect ? 'button' : undefined}
      // Selection is announced only in the CHOICE context. Without this a
      // screen-reader user in a plan picker hears both cards identically and
      // has no way to tell which one the Pay CTA will actually charge. In the
      // manage context (no onSelect) there is nothing to choose, so the
      // "Current plan" row carries that meaning instead.
      accessibilityState={onSelect ? { selected: isSelected } : undefined}
    >
      {plan.isRecommended && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>BEST VALUE</Text>
        </View>
      )}
      {currentPlan && (
        <View style={styles.currentRow}>
          <Ionicons name="checkmark-circle" size={16} color={Colors.success} />
          <Text style={styles.currentText}>Current plan</Text>
        </View>
      )}
      <Text style={styles.name}>{plan.name}</Text>
      <Text style={styles.price}>
        ${price.toFixed(2)}
        {period}
      </Text>
      {perMonthLabel && (
        // The per-month line's bottom margin exists to separate it from the
        // feature list; with no list it would be trailing dead space.
        <Text style={[styles.perMonth, compact && styles.perMonthCompact]}>{perMonthLabel}</Text>
      )}
      {!compact && (
        <View style={styles.features}>
          {plan.features.map((feature, i) => (
            <View key={i} style={styles.featureRow}>
              <Ionicons name="checkmark" size={16} color={Colors.success} />
              <Text style={styles.featureText}>{feature}</Text>
            </View>
          ))}
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    borderWidth: 2,
    borderColor: Colors.border,
    marginBottom: Spacing.sm,
    ...Shadows.sm,
  },
  cardSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.infoLight,
  },
  badge: {
    backgroundColor: Colors.secondary,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    alignSelf: 'flex-start',
    marginBottom: Spacing.xs,
  },
  badgeText: {
    ...Typography.caption,
    color: Colors.white,
    fontFamily: Typography.fontFamily.bold,
  },
  currentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xxs,
    marginBottom: Spacing.xs,
  },
  currentText: {
    ...Typography.caption,
    color: Colors.success,
    fontFamily: Typography.fontFamily.bold,
  },
  name: {
    ...Typography.h3,
    color: Colors.textPrimary,
  },
  price: {
    ...Typography.h2,
    color: Colors.primary,
    marginTop: 4,
  },
  perMonth: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginBottom: Spacing.sm,
  },
  perMonthCompact: {
    marginBottom: 0,
  },
  features: {
    gap: 6,
    marginTop: Spacing.sm,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  featureText: {
    ...Typography.body,
    color: Colors.textSecondary,
    flex: 1,
  },
});
