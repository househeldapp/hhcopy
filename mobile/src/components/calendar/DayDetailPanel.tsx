import React, { useState, useCallback } from 'react';
import { View, Pressable, StyleSheet, ScrollView, useWindowDimensions } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { Colors, Spacing, BorderRadius, Shadows, Layout } from '../../constants';
import { useChoreStore, useProfileStore, useCalendarStore } from '../../stores';
import { getDisplayStatus, type DisplayStatus } from '../../stores/choreStore';
import { EffortDots, ChoreStatusBadge, getChoreStatusColor } from '../chores';
import { PortalSafeModal, Text } from '../ui';
import type { ChoreInstance } from '../../types';

// Fixed-width columns of a chore row (status dot, time, avatar). Their sum is what
// the chore's text column loses to them; see `compactRows` below.
const ROW_BORDER_WIDTH = 3;
const STATUS_COL_WIDTH = 24;
const TIME_COL_WIDTH = 58;
const COL_GAP = 4;
const MINI_AVATAR_SIZE = 28;
const ROW_FIXED_WIDTH =
  ROW_BORDER_WIDTH +
  2 * Spacing.xs + // row padding
  STATUS_COL_WIDTH +
  COL_GAP +
  TIME_COL_WIDTH +
  COL_GAP +
  Spacing.sm + // text column's right margin
  Spacing.xs + // avatar column's left margin
  MINI_AVATAR_SIZE;

function getStatusCircleStyle(displayStatus: DisplayStatus): {
  backgroundColor?: string;
  borderColor: string;
  filled: boolean;
} {
  switch (displayStatus) {
    case 'overdue':
      return { backgroundColor: Colors.error, borderColor: Colors.error, filled: true };
    case 'awaiting_approval':
      return { backgroundColor: Colors.info, borderColor: Colors.info, filled: true };
    case 'approved':
      return { backgroundColor: Colors.success, borderColor: Colors.success, filled: true };
    case 'rejected':
      return { backgroundColor: Colors.warning, borderColor: Colors.warning, filled: true };
    case 'incomplete':
    case 'upcoming':
    default:
      return { borderColor: Colors.border, filled: false };
  }
}

interface ActionOption {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  action: 'view' | 'complete' | 'markIncomplete' | 'cancel';
  color?: string;
}

function getActionsForStatus(displayStatus: DisplayStatus): ActionOption[] {
  switch (displayStatus) {
    case 'incomplete':
    case 'overdue':
      return [
        { label: 'View Chore Details', icon: 'eye-outline', action: 'view' },
        {
          label: 'Mark as Complete',
          icon: 'checkmark-circle-outline',
          action: 'complete',
          color: Colors.success,
        },
      ];
    case 'awaiting_approval':
      return [
        { label: 'View Chore Details', icon: 'eye-outline', action: 'view' },
        {
          label: 'Mark as Incomplete',
          icon: 'arrow-undo-outline',
          action: 'markIncomplete',
          color: Colors.warning,
        },
      ];
    case 'approved':
      return [
        { label: 'View Chore Details', icon: 'eye-outline', action: 'view' },
        {
          label: 'Mark as Incomplete',
          icon: 'arrow-undo-outline',
          action: 'markIncomplete',
          color: Colors.warning,
        },
      ];
    case 'rejected':
      return [
        { label: 'View Chore Details', icon: 'eye-outline', action: 'view' },
        {
          label: 'Mark as Complete',
          icon: 'checkmark-circle-outline',
          action: 'complete',
          color: Colors.success,
        },
      ];
    default:
      return [{ label: 'View Chore Details', icon: 'eye-outline', action: 'view' }];
  }
}

interface DayDetailPanelProps {
  dateString: string;
  onClose?: () => void;
}

