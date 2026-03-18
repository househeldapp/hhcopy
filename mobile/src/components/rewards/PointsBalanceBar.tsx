import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';

interface Props {
  points: number;
}

export function PointsBalanceBar({ points }: Props) {
  const dollarValue = (points / 10).toFixed(2);

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <Ionicons name="cash" size={24} color={Colors.secondary} />
        <Text style={styles.points}>{points} pts</Text>
        <Text style={styles.dollar}>(= ${dollarValue} value)</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: Colors.secondary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  points: {
    ...Typography.h3,
    color: Colors.textPrimary,
  },
  dollar: {
    ...Typography.body,
    color: Colors.secondary,
  },
});
