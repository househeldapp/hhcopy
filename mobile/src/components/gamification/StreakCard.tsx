import { View, Text, StyleSheet } from 'react-native';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { ChoreStreak } from '../../mocks/gamification';
import { BADGE_TIERS } from '../../mocks/gamification';

interface Props {
  streak: ChoreStreak;
}

export function StreakCard({ streak }: Props) {
  const nextBadgeTier = BADGE_TIERS.find(t => t.threshold > streak.totalCompletions);
  const progressToNext = nextBadgeTier
    ? streak.totalCompletions / nextBadgeTier.threshold
    : 1;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.nameRow}>
          <Text style={styles.choreName}>{streak.choreName}</Text>
          <View style={styles.roomBadge}>
            <Text style={styles.roomText}>{streak.room}</Text>
          </View>
        </View>
        {streak.currentStreak > 0 && (
          <Text style={styles.fireStreak}>
            🔥 {streak.currentStreak} days
          </Text>
        )}
      </View>

      <View style={styles.stats}>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Longest</Text>
          <Text style={styles.statValue}>{streak.longestStreak} days</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Total</Text>
          <Text style={styles.statValue}>{streak.totalCompletions}</Text>
        </View>
      </View>

      {nextBadgeTier && (
        <View style={styles.progressSection}>
          <View style={styles.progressBar}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.min(100, Math.round(progressToNext * 100))}%`,
                  backgroundColor: nextBadgeTier.color,
                },
              ]}
            />
          </View>
          <Text style={styles.progressText}>
            {streak.totalCompletions}/{nextBadgeTier.threshold} to {nextBadgeTier.name}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  choreName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  roomBadge: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  roomText: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  fireStreak: {
    ...Typography.h4,
    color: Colors.secondary,
  },
  stats: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginBottom: 8,
  },
  stat: {
    flexDirection: 'row',
    gap: 4,
  },
  statLabel: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  statValue: {
    ...Typography.caption,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textSecondary,
  },
  progressSection: {
    marginTop: 4,
  },
  progressBar: {
    height: 6,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    overflow: 'hidden',
    marginBottom: 4,
  },
  progressFill: {
    height: '100%',
    borderRadius: BorderRadius.sm,
  },
  progressText: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
});
