import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useAllowanceStore } from '../../../src/stores';
import { Avatar } from '../../../src/components/ui';

export default function AllowanceDistribution() {
  const router = useRouter();
  const { config, pendingPayments, paymentHistory, payUser, declineUser } = useAllowanceStore();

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
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Allowance Distribution</Text>
        <View style={{ width: 44 }} />
      </View>

      <Text style={styles.periodLabel}>{periodLabel}</Text>

      {/* Status banner */}
      {config.autoPayout ? (
        <View style={[styles.banner, styles.bannerBlue]}>
          <Text style={styles.bannerText}>
            Auto-payout enabled. Allowances distributed automatically.
          </Text>
        </View>
      ) : hasPending ? (
        <View style={[styles.banner, styles.bannerYellow]}>
          <Text style={styles.bannerText}>Distribution pending — review below</Text>
        </View>
      ) : allProcessed ? (
        <View style={[styles.banner, styles.bannerGreen]}>
          <Text style={styles.bannerText}>All allowances processed for this period</Text>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={styles.list}>
        <Text style={styles.sectionTitle}>Current Period</Text>
        {pendingPayments.map(payment => {
          const dollarValue = (payment.amount / 10).toFixed(2);
          return (
            <View key={payment.id} style={styles.paymentCard}>
              <View style={styles.paymentHeader}>
                <Avatar name={payment.profileName} size="sm" />
                <View style={styles.paymentInfo}>
                  <Text style={styles.paymentName}>{payment.profileName}</Text>
                  <Text style={styles.paymentAmount}>
                    {payment.amount} pts (${dollarValue})
                  </Text>
                </View>
              </View>

              {payment.status === 'pending' ? (
                <View style={styles.actionRow}>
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
              ) : (
                <View
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor:
                        payment.status === 'paid' ? Colors.successLight : Colors.errorLight,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      {
                        color: payment.status === 'paid' ? Colors.success : Colors.error,
                      },
                    ]}
                  >
                    {payment.status === 'paid' ? 'Paid' : 'Declined'}
                  </Text>
                </View>
              )}
            </View>
          );
        })}

        {paymentHistory.length > 0 && (
          <>
            <Text style={[styles.sectionTitle, { marginTop: Spacing.md }]}>Past Distributions</Text>
            {paymentHistory.map(payment => (
              <View key={payment.id} style={styles.historyCard}>
                <View style={styles.historyLeft}>
                  <Text style={styles.historyName}>{payment.profileName}</Text>
                  <Text style={styles.historyMeta}>
                    {payment.amount} pts &middot; {payment.periodLabel}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor:
                        payment.status === 'paid' ? Colors.successLight : Colors.errorLight,
                    },
                  ]}
                >
                  <Text
                    style={{
                      ...Typography.caption,
                      fontFamily: Typography.fontFamily.semiBold,
                      color: payment.status === 'paid' ? Colors.success : Colors.error,
                    }}
                  >
                    {payment.status === 'paid' ? 'Paid' : 'Declined'}
                  </Text>
                </View>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: { width: 44, height: 44, justifyContent: 'center' },
  headerTitle: { ...Typography.h4, color: Colors.textPrimary, flex: 1, textAlign: 'center' },
  periodLabel: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  banner: {
    marginHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  bannerYellow: { backgroundColor: Colors.warningLight },
  bannerGreen: { backgroundColor: Colors.successLight },
  bannerBlue: { backgroundColor: Colors.infoLight },
  bannerText: { ...Typography.bodySmall, color: Colors.textPrimary, textAlign: 'center' },
  list: { padding: Spacing.md, paddingBottom: Spacing.xl },
  sectionTitle: { ...Typography.h4, color: Colors.textPrimary, marginBottom: Spacing.xs },
  paymentCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
  },
  paymentHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  paymentInfo: { marginLeft: Spacing.xs, flex: 1 },
  paymentName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  paymentAmount: { ...Typography.bodySmall, color: Colors.textSecondary },
  actionRow: { flexDirection: 'row', gap: 8 },
  actionButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  payButton: { backgroundColor: Colors.success },
  payButtonText: { ...Typography.button, color: Colors.white },
  declineButton: { borderWidth: 1, borderColor: Colors.error },
  declineButtonText: { ...Typography.button, color: Colors.error },
  statusBadge: {
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignSelf: 'flex-start',
  },
  statusText: { ...Typography.caption, fontFamily: Typography.fontFamily.semiBold },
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
  historyName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  historyMeta: { ...Typography.caption, color: Colors.textTertiary },
});