export const DayDetailPanel: React.FC<DayDetailPanelProps> = ({ dateString, onClose }) => {
  const router = useRouter();
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);
  const completeChore = useChoreStore(s => s.completeChore);
  const markIncomplete = useChoreStore(s => s.markIncomplete);
  const selectedProfileIds = useCalendarStore(s => s.selectedProfileIds);
  const profiles = useProfileStore(s => s.profiles);
  const activeProfile = useProfileStore(s => s.activeProfile);
  const allInstances = getInstancesForDate(dateString);
  const instances =
    selectedProfileIds.length > 0
      ? allInstances.filter(ci => selectedProfileIds.includes(ci.assignedTo))
      : allInstances;

  const [actionSheetInstance, setActionSheetInstance] = useState<ChoreInstance | null>(null);

  const dateObj = parseISO(dateString);
  const formattedDate = format(dateObj, 'EEEE, MMMM d, yyyy');

  const getProfile = (profileId: string) => profiles.find(p => p.id === profileId);

  const formatTime = (time: string) => {
    const [h, m] = time.split(':');
    const hour = parseInt(h, 10);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const display = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
    return `${display}:${m} ${ampm}`;
  };

  const handleChorePress = useCallback((instance: ChoreInstance) => {
    setActionSheetInstance(instance);
  }, []);

  const handleAction = useCallback(
    (action: ActionOption['action']) => {
      if (!actionSheetInstance) return;
      const inst = actionSheetInstance;
      setActionSheetInstance(null);

      switch (action) {
        case 'view':
          router.push(`/(app)/chores/${inst.id}` as Href);
          break;
        case 'complete':
          completeChore(inst.id, {}, []);
          break;
        case 'markIncomplete':
          markIncomplete(inst.id);
          break;
        case 'cancel':
          break;
      }
    },
    [actionSheetInstance, router, completeChore, markIncomplete]
  );

  const displayStatus = actionSheetInstance ? getDisplayStatus(actionSheetInstance) : 'incomplete';
  // Sweep S-21: a kid sees siblings' chores here but may only act on their
  // own. The server refuses the rest; this keeps it to "View Chore Details".
  const isOthersAsKid =
    !!actionSheetInstance &&
    activeProfile?.role === 'member' &&
    actionSheetInstance.assignedTo !== activeProfile.id;
  const actionOptions = actionSheetInstance
    ? getActionsForStatus(displayStatus).filter(o => !isOthersAsKid || o.action === 'view')
    : [];
  const actionSheetTitle = actionSheetInstance
    ? `${actionSheetInstance.icon ? `${actionSheetInstance.icon} ` : ''}${actionSheetInstance.choreName}`
    : undefined;

  // Narrow rows (a 320pt window, or large text): the fixed time column left the
  // chore's text a sliver and the status chip broke mid-word ("Incom / plete").
  // Then the time moves under the chore name and its column goes away. Rows on a
  // normal phone at default size keep the column (unchanged).
  const { fontScale } = useWindowDimensions();
  const [listWidth, setListWidth] = useState(0);
  const compactRows =
    listWidth > 0 &&
    listWidth - ROW_FIXED_WIDTH < Layout.minReadableTextWidth * Math.max(1, fontScale);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text variant="h4" style={styles.dateHeading}>
          {formattedDate}
        </Text>
        {onClose && (
          <Pressable
            onPress={onClose}
            style={styles.closeButton}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close panel"
          >
            <Ionicons name="close" size={20} color={Colors.textSecondary} />
          </Pressable>
        )}
      </View>

      {instances.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="calendar-outline" size={32} color={Colors.textTertiary} />
          <Text variant="body" color={Colors.textTertiary}>
            No chores scheduled for this day
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.list}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
          onLayout={e => setListWidth(e.nativeEvent.layout.width)}
        >
          {instances.map(instance => {
            const profile = getProfile(instance.assignedTo);
            const profileColor = profile?.avatarColor || Colors.textTertiary;
            const instDisplayStatus = getDisplayStatus(instance);
            const circleStyle = getStatusCircleStyle(instDisplayStatus);
            // Phase 2 quick-win #4: row border colour-codes the chore state,
            // not the assignee — matches CalendarWeek + CalendarDay. The
            // mini-avatar at the right still uses the assignee's colour.
            const stateColor = getChoreStatusColor(instDisplayStatus);

            return (
              <Pressable
                key={instance.id}
                style={[styles.choreRow, { borderLeftColor: stateColor }]}
                onPress={() => handleChorePress(instance)}
                accessibilityRole="button"
                accessibilityLabel={`${instance.choreName}, ${instance.status}`}
              >
                <View style={styles.statusCircleCol}>
                  <View
                    style={[
                      styles.statusCircle,
                      { borderColor: circleStyle.borderColor },
                      circleStyle.filled && { backgroundColor: circleStyle.backgroundColor },
                    ]}
                  />
                </View>
                {!compactRows && (
                  <View style={styles.choreTimeCol}>
                    <Text variant="caption" color={Colors.textSecondary}>
                      {formatTime(instance.dueTime)}
                    </Text>
                  </View>
                )}
                <View style={styles.choreInfoCol}>
                  <Text variant="body" weight="semiBold" style={styles.choreName} numberOfLines={1}>
                    {instance.choreName}
                  </Text>
                  {compactRows && (
                    <Text variant="caption" color={Colors.textSecondary}>
                      {formatTime(instance.dueTime)}
                    </Text>
                  )}
                  <View style={styles.choreMetaRow}>
                    <ChoreStatusBadge status={instance.status} />
                    <EffortDots level={instance.effortLevel} size={6} />
                    <Text variant="caption" color={Colors.textSecondary}>
                      {instance.rewardPoints} pts
                    </Text>
                  </View>
                </View>
                <View style={styles.avatarCol}>
                  <View style={[styles.miniAvatar, { backgroundColor: profileColor }]}>
                    <Text variant="caption" weight="bold" color={Colors.white}>
                      {(profile?.name || '?').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <PortalSafeModal
        visible={actionSheetInstance !== null}
        animationType="slide"
        onRequestClose={() => setActionSheetInstance(null)}
      >
        <View style={styles.actionSheetOverlay}>
          <View style={styles.actionSheet}>
            <View style={styles.actionSheetHeader}>
              <Text variant="h4" style={styles.actionSheetTitle} numberOfLines={1}>
                {actionSheetTitle}
              </Text>
              <Pressable
                onPress={() => setActionSheetInstance(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>
            {actionOptions.map(option => (
              <Pressable
                key={option.action}
                style={styles.actionOption}
                onPress={() => handleAction(option.action)}
                accessibilityRole="button"
              >
                <Ionicons name={option.icon} size={20} color={option.color ?? Colors.textPrimary} />
                <Text variant="body" color={option.color ?? Colors.textPrimary}>
                  {option.label}
                </Text>
              </Pressable>
            ))}
            <View style={styles.actionDivider} />
            <Pressable
              style={styles.cancelOption}
              onPress={() => handleAction('cancel')}
              accessibilityRole="button"
            >
              <Text variant="body" color={Colors.textSecondary}>
                Cancel
              </Text>
            </Pressable>
          </View>
        </View>
      </PortalSafeModal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginTop: Spacing.sm,
    ...Shadows.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  dateHeading: {
    flex: 1,
  },
  closeButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: Spacing.lg,
    gap: Spacing.xs,
  },
  list: {
    maxHeight: 300,
  },
  choreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    paddingLeft: Spacing.xs,
    paddingRight: Spacing.xs,
    borderLeftWidth: ROW_BORDER_WIDTH,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    marginBottom: Spacing.xs,
    minHeight: 56,
  },
  statusCircleCol: {
    width: STATUS_COL_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: COL_GAP,
  },
  statusCircle: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  choreTimeCol: {
    width: TIME_COL_WIDTH,
    marginRight: COL_GAP,
  },
  choreInfoCol: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  choreName: {
    marginBottom: 2,
  },
  choreMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  avatarCol: {
    marginLeft: Spacing.xs,
  },
  miniAvatar: {
    width: MINI_AVATAR_SIZE,
    height: MINI_AVATAR_SIZE,
    borderRadius: BorderRadius.circle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    minHeight: 48,
  },
  actionDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: Spacing.xs,
  },
  cancelOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.sm,
    minHeight: 48,
  },
  // Action-sheet shell — bottom-sheet pattern, contained inside PortalSafeModal
  // for the desktop iPhone-frame web layout (per PR #69).
  actionSheetOverlay: {
    flex: 1,
    backgroundColor: Colors.modalBackdrop,
    justifyContent: 'flex-end',
  },
  actionSheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  actionSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.sm,
  },
  actionSheetTitle: {
    flex: 1,
    marginRight: Spacing.sm,
  },
});
