import React, { useState, useCallback } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, Modal as RNModal } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { useChoreStore, useProfileStore, useCalendarStore } from '../../stores';
import { getDisplayStatus, type DisplayStatus } from '../../stores/choreStore';
import { EffortDots, ChoreStatusBadge } from '../chores';
import type { ChoreInstance } from '../../types';

const PROFILE_COLORS: Record<string, string> = {
  'p-001': '#ec4899',
  'p-002': '#2563EB',
  'p-003': '#f59e0b',
  'p-004': '#22c55e',
};

// ---------------------------------------------------------------------------
// Status circle color mapping
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Action options builder
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// DayDetailPanel
// ---------------------------------------------------------------------------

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
  const actionOptions = actionSheetInstance ? getActionsForStatus(displayStatus) : [];

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.dateHeading}>{formattedDate}</Text>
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
          <Text style={styles.emptyText}>No chores scheduled for this day</Text>
        </View>
      ) : (
        <ScrollView style={styles.list} showsVerticalScrollIndicator={false} nestedScrollEnabled>
          {instances.map(instance => {
            const profile = getProfile(instance.assignedTo);
            const profileColor = PROFILE_COLORS[instance.assignedTo] || Colors.textTertiary;
            const instDisplayStatus = getDisplayStatus(instance);
            const circleStyle = getStatusCircleStyle(instDisplayStatus);

            return (
              <Pressable
                key={instance.id}
                style={[styles.choreRow, { borderLeftColor: profileColor }]}
                onPress={() => handleChorePress(instance)}
                accessibilityRole="button"
                accessibilityLabel={`${instance.choreName}, ${instance.status}`}
              >
                {/* Status circle indicator */}
                <View style={styles.statusCircleCol}>
                  <View
                    style={[
                      styles.statusCircle,
                      { borderColor: circleStyle.borderColor },
                      circleStyle.filled && { backgroundColor: circleStyle.backgroundColor },
                    ]}
                  />
                </View>
                <View style={styles.choreTimeCol}>
                  <Text style={styles.choreTime}>{formatTime(instance.dueTime)}</Text>
                </View>
                <View style={styles.choreInfoCol}>
                  <Text style={styles.choreName} numberOfLines={1}>
                    {instance.choreName}
                  </Text>
                  <View style={styles.choreMetaRow}>
                    <ChoreStatusBadge status={instance.status} />
                    <EffortDots level={instance.effortLevel} size={6} />
                    <Text style={styles.pointsText}>{instance.rewardPoints} pts</Text>
                  </View>
                </View>
                <View style={styles.avatarCol}>
                  <View style={[styles.miniAvatar, { backgroundColor: profileColor }]}>
                    <Text style={styles.miniAvatarText}>
                      {(profile?.name || '?').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {/* Action Sheet Modal */}
      <RNModal
        visible={actionSheetInstance !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setActionSheetInstance(null)}
        statusBarTranslucent
      >
        <Pressable style={styles.modalOverlay} onPress={() => setActionSheetInstance(null)}>
          <View style={styles.actionSheet} onStartShouldSetResponder={() => true}>
            {actionSheetInstance && (
              <Text style={styles.actionSheetTitle} numberOfLines={1}>
                {actionSheetInstance.icon ? `${actionSheetInstance.icon} ` : ''}
                {actionSheetInstance.choreName}
              </Text>
            )}
            {actionOptions.map(option => (
              <Pressable
                key={option.action}
                style={styles.actionOption}
                onPress={() => handleAction(option.action)}
                accessibilityRole="button"
              >
                <Ionicons name={option.icon} size={20} color={option.color ?? Colors.textPrimary} />
                <Text
                  style={[
                    styles.actionOptionText,
                    option.color ? { color: option.color } : undefined,
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            ))}
            <View style={styles.actionDivider} />
            <Pressable
              style={styles.actionOption}
              onPress={() => handleAction('cancel')}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </RNModal>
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
    ...Typography.h4,
    color: Colors.textPrimary,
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
  emptyText: {
    ...Typography.body,
    color: Colors.textTertiary,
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
    borderLeftWidth: 3,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    marginBottom: Spacing.xs,
    minHeight: 56,
  },
  statusCircleCol: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  statusCircle: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  choreTimeCol: {
    width: 58,
    marginRight: 4,
  },
  choreTime: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  choreInfoCol: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  choreName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  choreMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  pointsText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  avatarCol: {
    marginLeft: Spacing.xs,
  },
  miniAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniAvatarText: {
    color: Colors.white,
    fontSize: 12,
    fontFamily: Typography.fontFamily.bold,
  },

  // Action Sheet Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  actionSheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xl,
    paddingHorizontal: Spacing.md,
  },
  actionSheetTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  actionOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    minHeight: 48,
  },
  actionOptionText: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
  actionDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: Spacing.xs,
  },
  cancelText: {
    ...Typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    flex: 1,
  },
});
