import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { Avatar } from '../ui/Avatar';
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
  // PERF-2: receives the card's instance so parents can pass ONE stable
  // handler to every card instead of a fresh per-card closure (which
  // defeated React.memo). Zero-arg callbacks remain assignable.
  onPress?: (instance: ChoreInstance) => void;
  showAssignee?: boolean;
}

// PERF-2: memoized — a store write that replaces one instance object
// re-renders only that card. Time-derived status (the overdue flip) still
// recomputes whenever the instance object is replaced, which loadFromApi
// does for every instance on each focus reload.
const ChoreCardInner: React.FC<ChoreCardProps> = ({ instance, onPress, showAssignee = false }) => {
  // PERF-2: narrowed subscription — previously every card subscribed to the
  // whole profiles array, so any profile change (e.g. a points-balance
  // update) re-rendered every card on screen. Selecting the assignee object
  // re-renders this card only when THAT profile's object is replaced.
  const assignee = useProfileStore(s =>
    showAssignee ? (s.profiles.find(p => p.id === instance.assignedTo) ?? null) : null
  );

  const displayStatus = getDisplayStatus(instance);
  const sv = statusVisual(displayStatus);
  const done = instance.status === 'approved';

  return (
    <Pressable
      onPress={onPress ? () => onPress(instance) : undefined}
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
          Due by {formatDueTime(instance.dueTime)} · {instance.room}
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
    </Pressable>
  );
};

export const ChoreCard = React.memo(ChoreCardInner);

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
