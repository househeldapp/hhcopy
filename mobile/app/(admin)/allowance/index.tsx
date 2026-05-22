import { useEffect } from 'react';
import { View, StyleSheet, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO, addDays, addWeeks, addMonths } from 'date-fns';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useAllowanceStore, useProfileStore } from '../../../src/stores';
import { Avatar, Chip, ScreenHero, Text } from '../../../src/components/ui';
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
  const { config, pendingPayments, paymentHistory, load, payUser, declineUser } =
    useAllowanceStore();

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const members = profiles.filter(p => p.role === 'member');

  // Derive the "Last payment" row from the most recent paid entry in
  // paymentHistory instead of config.lastPaymentDate. payUser() updates
  // paymentHistory locally on each distribution; config.lastPaymentDate
  // only refreshes on a full reload of the config, which left the
  // header rows stale until next focus. paymentHistory is sorted newest-
  // first by allowanceStore.payUser/declineUser via [paid, ...history].
  const latestPaid = paymentHistory.find(p => p.status === 'paid');
  const lastPayment = latestPaid?.createdAt ? parseISO(latestPaid.createdAt) : null;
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
      <ScreenHero title="Points & Allowance" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Pending Payments */}
        <View style={styles.section}>
          <View style={styles.sectionTitleRow}>
            <Text variant="h4">Pending Payments</Text>
            {pendingPayments.length > 0 && (
              <Chip variant="warning" size="sm" label={String(pendingPayments.length)} />
            )}
          </View>

          {pendingPayments.length === 0 ? (
            <Text variant="body" color={Colors.textTertiary} style={styles.emptyText}>
              No pending payments
            </Text>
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
                    <Text variant="body" weight="semiBold">
                      {payment.profileName}
                    </Text>
                    <Text variant="bodySmall" color={Colors.textSecondary}>
                      {payment.amount} pts
                    </Text>
                    <Text variant="caption" color={Colors.textSecondary}>
                      {format(parseISO(payment.createdAt), 'EEE, MMMM d, yyyy')}
                    </Text>
                  </View>
                  <View style={styles.paymentActions}>
                    <Pressable
                      style={[styles.actionButton, { backgroundColor: Colors.success }]}
                      onPress={() => payUser(payment.id)}
                      accessibilityRole="button"
                      accessibilityLabel="Pay"
                    >
                      <Text variant="bodySmall" weight="semiBold" color={Colors.white}>
                        Pay
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.actionButton, { backgroundColor: Colors.errorLight }]}
                      onPress={() => declineUser(payment.id)}
                      accessibilityRole="button"
                      accessibilityLabel="Decline"
                    >
                      <Text variant="bodySmall" weight="semiBold" color={Colors.error}>
                        Decline
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* Payment Schedule */}
        <View style={styles.section}>
          <Text variant="h4" style={styles.sectionTitleSpacing}>
            Payment Schedule
          </Text>
          <View style={styles.card}>
            <View style={styles.scheduleRow}>
              <Text variant="body" color={Colors.textSecondary}>
                Last Payment
              </Text>
              <Text variant="body" weight="medium">
                {lastPayment ? format(lastPayment, 'MMM d, yyyy') : 'None yet'}
              </Text>
            </View>
            <View style={styles.scheduleDivider} />
            <View style={styles.scheduleRow}>
              <Text variant="body" color={Colors.textSecondary}>
                Next Payment
              </Text>
              <Text
                variant="body"
                weight={nextPayment ? 'semiBold' : 'medium'}
                color={nextPayment ? Colors.info : Colors.textPrimary}
              >
                {nextPayment ? format(nextPayment, 'MMM d, yyyy') : '—'}
              </Text>
            </View>
            <View style={styles.scheduleDivider} />
            <View style={styles.scheduleRow}>
              <Text variant="body" color={Colors.textSecondary}>
                Period
              </Text>
              <Text variant="body" weight="medium">
                {periodLabel}
              </Text>
            </View>
          </View>
        </View>

        {/* Navigation Cards */}
        <View style={styles.section}>
          <Text variant="h4" style={styles.sectionTitleSpacing}>
            Manage
          </Text>
          <Pressable
            style={({ pressed }) => [styles.navCard, pressed && styles.navCardPressed]}
            onPress={() => router.push('/(admin)/allowance/adjust' as Href)}
            accessibilityRole="button"
          >
            <View style={styles.navCardIcon}>
              <Ionicons name="options" size={22} color={Colors.primary} />
            </View>
            <Text variant="body" weight="semiBold" style={styles.navCardText}>
              Adjust Points
            </Text>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.navCard, pressed && styles.navCardPressed]}
            onPress={() => router.push('/(admin)/allowance/settings' as Href)}
            accessibilityRole="button"
          >
            <View style={styles.navCardIcon}>
              <Ionicons name="settings-outline" size={22} color={Colors.primary} />
            </View>
            <Text variant="body" weight="semiBold" style={styles.navCardText}>
              Allowance Settings
            </Text>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </Pressable>
        </View>

        {/* Payment History per member */}
        <View style={styles.section}>
          <Text variant="h4" style={styles.sectionTitleSpacing}>
            Payment History
          </Text>
          {members.length === 0 ? (
            <Text variant="body" color={Colors.textTertiary} style={styles.emptyText}>
              No members yet
            </Text>
          ) : (
            members.map(member => (
              <Pressable
                key={member.id}
                style={({ pressed }) => [styles.memberHistoryRow, pressed && styles.navCardPressed]}
                onPress={() => router.push(`/(admin)/allowance/history/${member.id}` as Href)}
                accessibilityRole="button"
              >
                <Avatar
                  name={member.name}
                  imageUrl={member.avatarUrl}
                  size="sm"
                  backgroundColor={member.avatarColor ?? undefined}
                />
                <Text variant="body" weight="semiBold" style={styles.memberHistoryName}>
                  {member.name}
                </Text>
                <Text variant="bodySmall" weight="medium" color={Colors.primary}>
                  View History
                </Text>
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
  scrollContent: { padding: Spacing.md, paddingBottom: Spacing.xl },
  section: { marginBottom: Spacing.lg },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  sectionTitleSpacing: {
    marginBottom: Spacing.sm,
  },
  emptyText: {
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
    gap: Spacing.sm,
  },
  paymentInfo: {
    flex: 1,
    minWidth: 0,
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
  navCardPressed: {
    opacity: 0.85,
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
    gap: Spacing.sm,
  },
  memberHistoryName: {
    flex: 1,
  },
});
