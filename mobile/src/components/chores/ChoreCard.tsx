import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { Avatar } from '../ui/Avatar';
import { Chip } from '../ui/Chip';
import { EmojiIcon } from '../ui/EmojiIcon';
import { Text } from '../ui/Text';
import { useProfileStore } from '../../stores';
import { getDisplayStatus } from '../../stores/choreStore';
import type { DisplayStatus } from '../../stores/choreStore';
import type { ChoreInstance } from '../../types';

function formatDueTime(dueTime: string): string {
  if (!dueTime) return '';
  try {
    return format(parseISO(`1970-01-01T${dueTime}:00`), 'h:mm a');
  } catch {
    return dueTime;
  }
}

interface StatusVisual {
  fill: string | null; // null means empty ring
  border: string;
  icon: React.ComponentProps<typeof Ionicons>['name'] | null;
  iconColor: string;
}

function statusVisual(status: DisplayStatus): StatusVisual {
  switch (status) {
    case 'approved':
      return {
        fill: Colors.success,
        border: Colors.success,
        icon: 'checkmark',
        iconColor: Colors.white,
      };
    case 'awaiting_approval':
      return {
        fill: Colors.info,
        border: Colors.info,
        icon: 'time-outline',
        iconColor: Colors.white,
      };
    case 'rejected':
      return { fill: null, border: Colors.warning, icon: 'close', iconColor: Colors.warning };
    case 'overdue':
      return { fill: null, border: Colors.error, icon: 'alert', iconColor: Colors.error };
    case 'pending_request':
      return {
        fill: null,
        border: Colors.secondary,
        icon: 'hand-left-outline',
        iconColor: Colors.secondary,
      };
    case 'upcoming':
    case 'incomplete':
    default:
      return { fill: null, border: Colors.border, icon: null, iconColor: Colors.textTertiary };
  }
}

interface ChoreCardProps {
  instance: ChoreInstance;
  onPress?: () => void;
  showAssignee?: boolean;
}

export const ChoreCard: React.FC<ChoreCardProps> = ({
  instance,
  onPress,
  showAssignee = false,
}) => {
  const profiles = useProfileStore(s => s.profiles);
  const assignee = showAssignee ? profiles.find(p => p.id === instance.assignedTo) : null;

  const displayStatus = getDisplayStatus(instance);
  const sv = statusVisual(displayStatus);
  const done = instance.status === 'approved';

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && onPress ? styles.pressed : undefined]}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={instance.choreName}
    >
      <View
        style={[
          styles.statusCircle,
          { borderColor: sv.border, backgroundColor: sv.fill ?? 'transparent' },
        ]}
      >
        {sv.icon && <Ionicons name={sv.icon} size={14} color={sv.iconColor} />}
      </View>

      <EmojiIcon
        emoji={instance.icon || '📋'}
        size="sm"
        containerBg={Colors.emojiTintNeutral}
        containerRadius="md"
      />

      <View style={styles.info}>
        <Text
          variant="body"
          weight="semiBold"
          color={done ? Colors.textTertiary : Colors.textPrimary}
          style={done ? styles.struck : undefined}
          numberOfLines={1}
        >
          {instance.choreName}
        </Text>
        <Text variant="bodySmall" color={Colors.textSecondary} numberOfLines={1}>
          {formatDueTime(instance.dueTime)} · {instance.room}
        </Text>
      </View>

      {assignee && (
        <Avatar
          name={assignee.name}
          imageUrl={assignee.avatarUrl}
          size="xs"
          backgroundColor={assignee.avatarColor ?? undefined}
        />
      )}

      <Chip variant="success" size="sm" label={`+${instance.rewardPoints}`} />
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  pressed: {
    opacity: 0.8,
  },
  statusCircle: {
    width: 22,
    height: 22,
    borderRadius: BorderRadius.circle,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
    minWidth: 0,
  },
  struck: {
    textDecorationLine: 'line-through',
  },
});
