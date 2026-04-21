import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native';
import { Colors, Typography, Spacing } from '../../constants';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Avatar } from '../ui/Avatar';
import type { ChoreInstancePreview, ChoreStatus } from '../../types';

interface ChoreCardProps {
  chore: ChoreInstancePreview;
  profileName: string;
  onPress?: () => void;
}

type BadgeVariant = 'primary' | 'success' | 'warning' | 'error' | 'neutral';

interface StatusConfig {
  label: string;
  variant: BadgeVariant;
}

const STATUS_CONFIG: Record<ChoreStatus, StatusConfig> = {
  upcoming: { label: 'Upcoming', variant: 'neutral' },
  incomplete: { label: 'Incomplete', variant: 'error' },
  awaiting_approval: { label: 'Pending', variant: 'primary' },
  approved: { label: 'Complete', variant: 'success' },
  rejected: { label: 'Rejected', variant: 'warning' },
  pending_request: { label: 'Pending Request', variant: 'primary' },
};

const MAX_EFFORT = 3;

export const ChoreCard: React.FC<ChoreCardProps> = ({ chore, profileName, onPress }) => {
  const statusConfig = STATUS_CONFIG[chore.status];

  return (
    <Card onPress={onPress}>
      <View style={styles.row}>
        {/* Left section */}
        <View style={styles.left}>
          <View style={styles.nameRow}>
            {chore.icon ? <Text style={styles.choreIcon}>{chore.icon}</Text> : null}
            <Text style={styles.choreName} numberOfLines={1}>
              {chore.name}
            </Text>
          </View>
          <View style={styles.metaRow}>
            {/* Effort dots */}
            <View style={styles.dotsRow}>
              {Array.from({ length: MAX_EFFORT }).map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.dot,
                    {
                      backgroundColor: i < chore.effortLevel ? Colors.primary : Colors.border,
                    },
                  ]}
                />
              ))}
            </View>
            {/* Room tag */}
            <Badge label={chore.room} variant="neutral" size="sm" />
            {/* Streak indicator */}
            {(chore.currentStreak ?? 0) > 0 && (
              <Text style={styles.streakText}>🔥 {chore.currentStreak}</Text>
            )}
          </View>
        </View>

        {/* Right section */}
        <View style={styles.right}>
          <Badge label={statusConfig.label} variant={statusConfig.variant} size="sm" />
          <View style={styles.avatarWrap}>
            <Avatar name={profileName} size="sm" />
          </View>
        </View>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  left: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: Spacing.xs,
  },
  choreIcon: {
    fontSize: 20,
    fontFamily: 'System',
  },
  choreName: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  streakText: {
    ...Typography.caption,
    color: Colors.secondary,
  },
  right: {
    alignItems: 'flex-end',
  },
  avatarWrap: {
    marginTop: Spacing.xs,
  },
});
