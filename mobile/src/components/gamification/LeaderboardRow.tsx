import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import { Avatar } from '../ui';
import { LeaderboardEntry } from '../../mocks/gamification';

interface Props {
  entry: LeaderboardEntry;
  rank: number;
  metricKey: 'totalXp' | 'currentLevel' | 'totalCompletions';
  metricLabel: string;
  isActive: boolean;
}

export function LeaderboardRow({ entry, rank, metricKey, metricLabel, isActive }: Props) {
  return (
    <View style={[styles.container, isActive && styles.activeContainer]}>
      <Text style={[styles.rank, isActive && styles.activeText]}>{rank}</Text>
      <Avatar
        name={entry.profileName}
        imageUrl={entry.avatarUrl}
        size="sm"
        backgroundColor={entry.avatarColor || undefined}
      />
      <View style={styles.info}>
        <Text style={[styles.name, isActive && styles.activeText]}>{entry.profileName}</Text>
        {/* Sweep S-22: "Parent"/"Child" as everywhere else, not admin/member. */}
        <Text style={styles.role}>{entry.role === 'admin' ? 'Parent' : 'Child'}</Text>
      </View>
      <Text style={[styles.metric, isActive && styles.activeText]}>
        {entry[metricKey]} {metricLabel}
      </Text>
      <Ionicons name="remove" size={16} color={Colors.textTertiary} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: 8,
    gap: Spacing.xs,
  },
  activeContainer: {
    backgroundColor: Colors.primary,
  },
  rank: {
    ...Typography.h4,
    color: Colors.textSecondary,
    width: 28,
    textAlign: 'center',
  },
  info: {
    flex: 1,
  },
  name: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  role: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  metric: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textSecondary,
  },
  activeText: {
    color: Colors.white,
  },
});
