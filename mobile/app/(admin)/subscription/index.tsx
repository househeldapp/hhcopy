import React, { useEffect } from 'react';
import { View, Text, Pressable, ScrollView, Alert, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useSubscriptionStore } from '../../../src/stores';
import { Button, ProgressRing } from '../../../src/components/ui';

export default function SubscriptionScreen() {
  const router = useRouter();
  const { subscription, loadMockData, cancelSubscription, getDaysRemaining, getActivePlan } =
    useSubscriptionStore();

  useEffect(() => {
    loadMockData();
  }, []);

  const plan = getActivePlan();
  const daysRemaining = getDaysRemaining();
  const status = subscription?.status ?? 'none';

  const handleCancel = () => {
    Alert.alert(
      'Cancel Subscription',
      'Are you sure you want to cancel? You will still have access until your current period ends.',
      [
        { text: 'Keep Subscription', style: 'cancel' },
        { text: 'Cancel', style: 'destructive', onPress: () => cancelSubscription() },
      ]
    );
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return '';
    try {
      return format(parseISO(iso), 'MMM d, yyyy');
    } catch {
      return '';
    }
  };

  const renderStatusCard = () => {
    switch (status) {
      case 'none':
        return (
          <View style={[styles.statusCard, { backgroundColor: Colors.surfaceSecondary }]}>
            <Ionicons name="card-outline" size={40} color={Colors.textTertiary} />
            <Text style={styles.statusTitle}>No Active Subscription</Text>
            <Text style={styles.statusSubtitle}>Subscribe to unlock all features</Text>
            <View style={styles.statusAction}>
              <Button
                title="Subscribe Now"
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
              progress={daysRemaining / 14}
              size={80}
              strokeWidth={8}
              color={Colors.primary}
              trackColor={Colors.border}
              centerColor={Colors.infoLight}
              numerator={daysRemaining}
              denominator={14}
            />
            <Text style={styles.statusTitle}>{plan?.name ?? 'Trial'}</Text>
            <Text style={styles.statusSubtitle}>
              Trial ends in {daysRemaining} day{daysRemaining !== 1 ? 's' : ''}
            </Text>
            <View style={styles.statusAction}>
              <Button
                title="Subscribe"
                onPress={() => router.push('/(admin)/subscription/subscribe' as Href)}
                fullWidth
              />
            </View>
          </View>
        );

      case 'active':
        return (
          <View style={[styles.statusCard, { backgroundColor: Colors.successLight }]}>
            <Ionicons name="checkmark-circle" size={40} color={Colors.success} />
            <Text style={styles.statusTitle}>{plan?.name ?? 'Active'}</Text>
            <Text style={styles.statusSubtitle}>
              Renews {formatDate(subscription?.renewsAt ?? null)}
            </Text>
            <View style={styles.statusAction}>
              <Button
                title="Cancel Subscription"
                onPress={handleCancel}
                variant="secondary"
                fullWidth
              />
            </View>
          </View>
        );

      case 'cancelled':
        return (
          <View style={[styles.statusCard, { backgroundColor: Colors.warningLight }]}>
            <Ionicons name="alert-circle" size={40} color={Colors.warning} />
            <Text style={styles.statusTitle}>Cancelled</Text>
            <Text style={styles.statusSubtitle}>
              Access until {formatDate(subscription?.renewsAt ?? null)}
            </Text>
            <View style={styles.statusAction}>
              <Button
                title="Resubscribe"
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
            <Text style={styles.statusTitle}>Expired</Text>
            <Text style={styles.statusSubtitle}>Your subscription has expired</Text>
            <View style={styles.statusAction}>
              <Button
                title="Resubscribe"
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
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Subscription</Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {renderStatusCard()}

        {/* Navigation links */}
        <Pressable
          style={styles.navRow}
          onPress={() => router.push('/(admin)/subscription/history' as Href)}
        >
          <Ionicons name="receipt-outline" size={22} color={Colors.textPrimary} />
          <Text style={styles.navText}>Payment History</Text>
          <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
        </Pressable>
        <Pressable
          style={styles.navRow}
          onPress={() => router.push('/(admin)/subscription/subscribe' as Href)}
        >
          <Ionicons name="swap-horizontal-outline" size={22} color={Colors.textPrimary} />
          <Text style={styles.navText}>Change Plan</Text>
          <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
        </Pressable>
      </ScrollView>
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
  backButton: {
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
  statusCard: {
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    alignItems: 'center',
    marginBottom: Spacing.lg,
    ...Shadows.sm,
  },
  statusTitle: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginTop: Spacing.sm,
  },
  statusSubtitle: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: 4,
    textAlign: 'center',
  },
  statusAction: {
    width: '100%',
    marginTop: Spacing.md,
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
  navText: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.semiBold,
    flex: 1,
  },
});
