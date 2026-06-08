import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Colors, BorderRadius } from '../../constants';
import { CachedImage, Text } from '../ui';

/**
 * Compact day cell for the month-view calendar.
 *
 * Phase 3 hotfix 8 Item 2 (Option B) — Avatar cluster + overflow chip +
 * total count below the date number, replacing the colored-dot row.
 *
 * Phase 3 hotfix 9 Item 11 — Today / Selected indicators refactored
 * from cell-level borders to inner circles around the date number,
 * mirroring the iOS Calendar app:
 *   - Today: filled primary circle with white text
 *   - Selected (different day): outlined primaryDark circle
 *   - Today === Selected: filled today circle wins (today is implicitly
 *     selected when the user opens the calendar)
 *   - Different days: both indicators visible simultaneously on their
 *     respective cells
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

  // Today's filled circle wins when today === selected (don't double up).
  // Selected outline only shows on days that aren't also today.
  const showTodayCircle = isToday;
  const showSelectedCircle = isSelected && !isToday;

  const dateColor = isToday
    ? Colors.white
    : isSelected
      ? Colors.primaryDark
      : !isCurrentMonth
        ? Colors.textTertiary
        : Colors.textPrimary;

  const dateWeight: 'medium' | 'bold' = isToday || isSelected ? 'bold' : 'medium';

  return (
    <Pressable
      onPress={onPress}
      style={styles.cell}
      accessibilityRole="button"
      accessibilityLabel={`Day ${date}${isToday ? ', today' : ''}${isSelected ? ', selected' : ''}${totalCount > 0 ? `, ${totalCount} chores` : ''}`}
    >
      <View
        style={[
          styles.dateCircle,
          showTodayCircle && styles.dateCircleToday,
          showSelectedCircle && styles.dateCircleSelected,
        ]}
      >
        <Text variant="bodySmall" weight={dateWeight} color={dateColor}>
          {date}
        </Text>
      </View>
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
                  <CachedImage source={{ uri: a.avatarUrl }} style={styles.miniAvatarImage} />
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
          {/* Phase 3 hotfix 9 Item 10: hide the total-count number when
              there's only 1 chore — a single avatar already conveys "1
              chore for this kid". Multi-chore days still show the count
              because the avatars don't disambiguate quantity. */}
          {totalCount > 1 ? <Text style={styles.totalCount}>{totalCount}</Text> : null}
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
// Phase 3 hotfix 9 Item 10: smaller avatars (was 14) so the cluster
// doesn't crowd the today indicator on small-screen iPhones.
const MINI_AVATAR_SIZE = 12;
const DATE_CIRCLE_SIZE = 28;

const styles = StyleSheet.create({
  cell: {
    flex: 1,
    minHeight: CELL_MIN_HEIGHT,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 2,
    paddingBottom: 2,
    borderRadius: BorderRadius.sm,
  },
  // Inner circle around the date number; sized so the today + selected
  // states have an obvious, easy-to-distinguish marker.
  dateCircle: {
    width: DATE_CIRCLE_SIZE,
    height: DATE_CIRCLE_SIZE,
    borderRadius: DATE_CIRCLE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCircleToday: {
    backgroundColor: Colors.primary,
  },
  dateCircleSelected: {
    borderWidth: 1.5,
    borderColor: Colors.primaryDark,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    gap: 3,
    minHeight: MINI_AVATAR_SIZE,
  },
  summaryRowEmpty: {
    marginTop: 2,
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
    marginLeft: -3,
  },
  miniAvatarImage: {
    width: MINI_AVATAR_SIZE - 2,
    height: MINI_AVATAR_SIZE - 2,
    borderRadius: (MINI_AVATAR_SIZE - 2) / 2,
  },
  miniAvatarInitial: {
    fontSize: 7,
    lineHeight: 9,
    fontFamily: 'Nunito_700Bold',
    color: Colors.white,
  },
  overflowChip: {
    backgroundColor: Colors.surfaceSecondary,
  },
  overflowChipText: {
    fontSize: 7,
    lineHeight: 9,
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
