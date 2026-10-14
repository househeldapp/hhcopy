import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import { Avatar } from '../ui';
import { LeaderboardEntry } from '../../mocks/gamification';

interface Props {
  entries: LeaderboardEntry[];
  metricKey: 'totalXp' | 'currentLevel' | 'totalCompletions';
  metricLabel: string;
}

const PODIUM_COLORS = [Colors.secondary, Colors.textTertiary, 'rgba(235, 173, 37, 0.6)'];
const PODIUM_HEIGHTS = [100, 80, 64];

export function LeaderboardPodium({ entries, metricKey, metricLabel }: Props) {
  if (entries.length < 2) return null;

  // Reorder for podium: [2nd, 1st, 3rd]
  const podiumOrder =
    entries.length >= 3 ? [entries[1], entries[0], entries[2]] : [entries[1], entries[0]];

  const podiumHeightsOrdered =
    entries.length >= 3
      ? [PODIUM_HEIGHTS[1], PODIUM_HEIGHTS[0], PODIUM_HEIGHTS[2]]
      : [PODIUM_HEIGHTS[1], PODIUM_HEIGHTS[0]];

  const podiumColorsOrdered =
    entries.length >= 3
      ? [PODIUM_COLORS[1], PODIUM_COLORS[0], PODIUM_COLORS[2]]
      : [PODIUM_COLORS[1], PODIUM_COLORS[0]];

  const ranks = entries.length >= 3 ? [2, 1, 3] : [2, 1];

  return (
    <View style={styles.container}>
      {podiumOrder.map((entry, idx) => (
        <View key={entry.profileId} style={styles.podiumItem}>
          {ranks[idx] === 1 && (
            <Ionicons name="trophy" size={24} color={Colors.secondary} style={styles.crown} />
          )}
          <Avatar
            name={entry.profileName}
            imageUrl={entry.avatarUrl}
            size="md"
            backgroundColor={entry.avatarColor || undefined}
          />
          <Text style={styles.name}>{entry.profileName}</Text>
          <Text style={[styles.metric, { color: podiumColorsOrdered[idx] }]}>
            {entry[metricKey]} {metricLabel}
          </Text>
          <View
            style={[
              styles.podiumBar,
              {
                height: podiumHeightsOrdered[idx],
                backgroundColor: podiumColorsOrdered[idx],
              },
            ]}
          >
            <Text style={styles.rank}>{ranks[idx]}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-end',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
    paddingTop: Spacing.lg,
  },
  podiumItem: {
    alignItems: 'center',
    flex: 1,
  },
  crown: {
    marginBottom: 4,
  },
  name: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    marginTop: 4,
  },
  metric: {
    ...Typography.caption,
    marginBottom: 4,
  },
  podiumBar: {
    width: '90%',
    borderTopLeftRadius: BorderRadius.md,
    borderTopRightRadius: BorderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rank: {
    ...Typography.h3,
    color: Colors.white,
  },
});
