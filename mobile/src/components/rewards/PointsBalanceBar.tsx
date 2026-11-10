import { View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text } from '../ui';

interface Props {
  points: number;
}

export function PointsBalanceBar({ points }: Props) {
  const dollarValue = (points / 10).toFixed(2);

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <Ionicons name="cash" size={24} color={Colors.secondary} />
        <Text variant="h3">{points} pts</Text>
        <Text variant="body" color={Colors.secondary}>
          (= ${dollarValue} value)
        </Text>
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
    // Large text / narrow phones: "(= $x value)" wraps under the points
    // instead of running off the right edge.
    flexWrap: 'wrap',
    gap: 8,
  },
});
