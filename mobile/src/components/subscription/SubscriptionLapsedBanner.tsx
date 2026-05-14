/**
 * Lapsed-subscription banner.
 *
 * Mounted globally inside the admin layout (so kids never see it — kids
 * keep read-only access regardless of household entitlement). Driven by
 * `useEntitlementStore.isEntitled`:
 *   - null: pre-load, render nothing
 *   - true: entitled, render nothing
 *   - false: render banner with "Renew" CTA → routes to /(admin)/subscription/subscribe
 *
 * The trigger is the 402 interceptor in api.ts which sets `isEntitled=false`
 * on the first lapsed response, OR the subscriptionStore.load() pass on
 * launch which seeds the flag from /subscriptions/me/.
 */

import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text } from '../ui';
import { useEntitlementStore } from '../../stores/entitlementStore';

export const SubscriptionLapsedBanner: React.FC = () => {
  const router = useRouter();
  const isEntitled = useEntitlementStore(s => s.isEntitled);

  if (isEntitled !== false) return null;

  const onRenew = () => {
    router.push('/(admin)/subscription/subscribe' as Href);
  };

  return (
    <View style={styles.container} accessibilityRole="alert">
      <Ionicons name="warning" size={20} color={Colors.warning} style={styles.icon} />
      <View style={styles.copy}>
        <Text variant="bodySmall" weight="semiBold">
          Subscription required
        </Text>
        <Text variant="caption" color={Colors.textSecondary}>
          Renew to make changes to chores, rewards, and allowance.
        </Text>
      </View>
      <Pressable
        onPress={onRenew}
        style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
        accessibilityRole="button"
        accessibilityLabel="Renew subscription"
      >
        <Text variant="bodySmall" weight="semiBold" color={Colors.surface}>
          Renew
        </Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.warningLight,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.sm,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.sm,
  },
  icon: {
    flexShrink: 0,
  },
  copy: {
    flex: 1,
  },
  cta: {
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.sm,
  },
  ctaPressed: {
    opacity: 0.85,
  },
});
