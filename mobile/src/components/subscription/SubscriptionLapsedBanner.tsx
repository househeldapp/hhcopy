/**
 * Lapsed-subscription banner.
 *
 * Mounted globally inside the admin layout (so kids never see it — kids
 * keep read-only access regardless of household entitlement). Driven by
 * `useEntitlementStore.isEntitled`:
 *   - null: pre-load, render nothing
 *   - true: entitled, render nothing
 *   - false: render banner with "Subscribe to continue" CTA →
 *     routes to /(admin)/subscription/subscribe
 *
 * Copy clarified in Phase 3 hotfix 6 (Item 8): the original "Renew"
 * CTA didn't make clear WHY the banner was up (trial ended? sub
 * cancelled? trial-pending pre-webhook?), so Bryson kept dismissing
 * it as confusing chrome. Banner now leads with state ("Your trial
 * has ended" / "Subscription required") and CTA is action-oriented.
 * A full-screen blocking modal is the next iteration — see
 * DEFERRED.md.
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

  const onSubscribe = () => {
    router.push('/(admin)/subscription/subscribe' as Href);
  };

  return (
    <View style={styles.container} accessibilityRole="alert">
      <Ionicons name="warning" size={20} color={Colors.warning} style={styles.icon} />
      <View style={styles.copy}>
        <Text variant="bodySmall" weight="semiBold">
          Your trial has ended
        </Text>
        <Text variant="caption" color={Colors.textSecondary}>
          Subscribe to keep using chores, rewards, and allowance.
        </Text>
      </View>
      <Pressable
        onPress={onSubscribe}
        style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
        accessibilityRole="button"
        accessibilityLabel="Subscribe to continue"
      >
        <Text variant="bodySmall" weight="semiBold" color={Colors.surface}>
          Subscribe to continue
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
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.sm,
    flexShrink: 0,
  },
  ctaPressed: {
    opacity: 0.85,
  },
});
