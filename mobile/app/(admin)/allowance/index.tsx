import { useEffect } from 'react';
import { View, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';

import { Colors, Spacing, BorderRadius, Shadows, Layout } from '../../../src/constants';
import { useAllowanceStore, useProfileStore } from '../../../src/stores';
import { Avatar, Chip, EmptyState, ScreenHero, Text } from '../../../src/components/ui';
import { useAllowanceScheduleDates } from '../../../src/hooks';

export default function AllowanceLandingScreen() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const { config, pendingPayments, load, payUser, declineUser } = useAllowanceStore();
  const loading = useAllowanceStore(s => s.loading);
  const loaded = useAllowanceStore(s => s.loaded);
  const loadError = useAllowanceStore(s => s.error);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const members = profiles.filter(p => p.role === 'member');

  // Shared with Allowance Settings so the two screens can't disagree (S-19).
  const { lastPayment, lastPaymentEarly, nextPayment } = useAllowanceScheduleDates();

  const periodLabel =
    config.period === 'disabled'
      ? 'Disabled'
      : config.period.charAt(0).toUpperCase() + config.period.slice(1);

  // Pay Now is only meaningful when at least one member has a configured
  // allowance amount (D1) and the household isn't disabled.
  const canPayNow =
    config.period !== 'disabled' && members.some(m => (config.perUserAmounts[m.id] ?? 0) > 0);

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

          {/* The MyChores gate (D3): error → retry, in-flight first load →
              spinner, "No pending payments" only when loaded-and-empty. */}
          {loadError && pendingPayments.length === 0 ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Something went wrong"
              message={loadError}
              actionLabel="Try Again"
              onAction={load}
            />
          ) : (loading || !loaded) && pendingPayments.length === 0 ? (
            <View style={styles.loadingPlaceholder}>
              <ActivityIndicator size="large" color={Colors.primary} />
            </View>
          ) : pendingPayments.length === 0 ? (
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
                Period
              </Text>
              <Text variant="body" weight="medium">
                {periodLabel}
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
                {nextPayment ? format(nextPayment, 'EEE, MMM d, yyyy') : '—'}
              </Text>
            </View>
            {canPayNow && (
              <Pressable
                style={({ pressed }) => [styles.payNowButton, pressed && styles.navCardPressed]}
                onPress={() => router.push('/(admin)/allowance/pay-now' as Href)}
                accessibilityRole="button"
                accessibilityLabel="Pay allowance now"
              >
                <Ionicons name="flash" size={18} color={Colors.white} />
                <Text variant="bodySmall" weight="semiBold" color={Colors.white}>
                  Pay Now
                </Text>
              </Pressable>
            )}
            <View style={styles.scheduleDivider} />
            <View style={styles.scheduleRow}>
              <Text variant="body" color={Colors.textSecondary}>
                Last Payment
              </Text>
              <Text variant="body" weight="medium">
                {lastPayment
                  ? `${format(lastPayment, 'EEE, MMM d, yyyy')}${lastPaymentEarly ? ' (early)' : ''}`
                  : 'None yet'}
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
                <Text
                  variant="bodySmall"
                  weight="medium"
                  color={Colors.primary}
                  style={styles.memberHistoryLink}
                >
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
  loadingPlaceholder: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
    // Large text on a narrow window: Pay / Decline wrap below the name instead
    // of squeezing the date to a mid-word break ("Mon, No / vember 9").
    flexWrap: 'wrap',
  },
  paymentInfo: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: Layout.minReadableTextWidth,
    minWidth: Layout.minReadableTextWidth,
  },
  paymentActions: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginLeft: 'auto',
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
    // Large text / narrow phones: the value wraps below its label instead of
    // running off the right edge.
    flexWrap: 'wrap',
    columnGap: Spacing.sm,
    paddingVertical: Spacing.xs,
    minHeight: 36,
  },
  scheduleDivider: {
    height: 1,
    backgroundColor: Colors.border,
  },
  payNowButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: 10,
    marginTop: Spacing.xs,
    minHeight: 44,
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
    // Large text: "View History" wraps below the name instead of squeezing it
    // to one letter per line.
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  memberHistoryName: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: Layout.minReadableTextWidth,
    minWidth: Layout.minReadableTextWidth,
  },
  memberHistoryLink: {
    marginLeft: 'auto',
  },
});
