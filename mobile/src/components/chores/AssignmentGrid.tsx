import React, { useState, useCallback } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { Avatar } from '../ui';
import { EffortDots } from './EffortDots';
import type { Chore, Profile } from '../../types';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------
export type AssignmentState = 'assigned' | 'new' | 'removed' | 'unselected';

export interface AssignmentGridProps {
  chores: Chore[];
  profiles: Profile[];
  onToggleAssignment: (choreId: string, profileId: string) => void;
  showTimesAssigned?: boolean; // for Request Only tab
  onExpandChore?: (choreId: string) => void;
  originalAssignments?: Record<string, string[]>; // choreId -> original profileIds
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const CHORE_COL_WIDTH = 160;
const CELL_SIZE = 64;
const AVATAR_HEADER_HEIGHT = 80;

// ---------------------------------------------------------------------------
// Helper: determine assignment type icon
// ---------------------------------------------------------------------------
function getAssignmentTypeIcon(chore: Chore): 'person-outline' | 'people-outline' | 'sync-outline' {
  const count = chore.assignments.length;
  if (count <= 1) return 'person-outline';
  // If all have same rotationOrder === 0 => same schedule (people), otherwise rotating
  const allSameOrder = chore.assignments.every(a => a.rotationOrder === 0);
  if (allSameOrder) return 'people-outline';
  return 'sync-outline';
}

// ---------------------------------------------------------------------------
// Schedule summary helper
// ---------------------------------------------------------------------------
function getScheduleSummary(chore: Chore): string {
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  switch (chore.scheduleType) {
    case 'recurring': {
      if (chore.recurrencePattern === 'daily') {
        return chore.recurrenceInterval === 1
          ? 'Every day'
          : `Every ${chore.recurrenceInterval} days`;
      }
      if (chore.recurrencePattern === 'weekly' || chore.recurrencePattern === 'bi_weekly') {
        const days = chore.recurrenceDays.map(d => WEEKDAYS[d]).join(', ');
        const prefix = chore.recurrencePattern === 'bi_weekly' ? 'Bi-weekly' : 'Weekly';
        return `${prefix}: ${days || 'No days set'}`;
      }
      if (chore.recurrencePattern === 'monthly') {
        const days = chore.monthlyDays ?? [1];
        const fmt = (d: number) => {
          const s =
            d === 1 || d === 21
              ? 'st'
              : d === 2 || d === 22
                ? 'nd'
                : d === 3 || d === 23
                  ? 'rd'
                  : 'th';
          return `${d}${s}`;
        };
        return `Monthly: ${days.map(fmt).join(', ')} of every month`;
      }
      if (chore.recurrencePattern === 'custom') {
        if (chore.monthlyRules.length > 0) {
          const ORDINALS = ['1st', '2nd', '3rd', '4th'];
          const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
          const rule = chore.monthlyRules[0];
          return `Custom: ${ORDINALS[rule.ordinal - 1]} ${DAYS[rule.dayOfWeek]}`;
        }
        return 'Custom';
      }
      return 'Recurring';
    }
    case 'on_request':
      return 'On-Request';
    default:
      return '';
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export const AssignmentGrid: React.FC<AssignmentGridProps> = ({
  chores,
  profiles,
  onToggleAssignment,
  showTimesAssigned = false,
  onExpandChore,
  originalAssignments,
}) => {
  const [expandedChoreId, setExpandedChoreId] = useState<string | null>(null);

  const handleExpandToggle = useCallback(
    (choreId: string) => {
      setExpandedChoreId(prev => (prev === choreId ? null : choreId));
      onExpandChore?.(choreId);
    },
    [onExpandChore]
  );

  const isAssigned = useCallback((chore: Chore, profileId: string): boolean => {
    return chore.assignments.some(a => a.profileId === profileId);
  }, []);

  const getTimesAssigned = useCallback((chore: Chore, profileId: string): number => {
    const assignment = chore.assignments.find(a => a.profileId === profileId);
    return assignment?.timesAssigned ?? 0;
  }, []);

  const getAssignmentState = useCallback(
    (chore: Chore, profileId: string): AssignmentState => {
      if (!originalAssignments) {
        return isAssigned(chore, profileId) ? 'assigned' : 'unselected';
      }
      const originals = originalAssignments[chore.id] ?? [];
      const wasOriginal = originals.includes(profileId);
      const currentlyAssigned = isAssigned(chore, profileId);

      if (wasOriginal && currentlyAssigned) return 'assigned';
      if (!wasOriginal && currentlyAssigned) return 'new';
      if (wasOriginal && !currentlyAssigned) return 'removed';
      return 'unselected';
    },
    [originalAssignments, isAssigned]
  );

  if (chores.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="grid-outline" size={48} color={Colors.textTertiary} />
        <Text style={styles.emptyText}>No chores to display</Text>
      </View>
    );
  }

  // ---- Render helpers -------------------------------------------------------

  const renderHeaderRow = () => (
    <View style={styles.headerRow}>
      {/* Empty corner cell */}
      <View style={styles.cornerCell}>
        <Text style={styles.cornerText}>Chore</Text>
      </View>
      {/* Profile avatar headers */}
      {profiles.map(profile => (
        <View key={profile.id} style={styles.avatarHeaderCell}>
          <Avatar
            name={profile.name}
            size="sm"
            backgroundColor={profile.avatarColor}
            imageUrl={profile.avatarUrl}
          />
          <Text style={styles.profileName} numberOfLines={1}>
            {profile.name}
          </Text>
        </View>
      ))}
    </View>
  );

  const renderGridCell = (chore: Chore, profile: Profile) => {
    const assigned = isAssigned(chore, profile.id);
    const times = getTimesAssigned(chore, profile.id);

    if (showTimesAssigned) {
      return (
        <Pressable
          key={`${chore.id}-${profile.id}`}
          onPress={() => onToggleAssignment(chore.id, profile.id)}
          style={({ pressed }) => [styles.gridCell, pressed && styles.gridCellPressed]}
          accessibilityLabel={`${chore.name} assigned to ${profile.name}: ${times} times`}
        >
          <View style={[styles.countBadge, times > 0 && styles.countBadgeActive]}>
            <Text style={[styles.countText, times > 0 && styles.countTextActive]}>{times}</Text>
          </View>
        </Pressable>
      );
    }

    const state = getAssignmentState(chore, profile.id);
    const stateStyleMap: Record<AssignmentState, ViewStyle | undefined> = {
      assigned: styles.checkCircleAssigned,
      new: styles.checkCircleNew,
      removed: styles.checkCircleRemoved,
      unselected: undefined,
    };
    const stateLabelMap: Record<AssignmentState, string> = {
      assigned: 'Assigned',
      new: 'New',
      removed: 'Will Remove',
      unselected: '',
    };
    const showLabel = originalAssignments && state !== 'unselected';

    return (
      <Pressable
        key={`${chore.id}-${profile.id}`}
        onPress={() => onToggleAssignment(chore.id, profile.id)}
        style={({ pressed }) => [styles.gridCell, pressed && styles.gridCellPressed]}
        accessibilityLabel={`${assigned ? 'Unassign' : 'Assign'} ${chore.name} ${assigned ? 'from' : 'to'} ${profile.name}`}
      >
        <View style={[styles.checkCircle, stateStyleMap[state]]}>
          {state === 'assigned' && <Ionicons name="checkmark" size={18} color={Colors.white} />}
          {state === 'new' && <Ionicons name="add" size={18} color={Colors.primary} />}
          {state === 'removed' && <Ionicons name="remove" size={18} color={Colors.error} />}
        </View>
        {showLabel && <Text style={styles.assignStateLabel}>{stateLabelMap[state]}</Text>}
      </Pressable>
    );
  };

  const renderExpandedDetail = (chore: Chore) => (
    <View style={styles.expandedDetail}>
      {chore.description ? (
        <Text style={styles.expandedDescription}>{chore.description}</Text>
      ) : (
        <Text style={styles.expandedDescriptionEmpty}>No description</Text>
      )}
      <View style={styles.expandedMeta}>
        <View style={styles.expandedMetaItem}>
          <Text style={styles.expandedMetaLabel}>Points</Text>
          <Text style={styles.expandedMetaValue}>{chore.rewardPoints}</Text>
        </View>
        <View style={styles.expandedMetaItem}>
          <Text style={styles.expandedMetaLabel}>Effort</Text>
          <EffortDots level={chore.effortLevel} size={8} />
        </View>
        <View style={styles.expandedMetaItem}>
          <Text style={styles.expandedMetaLabel}>Schedule</Text>
          <Text style={styles.expandedMetaValue} numberOfLines={2}>
            {getScheduleSummary(chore)}
          </Text>
        </View>
      </View>
    </View>
  );

  const renderChoreRow = (chore: Chore) => {
    const isExpanded = expandedChoreId === chore.id;
    const assignmentIcon = getAssignmentTypeIcon(chore);

    return (
      <View key={chore.id}>
        <View style={styles.choreRow}>
          {/* Chore name column (pinned left) */}
          <View style={styles.choreNameCell}>
            <View style={styles.choreNameContent}>
              <Ionicons name={assignmentIcon} size={16} color={Colors.textTertiary} />
              <Text style={styles.choreName} numberOfLines={2}>
                {chore.name}
              </Text>
            </View>
            <Pressable
              onPress={() => handleExpandToggle(chore.id)}
              style={styles.expandButton}
              hitSlop={8}
              accessibilityLabel={`${isExpanded ? 'Collapse' : 'Expand'} ${chore.name} details`}
            >
              <Ionicons
                name={isExpanded ? 'chevron-up' : 'ellipsis-horizontal'}
                size={18}
                color={Colors.textSecondary}
              />
            </Pressable>
          </View>

          {/* Grid cells for each profile */}
          {profiles.map(profile => renderGridCell(chore, profile))}
        </View>

        {/* Expanded detail row */}
        {isExpanded && renderExpandedDetail(chore)}
      </View>
    );
  };

  // ---- Main render ----------------------------------------------------------

  return (
    <View style={styles.container}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false}>
        <View>
          {renderHeaderRow()}
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.gridContent}
          >
            {chores.map(renderChoreRow)}
          </ScrollView>
        </View>
      </ScrollView>
    </View>
  );
};

