import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { format, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import type { Transaction, TransactionStatus } from '../../types';

interface TransactionRowProps {
  transaction: Transaction;
}

// 'info' rows are account events, not payments: no amount, no status badge.
type PaymentStatus = Exclude<TransactionStatus, 'info'>;

const STATUS_COLORS: Record<PaymentStatus, string> = {
  paid: Colors.successLight,
  refunded: Colors.warningLight,
  failed: Colors.errorLight,
  pending: Colors.warningLight,
};

const STATUS_TEXT_COLORS: Record<PaymentStatus, string> = {
  paid: Colors.success,
  refunded: Colors.warning,
  failed: Colors.error,
  pending: Colors.warning,
};

export const TransactionRow: React.FC<TransactionRowProps> = ({ transaction }) => {
  const dateLabel = (() => {
    try {
      return format(parseISO(transaction.date), 'MMM d, yyyy');
    } catch {
      return transaction.date;
    }
  })();

  return (
    <View style={styles.row}>
      <View style={styles.left}>
        <Text style={styles.description}>{transaction.description}</Text>
        <Text style={styles.date}>{dateLabel}</Text>
      </View>
      {transaction.status !== 'info' && (
        <View style={styles.right}>
          <Text style={styles.amount}>${transaction.amount.toFixed(2)}</Text>
          <View
            style={[styles.statusBadge, { backgroundColor: STATUS_COLORS[transaction.status] }]}
          >
            <Text style={[styles.statusText, { color: STATUS_TEXT_COLORS[transaction.status] }]}>
              {transaction.status.charAt(0).toUpperCase() + transaction.status.slice(1)}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  left: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  description: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.medium,
  },
  date: {
    ...Typography.caption,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  right: {
    alignItems: 'flex-end',
  },
  amount: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.semiBold,
  },
  statusBadge: {
    borderRadius: BorderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 4,
  },
  statusText: {
    ...Typography.caption,
    fontFamily: Typography.fontFamily.semiBold,
  },
});
