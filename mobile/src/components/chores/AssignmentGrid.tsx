import React, { useState, useCallback } from 'react';
import { View, ScrollView, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { Avatar, Text } from '../ui';
import { EffortDots } from './EffortDots';
import type { Chore, Profile } from '../../types';

export type AssignmentState = 'assigned' | 'new' | 'removed' | 'unselected';

export interface AssignmentGridProps {
  chores: Chore[];
  profiles: Profile[];
  onToggleAssignment: (choreId: string, profileId: string) => void;
  showTimesAssigned?: boolean;
  onExpandChore?: (choreId: string) => void;
  // Pending/saved separation — savedMap is the committed baseline, pendingMap
  // is what the user has staged but not yet applied. State derivation works
  // off these two; chore.assignments is only used for read-only metadata
  // (rotation icon, timesAssigned).
  savedMap?: Record<string, string[]>;
  pendingMap?: Record<string, string[]>;
}

const CHORE_COL_WIDTH = 160;
const CELL_SIZE = 64;
const AVATAR_HEADER_HEIGHT = 80;

function getAssignmentTypeIcon(chore: Chore): 'person-outline' | 'people-outline' | 'sync-outline' {
  const count = chore.assignments.length;
  if (count <= 1) return 'person-outline';
  const allSameOrder = chore.assignments.every(a => a.rotationOrder === 0);
  if (allSameOrder) return 'people-outline';
  return 'sync-outline';
}

function getScheduleSummary(chore: Chore): string {
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  switch (chore.scheduleType) {
    case 'recurring': {
      if (chore.recurrencePattern === 'daily') {
        return chore.recurrenceInterval === 1
          ? 'Every day'
          : `Every ${chore.recurrenceInterval} days`;
      }
      if (chore.recurrencePattern === 'weekly') {
        const days = chore.recurrenceDays.map(d => WEEKDAYS[d]).join(', ');
        const prefix =
          chore.recurrenceInterval > 1 ? `Every ${chore.recurrenceInterval} weeks` : 'Weekly';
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

export const AssignmentGrid: React.FC<AssignmentGridProps> = ({
  chores,
  profiles,
  onToggleAssignment,
  showTimesAssigned = false,
  onExpandChore,
  savedMap,
  pendingMap,
}) => {
  const [expandedChoreId, setExpandedChoreId] = useState<string | null>(null);

  const handleExpandToggle = useCallback(
    (choreId: string) => {
      setExpandedChoreId(prev => (prev === choreId ? null : choreId));
      onExpandChore?.(choreId);
    },
    [onExpandChore]
  );

  const getTimesAssigned = useCallback((chore: Chore, profileId: string): number => {
    const assignment = chore.assignments.find(a => a.profileId === profileId);
    return assignment?.timesAssigned ?? 0;
  }, []);

  const getAssignmentState = useCallback(
    (chore: Chore, profileId: string): AssignmentState => {
      // Fallback for legacy callers that don't pass the maps: derive from the
      // chore's saved assignments only (no pending/staged distinction).
      if (!savedMap || !pendingMap) {
        const assigned = chore.assignments.some(a => a.profileId === profileId);
        return assigned ? 'assigned' : 'unselected';
      }
      const wasSaved = (savedMap[chore.id] ?? []).includes(profileId);
      const isPending = (pendingMap[chore.id] ?? []).includes(profileId);

      if (wasSaved && isPending) return 'assigned';
      if (!wasSaved && isPending) return 'new';
      if (wasSaved && !isPending) return 'removed';
      return 'unselected';
    },
    [savedMap, pendingMap]
  );

  if (chores.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="grid-outline" size={48} color={Colors.textTertiary} />
        <Text variant="body" color={Colors.textTertiary}>
          No chores to display
        </Text>
      </View>
    );
  }

  const renderHeaderRow = () => (
    <View style={styles.headerRow}>
      <View style={styles.cornerCell}>
        <Text variant="bodySmall" weight="semiBold" color={Colors.textSecondary}>
          Chore
        </Text>
      </View>
      {profiles.map(profile => (
        <View key={profile.id} style={styles.avatarHeaderCell}>
          <Avatar
            name={profile.name}
            size="sm"
            backgroundColor={profile.avatarColor}
            imageUrl={profile.avatarUrl}
          />
          <Text
            variant="caption"
            color={Colors.textSecondary}
            style={styles.profileName}
            numberOfLines={1}
          >
            {profile.name}
          </Text>
        </View>
      ))}
    </View>
  );

  const renderGridCell = (chore: Chore, profile: Profile) => {
    const state = getAssignmentState(chore, profile.id);
    const assigned = state === 'assigned' || state === 'removed'; // i.e. saved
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
            <Text
              variant="bodySmall"
              weight="semiBold"
              color={times > 0 ? Colors.primary : Colors.textTertiary}
            >
              {times}
            </Text>
          </View>
        </Pressable>
      );
    }

    const stateStyleMap: Record<AssignmentState, ViewStyle | undefined> = {
      assigned: styles.checkCircleAssigned,
      new: styles.checkCircleNew,
      removed: styles.checkCircleRemoved,
      unselected: undefined,
    };
    const stateLabelMap: Record<AssignmentState, string> = {
      assigned: 'Assigned',
      new: 'To Add',
      removed: 'To Remove',
      unselected: '',
    };
    const showLabel = Boolean(savedMap && pendingMap) && state !== 'unselected';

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
        {showLabel && (
          <Text variant="caption" color={Colors.textTertiary} style={styles.assignStateLabel}>
            {stateLabelMap[state]}
          </Text>
        )}
      </Pressable>
    );
  };

  const renderExpandedDetail = (chore: Chore) => (
    <View style={styles.expandedDetail}>
      {/* QA-5 Item 5: full chore title — the grid row name is clamped to 2
          lines in the narrow name column, so long titles truncate. Show the
          complete name here when the row is expanded. */}
      <Text variant="bodySmall" weight="semiBold" style={styles.expandedTitle}>
        {chore.name}
      </Text>
      {chore.description ? (
        <Text variant="bodySmall">{chore.description}</Text>
      ) : (
        <Text
          variant="bodySmall"
          color={Colors.textTertiary}
          style={styles.expandedDescriptionEmpty}
        >
          No description
        </Text>
      )}
      <View style={styles.expandedMeta}>
        <View style={styles.expandedMetaItem}>
          <Text variant="caption" color={Colors.textTertiary}>
            Points
          </Text>
          <Text variant="bodySmall" weight="semiBold">
            {chore.rewardPoints}
          </Text>
        </View>
        <View style={styles.expandedMetaItem}>
          <Text variant="caption" color={Colors.textTertiary}>
            Effort
          </Text>
          <EffortDots level={chore.effortLevel} size={8} />
        </View>
        <View style={styles.expandedMetaItem}>
          <Text variant="caption" color={Colors.textTertiary}>
            Schedule
          </Text>
          <Text variant="bodySmall" weight="semiBold" numberOfLines={2}>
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
          <View style={styles.choreNameCell}>
            <View style={styles.choreNameContent}>
              <Ionicons name={assignmentIcon} size={16} color={Colors.textTertiary} />
              <Text variant="bodySmall" weight="medium" style={styles.choreName} numberOfLines={2}>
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

          {profiles.map(profile => renderGridCell(chore, profile))}
        </View>

        {isExpanded && renderExpandedDetail(chore)}
      </View>
    );
  };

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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
    ...Shadows.sm,
  } as ViewStyle,
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xl,
    gap: Spacing.sm,
  },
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
  avatarHeaderCell: {
    width: CELL_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.xs,
  },
  profileName: {
    textAlign: 'center',
    maxWidth: CELL_SIZE - 8,
  },
  gridContent: {
    paddingBottom: Spacing.xs,
  },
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
    flex: 1,
  },
  expandButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridCell: {
    width: CELL_SIZE,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridCellPressed: {
    backgroundColor: Colors.surfaceSecondary,
  },
  checkCircle: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.circle,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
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
    fontSize: 8,
    marginTop: 2,
  },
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
  expandedDetail: {
    backgroundColor: Colors.surfaceSecondary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
    gap: Spacing.xs,
  },
  expandedTitle: {
    color: Colors.textPrimary,
  },
  expandedDescriptionEmpty: {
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
});
