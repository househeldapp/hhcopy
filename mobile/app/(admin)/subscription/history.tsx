import React, { useEffect } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { Colors } from '../../../src/constants';
import { useSubscriptionStore } from '../../../src/stores';
import { EmptyState, ScreenHero } from '../../../src/components/ui';
import { TransactionRow } from '../../../src/components/subscription/TransactionRow';

export default function PaymentHistory() {
  const router = useRouter();
  const { transactions, load } = useSubscriptionStore();

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <ScreenHero title="Payment History" onBack={() => router.back()} />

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
});
