import { useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius } from '../../../../src/constants';
import { useAllowanceStore, useProfileStore } from '../../../../src/stores';

export default function AllowanceHistoryScreen() {
  const router = useRouter();
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  const profiles = useProfileStore(s => s.profiles);
  const { loadMockData, getTransactionsForProfile } = useAllowanceStore();

  useEffect(() => {
    loadMockData();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const profile = profiles.find(p => p.id === profileId);
  const transactions = getTransactionsForProfile(profileId ?? '');

  const headerTitle = profile ? `${profile.name}'s History` : 'Transaction History';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />

      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {headerTitle}
        </Text>
        <View style={{ width: 44 }} />
      </View>

      {transactions.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="receipt-outline" size={48} color={Colors.textTertiary} />
          <Text style={styles.emptyText}>No transactions yet</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {transactions.map((tx, index) => {
            const isPositive = tx.amount > 0;
            const isNegative = tx.amount < 0;
            const amountColor = isPositive
              ? Colors.success
              : isNegative
                ? Colors.error
                : Colors.textTertiary;
            const amountLabel = isPositive
              ? `+${tx.amount} pts`
              : isNegative
                ? `-${Math.abs(tx.amount)} pts`
                : '0 pts';

            return (
              <View
                key={tx.id}
                style={[
                  styles.transactionRow,
                  index < transactions.length - 1 && styles.transactionRowBorder,
                ]}
              >
                <View style={styles.transactionInfo}>
                  <Text style={styles.transactionDescription}>{tx.description}</Text>
                  <Text style={styles.transactionDate}>
                    {format(parseISO(tx.createdAt), 'MMM d, yyyy')}
                  </Text>
                </View>
                <Text style={[styles.transactionAmount, { color: amountColor }]}>
                  {amountLabel}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      )}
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
  headerTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xl,
    paddingTop: Spacing.sm,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  emptyText: {
    ...Typography.body,
    color: Colors.textTertiary,
  },
  transactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 56,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.xs,
  },
  transactionRowBorder: {
    // kept for potential future use; rows are card-like with marginBottom
  },
  transactionInfo: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  transactionDescription: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.medium,
  },
  transactionDate: {
    ...Typography.caption,
    color: Colors.textTertiary,
    marginTop: 2,
  },
  transactionAmount: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.bold,
  },
});