// ===========================================================================
// Styles
// ===========================================================================
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
    ...Shadows.sm,
  } as ViewStyle,

  // -- Empty state -----------------------------------------------------------
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xl,
    gap: Spacing.sm,
  },
  emptyText: {
    ...Typography.body,
    color: Colors.textTertiary,
  },

  // -- Header row (profile avatars) ------------------------------------------
  headerRow: {
    flexDirection: 'row',
    height: AVATAR_HEADER_HEIGHT,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.surfaceSecondary,
  },
  cornerCell: {
    width: CHORE_COL_WIDTH,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
    borderRightWidth: 1,
    borderRightColor: Colors.border,
  },
  cornerText: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textSecondary,
  },
  avatarHeaderCell: {
    width: CELL_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.xs,
  },
  profileName: {
    ...Typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
    maxWidth: CELL_SIZE - 8,
  },

  // -- Grid body -------------------------------------------------------------
  gridContent: {
    paddingBottom: Spacing.xs,
  },

  // -- Chore row -------------------------------------------------------------
  choreRow: {
    flexDirection: 'row',
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  choreNameCell: {
    width: CHORE_COL_WIDTH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRightWidth: 1,
    borderRightColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  choreNameContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: 4,
  },
  choreName: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.textPrimary,
    flex: 1,
  },
  expandButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // -- Grid cells ------------------------------------------------------------
  gridCell: {
    width: CELL_SIZE,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridCellPressed: {
    backgroundColor: Colors.surfaceSecondary,
  },

  // -- Check circle (assigned toggle) ----------------------------------------
  checkCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  checkCircleActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  checkCircleAssigned: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  checkCircleNew: {
    backgroundColor: Colors.surface,
    borderColor: Colors.primary,
    borderStyle: 'dashed' as const,
  },
  checkCircleRemoved: {
    backgroundColor: Colors.errorLight,
    borderColor: Colors.error,
    opacity: 0.6,
  },
  assignStateLabel: {
    ...Typography.caption,
    fontSize: 8,
    color: Colors.textTertiary,
    marginTop: 2,
  },

  // -- Count badge (Request Only tab) ----------------------------------------
  countBadge: {
    minWidth: 32,
    height: 28,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  countBadgeActive: {
    backgroundColor: `${Colors.primary}20`,
  },
  countText: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textTertiary,
  },
  countTextActive: {
    color: Colors.primary,
  },

  // -- Expanded detail -------------------------------------------------------
  expandedDetail: {
    backgroundColor: Colors.surfaceSecondary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
    gap: Spacing.xs,
  },
  expandedDescription: {
    ...Typography.bodySmall,
    color: Colors.textPrimary,
  },
  expandedDescriptionEmpty: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
    fontStyle: 'italic',
  },
  expandedMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  expandedMetaItem: {
    gap: 2,
  },
  expandedMetaLabel: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  expandedMetaValue: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
});
