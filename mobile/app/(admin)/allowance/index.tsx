import { useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO, addDays, addWeeks, addMonths } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useAllowanceStore, useProfileStore } from '../../../src/stores';
import { Avatar } from '../../../src/components/ui';
import { AllowancePeriod } from '../../../src/mocks/allowance';

function computeNextPaymentDate(lastDate: Date, period: AllowancePeriod): Date {
  switch (period) {
    case 'daily':
      return addDays(lastDate, 1);
    case 'weekly':
      return addWeeks(lastDate, 1);
    case 'monthly':
      return addMonths(lastDate, 1);
    default:
      return lastDate;
  }
}

export default function AllowanceLandingScreen() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const { config, pendingPayments, loadMockData, payUser, declineUser } = useAllowanceStore();

  useEffect(() => {
    loadMockData();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const members = profiles.filter(p => p.role === 'member');

  const lastPayment = config.lastPaymentDate ? parseISO(config.lastPaymentDate) : null;
  const nextPayment =
    lastPayment && config.period !== 'disabled'
      ? computeNextPaymentDate(lastPayment, config.period)
      : null;

  const periodLabel =
    config.period === 'disabled'
      ? 'Disabled'
      : config.period.charAt(0).toUpperCase() + config.period.slice(1);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />

      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Points & Allowance</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Pending Payments */}
        <View style={styles.section}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>Pending Payments</Text>
            {pendingPayments.length > 0 && (
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{pendingPayments.length}</Text>
              </View>
            )}
          </View>

          {pendingPayments.length === 0 ? (
            <Text style={styles.emptyText}>No pending payments</Text>
          ) : (
            pendingPayments.map(payment => {
              const profile = profiles.find(p => p.id === payment.profileId);
              return (
                <View key={payment.id} style={styles.paymentRow}>
                  <Avatar
                    name={payment.profileName}
                    imageUrl={profile?.avatarUrl}
                    size="sm"
                    backgroundColor={profile?.avatarColor ?? undefined}
                  />
                  <View style={styles.paymentInfo}>
                    <Text style={styles.paymentName}>{payment.profileName}</Text>
                    <Text style={styles.paymentAmount}>{payment.amount} pts</Text>
                    {payment.periodLabel ? (
                      <Text style={styles.paymentPeriod}>{payment.periodLabel}</Text>
                    ) : null}
                  </View>
                  <View style={styles.paymentActions}>
                    <Pressable
                      style={[styles.actionButton, styles.payButton]}
                      onPress={() => payUser(payment.id)}
                    >
                      <Text style={styles.payButtonText}>Pay</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.actionButton, styles.declineButton]}
                      onPress={() => declineUser(payment.id)}
                    >
                      <Text style={styles.declineButtonText}>Decline</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* Payment Schedule */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Payment Schedule</Text>
          <View style={styles.card}>
            <View style={styles.scheduleRow}>
              <Text style={styles.scheduleLabel}>Last Payment</Text>
              <Text style={styles.scheduleValue}>
                {lastPayment ? format(lastPayment, 'MMM d, yyyy') : 'None yet'}
              </Text>
            </View>
            <View style={styles.scheduleDivider} />
            <View style={styles.scheduleRow}>
              <Text style={styles.scheduleLabel}>Next Payment</Text>
              <Text
                style={[styles.scheduleValue, nextPayment ? styles.scheduleValueHighlight : null]}
              >
                {nextPayment ? format(nextPayment, 'MMM d, yyyy') : '—'}
              </Text>
            </View>
            <View style={styles.scheduleDivider} />
            <View style={styles.scheduleRow}>
              <Text style={styles.scheduleLabel}>Period</Text>
              <Text style={styles.scheduleValue}>{periodLabel}</Text>
            </View>
          </View>
        </View>

        {/* Navigation Cards */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Manage</Text>
          <Pressable
            style={styles.navCard}
            onPress={() => router.push('/(admin)/allowance/adjust' as Href)}
          >
            <View style={styles.navCardIcon}>
              <Ionicons name="options" size={22} color={Colors.primary} />
            </View>
            <Text style={styles.navCardText}>Adjust Points</Text>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </Pressable>
          <Pressable
            style={styles.navCard}
            onPress={() => router.push('/(admin)/allowance/settings' as Href)}
          >
            <View style={styles.navCardIcon}>
              <Ionicons name="settings-outline" size={22} color={Colors.primary} />
            </View>
            <Text style={styles.navCardText}>Allowance Settings</Text>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </Pressable>
        </View>

        {/* Payment History per member */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Payment History</Text>
          {members.length === 0 ? (
            <Text style={styles.emptyText}>No members yet</Text>
          ) : (
            members.map(member => (
              <Pressable
                key={member.id}
                style={styles.memberHistoryRow}
                onPress={() => router.push(`/(admin)/allowance/history/${member.id}` as Href)}
              >
                <Avatar
                  name={member.name}
                  imageUrl={member.avatarUrl}
                  size="sm"
                  backgroundColor={member.avatarColor ?? undefined}
                />
                <Text style={styles.memberHistoryName}>{member.name}</Text>
                <Text style={styles.viewHistoryText}>View History</Text>
                <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
              </Pressable>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: { width: 44, height: 44, justifyContent: 'center' },
  headerTitle: { ...Typography.h4, color: Colors.textPrimary, flex: 1, textAlign: 'center' },
  scrollContent: { padding: Spacing.md, paddingBottom: Spacing.xl },
  section: { marginBottom: Spacing.lg },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  sectionTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  countBadge: {
    backgroundColor: Colors.accent,
    borderRadius: BorderRadius.circle,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
    marginBottom: Spacing.sm,
  },
  countBadgeText: {
    color: Colors.white,
    fontSize: 11,
    fontFamily: Typography.fontFamily.bold,
  },
  emptyText: {
    ...Typography.body,
    color: Colors.textTertiary,
    textAlign: 'center',
    paddingVertical: Spacing.md,
  },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
  },
  paymentInfo: {
    flex: 1,
    marginLeft: Spacing.sm,
  },
  paymentName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  paymentAmount: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  paymentPeriod: {
    ...Typography.caption,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  paymentActions: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  actionButton: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.sm,
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  payButton: {
    backgroundColor: Colors.success,
  },
  payButtonText: {
    ...Typography.bodySmall,
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },
  declineButton: {
    backgroundColor: Colors.errorLight,
  },
  declineButtonText: {
    ...Typography.bodySmall,
    color: Colors.error,
    fontFamily: Typography.fontFamily.semiBold,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  scheduleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 36,
  },
  scheduleDivider: {
    height: 1,
    backgroundColor: Colors.border,
  },
  scheduleLabel: {
    ...Typography.body,
    color: Colors.textSecondary,
  },
  scheduleValue: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.medium,
  },
  scheduleValueHighlight: {
    color: Colors.info,
    fontFamily: Typography.fontFamily.semiBold,
  },
  navCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
    minHeight: 56,
  },
  navCardIcon: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSecondary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: Spacing.sm,
  },
  navCardText: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    flex: 1,
  },
  memberHistoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
    minHeight: 52,
  },
  memberHistoryName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    flex: 1,
    marginLeft: Spacing.sm,
  },
  viewHistoryText: {
    ...Typography.bodySmall,
    color: Colors.primary,
    fontFamily: Typography.fontFamily.medium,
    marginRight: 4,
  },
});
