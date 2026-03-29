import React from 'react';
import { View, Text, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { Badge } from '../ui/Badge';
import { Avatar } from '../ui/Avatar';
import { EffortDots } from './EffortDots';
import { ChoreStatusBadge } from './ChoreStatusBadge';
import { getDisplayStatus } from '../../stores/choreStore';
import type { DisplayStatus } from '../../stores/choreStore';
import type { ChoreInstance } from '../../types';

/** Convert "HH:mm" (e.g. "18:00") to "h:mm AM/PM" (e.g. "6:00 PM"). */
function formatDueTime(time: string): string {
  if (!time) return '';
  const [hStr, mStr] = time.split(':');
  let h = parseInt(hStr, 10);
  const m = mStr ?? '00';
  if (Number.isNaN(h)) return time;
  const ampm = h >= 12 ? 'PM' : 'AM';
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;
  return `${h}:${m} ${ampm}`;
}

/** Returns a due indicator label and whether it's overdue, or null if not applicable. */
function getDueIndicator(instance: ChoreInstance): { label: string; overdue: boolean } | null {
  if (instance.status === 'approved' || instance.status === 'awaiting_approval') return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = parseISO(instance.dueDate);
  due.setHours(0, 0, 0, 0);
  const diff = differenceInCalendarDays(due, today);
  if (diff < 0)
    return {
      label: `${Math.abs(diff)} day${Math.abs(diff) !== 1 ? 's' : ''} overdue`,
      overdue: true,
    };
  if (diff === 0) return { label: 'Due today', overdue: false };
  if (diff === 1) return { label: 'Due tomorrow', overdue: false };
  if (diff <= 2) return { label: `Due in ${diff} days`, overdue: false };
  return null;
}

interface ChoreCardProps {
  instance: ChoreInstance;
  onPress?: () => void;
  compact?: boolean;
  showAssignee?: boolean;
}

const STATUS_BORDER_COLORS: Record<DisplayStatus, string> = {
  upcoming: Colors.textTertiary,
  incomplete: Colors.error,
  overdue: Colors.error,
  awaiting_approval: Colors.info,
  approved: Colors.success,
  rejected: Colors.warning,
};

export const ChoreCard: React.FC<ChoreCardProps> = ({
  instance,
  onPress,
  compact = false,
  showAssignee = false,
}) => {
  const displayStatus = getDisplayStatus(instance);
  const borderColor = STATUS_BORDER_COLORS[displayStatus];
  const isApproved = instance.status === 'approved';
  const isRejected = instance.status === 'rejected';
  const dueIndicator = getDueIndicator(instance);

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
        <Text style={styles.compactTime}>{formatDueTime(instance.dueTime)}</Text>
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
          <View style={styles.nameRow}>
            {instance.icon ? <Text style={styles.choreIcon}>{instance.icon}</Text> : null}
            <Text style={[styles.choreName, isApproved && styles.strikethrough]} numberOfLines={1}>
              {instance.choreName}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <EffortDots level={instance.effortLevel} />
            <Badge label={instance.room} variant="neutral" size="sm" />
            {instance.currentStreak > 0 && (
              <Text style={styles.streakText}>🔥 {instance.currentStreak}</Text>
            )}
          </View>
          {isRejected && instance.rejectionFeedback ? (
            <Text style={styles.rejectionText} numberOfLines={1}>
              {instance.rejectionFeedback}
            </Text>
          ) : null}
        </View>

        {/* Right section */}
        <View style={styles.right}>
          <Text style={styles.dueTime}>{formatDueTime(instance.dueTime)}</Text>
          <View style={styles.pointsBadge}>
            <Text style={styles.pointsText}>+{instance.rewardPoints} pts</Text>
          </View>
          <ChoreStatusBadge status={displayStatus} />
          {dueIndicator && (
            <View
              style={[
                styles.dueBadge,
                { backgroundColor: dueIndicator.overdue ? Colors.error : Colors.warning },
              ]}
            >
              <Text style={styles.dueBadgeText}>{dueIndicator.label}</Text>
            </View>
          )}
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
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  choreIcon: {
    fontSize: 20,
  },
  choreName: {
    ...Typography.bodyLarge,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    flex: 1,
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
  streakText: {
    ...Typography.caption,
    color: Colors.secondary,
  },
  dueBadge: {
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  dueBadgeText: {
    ...Typography.caption,
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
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
