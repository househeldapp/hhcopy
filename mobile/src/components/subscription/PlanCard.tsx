import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import type { SubscriptionPlan, BillingCycle } from '../../types';

interface PlanCardProps {
  plan: SubscriptionPlan;
  billingCycle: BillingCycle;
  isSelected: boolean;
  onSelect: () => void;
}

export const PlanCard: React.FC<PlanCardProps> = ({
  plan,
  billingCycle,
  isSelected,
  onSelect,
}) => {
  const isAnnual = plan.yearlyPrice > 0 && plan.monthlyPrice === 0;
  const price = isAnnual ? plan.yearlyPrice : plan.monthlyPrice;
  const period = isAnnual ? '/yr' : '/mo';
  const perMonthLabel = isAnnual
    ? `$${(plan.yearlyPrice / 12).toFixed(2)}/mo`
    : null;

  return (
    <Pressable
      style={[
        styles.card,
        isSelected && styles.cardSelected,
      ]}
      onPress={onSelect}
    >
      {plan.isRecommended && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>BEST VALUE</Text>
        </View>
      )}
      <Text style={styles.name}>{plan.name}</Text>
      <Text style={styles.price}>
        ${price.toFixed(2)}{period}
      </Text>
      {perMonthLabel && (
        <Text style={styles.perMonth}>{perMonthLabel}</Text>
      )}
      <View style={styles.features}>
        {plan.features.map((feature, i) => (
          <View key={i} style={styles.featureRow}>
            <Ionicons name="checkmark" size={16} color={Colors.success} />
            <Text style={styles.featureText}>{feature}</Text>
          </View>
        ))}
      </View>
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
