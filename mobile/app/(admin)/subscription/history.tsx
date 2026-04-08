import React, { useEffect } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../../../src/constants';
import { useSubscriptionStore } from '../../../src/stores';
import { EmptyState } from '../../../src/components/ui';
import { TransactionRow } from '../../../src/components/subscription/TransactionRow';

export default function PaymentHistory() {
  const router = useRouter();
  const { transactions, loadMockData } = useSubscriptionStore();

  useEffect(() => {
    loadMockData();
  }, []);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Payment History</Text>
        <View style={styles.backButton} />
      </View>

      {transactions.length === 0 ? (
        <EmptyState
          icon="receipt-outline"
          title="No Transactions"
          message="Your payment history will appear here"
        />
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled">
          {transactions.map(tx => (
            <TransactionRow key={tx.id} transaction={tx} />
          ))}
        </ScrollView>
      )}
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
});
