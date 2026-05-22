import React from 'react';
import { View, Image, Pressable, StyleSheet } from 'react-native';
import { Colors, BorderRadius } from '../../constants';
import { Text } from '../ui';

/**
 * Compact day cell for the month-view calendar (Phase 3 hotfix 8 Item 2,
 * Option B): replaces the "measles" colored-dot row with an avatar
 * cluster + overflow chip + total chore count.
 *
 * Up to 2 unique assignees show as 12x12 stacked mini-avatars; a "+N"
 * chip indicates how many more unique assignees have chores that day;
 * a small number to the right shows the total instance count regardless
 * of how many assignees that spans.
 */

export interface DateCellAssignee {
  id: string;
  name: string;
  color: string;
  avatarUrl?: string | null;
}

interface DateCellProps {
  date: number;
  isToday?: boolean;
  isSelected?: boolean;
  isCurrentMonth?: boolean;
  /**
   * Unique assignees with chores on this day, ordered however the parent
   * wants (typically by load on that day, but order isn't load-bearing).
   * First 2 render as mini-avatars; remainder collapses into the "+N"
   * chip.
   */
  assignees: DateCellAssignee[];
  /** Total instance count for the day (across all assignees). */
  totalCount: number;
  onPress: () => void;
}

const MAX_VISIBLE_AVATARS = 2;

function initial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : '?';
}

export const DateCell: React.FC<DateCellProps> = ({
  date,
  isToday = false,
  isSelected = false,
  isCurrentMonth = true,
  assignees,
  totalCount,
  onPress,
}) => {
  const visible = assignees.slice(0, MAX_VISIBLE_AVATARS);
  const overflow = Math.max(0, assignees.length - MAX_VISIBLE_AVATARS);

  const dateColor =
    isToday && isSelected
      ? Colors.white
      : isToday
        ? Colors.primary
        : isSelected
          ? Colors.primaryDark
          : !isCurrentMonth
            ? Colors.textTertiary
            : Colors.textPrimary;

  const dateWeight: 'medium' | 'bold' = isToday || isSelected ? 'bold' : 'medium';

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.cell,
        isSelected && styles.cellSelected,
        isToday && styles.cellToday,
        isToday && isSelected && styles.cellTodaySelected,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Day ${date}${isToday ? ', today' : ''}${isSelected ? ', selected' : ''}${totalCount > 0 ? `, ${totalCount} chores` : ''}`}
    >
      <Text variant="bodySmall" weight={dateWeight} color={dateColor}>
        {date}
      </Text>
      {totalCount > 0 ? (
        <View style={styles.summaryRow}>
          <View style={styles.avatarsRow}>
            {visible.map((a, idx) => (
              <View
                key={a.id}
                style={[
                  styles.miniAvatar,
                  { backgroundColor: a.color },
                  idx > 0 ? styles.miniAvatarOverlap : null,
                ]}
              >
                {a.avatarUrl ? (
                  <Image source={{ uri: a.avatarUrl }} style={styles.miniAvatarImage} />
                ) : (
                  <Text style={styles.miniAvatarInitial}>{initial(a.name)}</Text>
                )}
              </View>
            ))}
            {overflow > 0 ? (
              <View style={[styles.miniAvatar, styles.miniAvatarOverlap, styles.overflowChip]}>
                <Text style={styles.overflowChipText}>+{overflow}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.totalCount}>{totalCount}</Text>
        </View>
      ) : (
        // Reserve the row's vertical space so day cells stay equal height
        // whether or not chores are present. Prevents grid jitter when
        // navigating months.
        <View style={styles.summaryRowEmpty} />
      )}
    </Pressable>
  );
};

const CELL_MIN_HEIGHT = 52;
const MINI_AVATAR_SIZE = 14;

const styles = StyleSheet.create({
  cell: {
    flex: 1,
    minHeight: CELL_MIN_HEIGHT,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 4,
    paddingBottom: 2,
    borderRadius: BorderRadius.sm,
  },
  cellSelected: {
    backgroundColor: `${Colors.primaryDark}15`,
    borderWidth: 2,
    borderColor: Colors.primaryDark,
  },
  cellToday: {
    borderWidth: 2,
    borderColor: Colors.primary,
    backgroundColor: `${Colors.primary}0D`,
  },
  cellTodaySelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
    gap: 4,
    minHeight: MINI_AVATAR_SIZE,
  },
  summaryRowEmpty: {
    marginTop: 3,
    minHeight: MINI_AVATAR_SIZE,
  },
  avatarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  miniAvatar: {
    width: MINI_AVATAR_SIZE,
    height: MINI_AVATAR_SIZE,
    borderRadius: MINI_AVATAR_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.surface,
  },
  miniAvatarOverlap: {
    marginLeft: -4,
  },
  miniAvatarImage: {
    width: MINI_AVATAR_SIZE - 2,
    height: MINI_AVATAR_SIZE - 2,
    borderRadius: (MINI_AVATAR_SIZE - 2) / 2,
  },
  miniAvatarInitial: {
    fontSize: 8,
    lineHeight: 10,
    fontFamily: 'Nunito_700Bold',
    color: Colors.white,
  },
  overflowChip: {
    backgroundColor: Colors.surfaceSecondary,
  },
  overflowChipText: {
    fontSize: 8,
    lineHeight: 10,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
  },
  totalCount: {
    fontSize: 9,
    lineHeight: 11,
    fontFamily: 'Nunito_700Bold',
    color: Colors.textSecondary,
    marginLeft: 2,
  },
});
