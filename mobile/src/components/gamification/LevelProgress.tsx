import { View, Text, StyleSheet } from 'react-native';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';

interface Props {
  level: number;
  currentXpInLevel: number;
  xpForNextLevel: number;
  progress: number;
  totalXp: number;
}

export function LevelProgress({
  level,
  currentXpInLevel,
  xpForNextLevel,
  progress,
  totalXp,
}: Props) {
  return (
    <View style={styles.container}>
      <Text style={styles.levelText}>Level {level}</Text>
      <View style={styles.barContainer}>
        <View style={[styles.barFill, { width: `${Math.round(progress * 100)}%` }]} />
      </View>
      <Text style={styles.xpText}>
        {totalXp} / {Math.round(xpForNextLevel + totalXp - currentXpInLevel)} XP to Level{' '}
        {level + 1}
      </Text>
      <Text style={styles.totalXp}>{totalXp} XP total</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  levelText: {
    ...Typography.h2,
    color: Colors.primaryDark,
    marginBottom: 8,
  },
  barContainer: {
    width: '100%',
    height: 12,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    overflow: 'hidden',
    marginBottom: 4,
  },
  barFill: {
    height: '100%',
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.sm,
  },
  xpText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  totalXp: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
});
