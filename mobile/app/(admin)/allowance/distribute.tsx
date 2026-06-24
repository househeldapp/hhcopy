import { useState } from 'react';
import { ActivityIndicator, View, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { format, parseISO } from 'date-fns';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useAllowanceStore } from '../../../src/stores';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { pointsToDollars } from '../../../src/utils/conversions';
import { Avatar, Chip, ScreenHero, Text } from '../../../src/components/ui';

export default function AllowanceDistribution() {
  const router = useRouter();
  const { config, pendingPayments, paymentHistory, payUser, declineUser } = useAllowanceStore();
  // Track which payment IDs have a pay/decline call in flight so we can
  // disable just that row's buttons (and show a spinner) without freezing
  // the whole list.
  const [inFlight, setInFlight] = useState<Set<string>>(new Set());

  const setRowInFlight = (id: string, on: boolean) => {
    setInFlight(prev => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handlePay = async (paymentId: string) => {
    if (inFlight.has(paymentId)) return;
    setRowInFlight(paymentId, true);
    try {
      await payUser(paymentId);
    } catch (err) {
      apiErrorAlert(err, 'Could not pay allowance');
    } finally {
      setRowInFlight(paymentId, false);
    }
  };

  const handleDecline = async (paymentId: string) => {
    if (inFlight.has(paymentId)) return;
    setRowInFlight(paymentId, true);
    try {
      await declineUser(paymentId);
    } catch (err) {
      apiErrorAlert(err, 'Could not decline payment');
    } finally {
      setRowInFlight(paymentId, false);
    }
  };

  const hasPending = pendingPayments.some(p => p.status === 'pending');
  const allProcessed = pendingPayments.length > 0 && !hasPending;

  const periodLabel =
    config.period === 'weekly'
      ? `Weekly — ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][config.dayOfWeek]}`
      : config.period === 'monthly'
        ? `Monthly — Day ${config.dayOfMonth}`
        : config.period;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero title="Allowance Distribution" onBack={() => router.back()} />

      <Text variant="bodySmall" color={Colors.textTertiary} style={styles.periodLabel}>
        {periodLabel}
      </Text>

      {config.autoPayout ? (
        <View style={[styles.banner, { backgroundColor: Colors.infoLight }]}>
          <Text variant="bodySmall" style={styles.bannerText}>
            Auto-payout is set, but scheduled payouts aren&apos;t sent automatically yet — review
            and pay below, or use Pay Now.
          </Text>
        </View>
      ) : hasPending ? (
        <View style={[styles.banner, { backgroundColor: Colors.warningLight }]}>
          <Text variant="bodySmall" style={styles.bannerText}>
            Distribution pending — review below
          </Text>
        </View>
      ) : allProcessed ? (
        <View style={[styles.banner, { backgroundColor: Colors.successLight }]}>
          <Text variant="bodySmall" style={styles.bannerText}>
            All allowances processed for this period
          </Text>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={styles.list}>
        <Text variant="h4" style={styles.sectionTitleSpacing}>
          Current Period
        </Text>
        {pendingPayments.map(payment => {
          const dollarValue = pointsToDollars(payment.amount);
          return (
            <View key={payment.id} style={styles.paymentCard}>
              <View style={styles.paymentHeader}>
                <Avatar name={payment.profileName} size="sm" />
                <View style={styles.paymentInfo}>
                  <Text variant="body" weight="semiBold">
                    {payment.profileName}
                  </Text>
                  <Text variant="bodySmall" color={Colors.textSecondary}>
                    {payment.amount} pts (${dollarValue})
                  </Text>
                </View>
              </View>
              {payment.status === 'pending' ? (
                <View style={styles.actionRow}>
                  <Pressable
                    style={[
                      styles.actionButton,
                      { backgroundColor: Colors.success },
                      inFlight.has(payment.id) && styles.actionButtonDisabled,
                    ]}
                    onPress={() => handlePay(payment.id)}
                    disabled={inFlight.has(payment.id)}
                    accessibilityRole="button"
                    accessibilityLabel="Pay"
                  >
                    {inFlight.has(payment.id) ? (
                      <ActivityIndicator size="small" color={Colors.white} />
                    ) : (
                      <Text variant="button" color={Colors.white}>
                        Pay
                      </Text>
                    )}
                  </Pressable>
                  <Pressable
                    style={[
                      styles.actionButton,
                      { borderWidth: 1, borderColor: Colors.error },
                      inFlight.has(payment.id) && styles.actionButtonDisabled,
                    ]}
                    onPress={() => handleDecline(payment.id)}
                    disabled={inFlight.has(payment.id)}
                    accessibilityRole="button"
                    accessibilityLabel="Decline"
                  >
                    <Text variant="button" color={Colors.error}>
                      Decline
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Chip
                  variant={payment.status === 'paid' ? 'success' : 'default'}
                  size="sm"
                  label={payment.status === 'paid' ? 'Paid' : 'Declined'}
                />
              )}
            </View>
          );
        })}

        {paymentHistory.length > 0 && (
          <>
            <Text variant="h4" style={[styles.sectionTitleSpacing, styles.historySectionSpacing]}>
              Past Distributions
            </Text>
            {paymentHistory.map(payment => (
              <View key={payment.id} style={styles.historyCard}>
                <View style={styles.historyLeft}>
                  <Text variant="body" weight="semiBold">
                    {payment.profileName}
                  </Text>
                  <Text variant="caption" color={Colors.textTertiary}>
                    {payment.amount} pts &middot;{' '}
                    {format(parseISO(payment.createdAt), 'EEE, MMM d, yyyy')}
                  </Text>
                </View>
                <Chip
                  variant={payment.status === 'paid' ? 'success' : 'default'}
                  size="sm"
                  label={payment.status === 'paid' ? 'Paid' : 'Declined'}
                />
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  periodLabel: {
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  banner: {
    marginHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  bannerText: {
    textAlign: 'center',
  },
  list: { padding: Spacing.md, paddingBottom: Spacing.xl },
  sectionTitleSpacing: {
    marginBottom: Spacing.xs,
  },
  historySectionSpacing: {
    marginTop: Spacing.md,
  },
  paymentCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
  },
  paymentHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  paymentInfo: { marginLeft: Spacing.xs, flex: 1 },
  actionRow: { flexDirection: 'row', gap: Spacing.xs },
  actionButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  actionButtonDisabled: {
    opacity: 0.5,
  },
  historyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  historyLeft: { flex: 1 },
});
