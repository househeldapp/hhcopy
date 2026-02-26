import React from 'react';
import { View, Text, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { Badge } from '../ui/Badge';
import { Avatar } from '../ui/Avatar';
import { EffortDots } from './EffortDots';
import { ChoreStatusBadge } from './ChoreStatusBadge';
import type { ChoreInstance, ChoreStatus } from '../../types';

interface ChoreCardProps {
  instance: ChoreInstance;
  onPress?: () => void;
  compact?: boolean;
  showAssignee?: boolean;
}

const STATUS_BORDER_COLORS: Record<ChoreStatus | 'overdue', string> = {
  pending: Colors.textTertiary,
  in_progress: Colors.primary,
  awaiting_approval: Colors.warning,
  approved: Colors.success,
  rejected: Colors.error,
  overdue: Colors.accent,
};

export const ChoreCard: React.FC<ChoreCardProps> = ({
  instance,
  onPress,
  compact = false,
  showAssignee = false,
}) => {
  const borderColor = STATUS_BORDER_COLORS[instance.status];
  const isApproved = instance.status === 'approved';
  const isRejected = instance.status === 'rejected';

  if (compact) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.compactCard,
          { borderLeftColor: borderColor },
          pressed && onPress ? styles.pressed : undefined,
        ]}
      >
        <Text style={styles.compactName} numberOfLines={1}>
          {instance.choreName}
        </Text>
        <Text style={styles.compactTime}>{instance.dueTime}</Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { borderLeftColor: borderColor },
        pressed && onPress ? styles.pressed : undefined,
      ]}
    >
      <View style={styles.row}>
        {/* Left section */}
        <View style={styles.left}>
          <Text style={[styles.choreName, isApproved && styles.strikethrough]} numberOfLines={1}>
            {instance.choreName}
          </Text>
          <View style={styles.metaRow}>
            <EffortDots level={instance.effortLevel} />
            <Badge label={instance.room} variant="neutral" size="sm" />
          </View>
          {isRejected && instance.rejectionFeedback ? (
            <Text style={styles.rejectionText} numberOfLines={1}>
              {instance.rejectionFeedback}
            </Text>
          ) : null}
        </View>

        {/* Right section */}
        <View style={styles.right}>
          <Text style={styles.dueTime}>{instance.dueTime}</Text>
          <View style={styles.pointsBadge}>
            <Text style={styles.pointsText}>+{instance.rewardPoints} pts</Text>
          </View>
          <ChoreStatusBadge status={instance.status} />
          {showAssignee ? (
            <View style={styles.avatarWrap}>
              <Avatar name={instance.assignedTo} size="sm" />
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    borderLeftWidth: 4,
    borderLeftColor: Colors.border,
    ...Shadows.md,
  } as ViewStyle,
  compactCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderLeftWidth: 4,
    borderLeftColor: Colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...Shadows.sm,
  } as ViewStyle,
  pressed: {
    opacity: 0.85,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  left: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  choreName: {
    ...Typography.bodyLarge,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  strikethrough: {
    textDecorationLine: 'line-through',
    color: Colors.textTertiary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  rejectionText: {
    ...Typography.caption,
    color: Colors.error,
    marginTop: 4,
  },
  right: {
    alignItems: 'flex-end',
    gap: 4,
  },
  dueTime: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  pointsBadge: {
    backgroundColor: `${Colors.secondary}26`,
    borderRadius: BorderRadius.circle,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pointsText: {
    ...Typography.caption,
    color: Colors.secondary,
  },
  avatarWrap: {
    marginTop: 4,
  },
  compactName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.textPrimary,
    flex: 1,
    marginRight: Spacing.xs,
  },
  compactTime: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
});
