import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  StatusBar,
  TextInput as RNTextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { Card, Button, Modal } from '../../../src/components/ui';
import { EffortDots, ChecklistView, PhotoCapture } from '../../../src/components/chores';
import { useChoreStore, useProfileStore, getDisplayStatus } from '../../../src/stores';
import type { ChoreStatus } from '../../../src/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Convert "HH:mm" (e.g. "18:00") to "h:mm a" (e.g. "6:00 PM"). */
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

/** Build a human-readable schedule description from the parent Chore. */
function getScheduleDescription(chore: {
  scheduleType: string;
  recurrencePattern: string | null;
  recurrenceInterval: number;
  recurrenceDays: number[];
  monthlyRules: { ordinal: number; dayOfWeek: number }[];
}): string {
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const ORDINALS = ['1st', '2nd', '3rd', '4th'];
  switch (chore.scheduleType) {
    case 'recurring': {
      if (chore.recurrencePattern === 'daily') {
        return chore.recurrenceInterval === 1
          ? 'Every day'
          : `Every ${chore.recurrenceInterval} days`;
      }
      if (chore.recurrencePattern === 'weekly' || chore.recurrencePattern === 'bi_weekly') {
        const days = chore.recurrenceDays.map(d => WEEKDAYS[d]).join(' & ');
        const prefix = chore.recurrencePattern === 'bi_weekly' ? 'Bi-weekly' : 'Every week';
        return `${prefix} on ${days || 'no days set'}`;
      }
      if (chore.recurrencePattern === 'monthly') {
        if (chore.monthlyRules.length > 0) {
          const rule = chore.monthlyRules[0];
          return `Monthly on ${ORDINALS[rule.ordinal - 1]} ${WEEKDAYS[rule.dayOfWeek]}`;
        }
        return 'Monthly';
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
// Banner config per status
// ---------------------------------------------------------------------------

interface BannerConfig {
  bg: string;
  label: string;
}

type DisplayStatusType = ChoreStatus | 'overdue';

function getBannerConfig(
  status: DisplayStatusType,
  xpAwarded: number,
  rejectionFeedback: string
): BannerConfig & { subLabel?: string } {
  switch (status) {
    case 'upcoming':
      return { bg: Colors.textTertiary, label: 'Upcoming' };
    case 'incomplete':
      return { bg: Colors.error, label: 'Incomplete — mark complete when done' };
    case 'overdue':
      return { bg: Colors.error, label: 'Overdue — complete this chore ASAP' };
    case 'awaiting_approval':
      return { bg: Colors.info, label: 'Pending approval' };
    case 'approved':
      return { bg: Colors.success, label: `Completed! +${xpAwarded} pts` };
    case 'rejected':
      return {
        bg: Colors.warning,
        label: 'Rejected — needs redo',
        subLabel: rejectionFeedback || undefined,
      };
    default:
      return { bg: Colors.textTertiary, label: '' };
  }
}

// ---------------------------------------------------------------------------
// Info Row component
// ---------------------------------------------------------------------------

const InfoRow: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: React.ReactNode;
}> = ({ icon, label, value }) => (
  <View style={infoStyles.row}>
    <View style={infoStyles.iconWrap}>
      <Ionicons name={icon} size={20} color={Colors.textSecondary} />
    </View>
    <Text style={infoStyles.label}>{label}</Text>
    <View style={infoStyles.valueWrap}>
      {typeof value === 'string' ? <Text style={infoStyles.value}>{value}</Text> : value}
    </View>
  </View>
);

const infoStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
  },
  iconWrap: {
    width: 28,
    alignItems: 'center',
  },
  label: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginLeft: Spacing.xs,
    flex: 1,
  },
  valueWrap: {
    flexShrink: 0,
    marginLeft: Spacing.xs,
  },
  value: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.medium,
  },
});

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function ChoreDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  // ---- Store selectors ----
  // Support both instance ID (e.g. from weekly calendar) and chore template ID (e.g. from chart)
  const instance = useChoreStore(
    s => s.choreInstances.find(ci => ci.id === id) ?? s.choreInstances.find(ci => ci.choreId === id)
  );
  const parentChore = useChoreStore(s =>
    instance ? s.chores.find(c => c.id === instance.choreId) : s.chores.find(c => c.id === id)
  );
  const completeChore = useChoreStore(s => s.completeChore);
  const unmarkChore = useChoreStore(s => s.unmarkChore);
  const redoChore = useChoreStore(s => s.redoChore);
  const approveChore = useChoreStore(s => s.approveChore);
  const rejectChore = useChoreStore(s => s.rejectChore);
  const toggleChecklistItem = useChoreStore(s => s.toggleChecklistItem);
  const addPhoto = useChoreStore(s => s.addPhoto);
  const removePhoto = useChoreStore(s => s.removePhoto);

  const activeProfile = useProfileStore(s => s.activeProfile);
  const profiles = useProfileStore(s => s.profiles);

  // ---- Local state ----
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [completionModalVisible, setCompletionModalVisible] = useState(false);
  const [rejectModalVisible, setRejectModalVisible] = useState(false);
  const [rejectFeedback, setRejectFeedback] = useState('');

  const isAdmin = activeProfile?.role === 'admin';

  // ---- Derived values ----
  const assigneeName = useMemo(() => {
    if (!instance) return '';
    const found = profiles.find(p => p.id === instance.assignedTo);
    return found?.name ?? 'Unassigned';
  }, [instance, profiles]);

  const hasChecklist = (instance?.checklist.length ?? 0) > 0;
  const requiresPhoto = instance?.requiresPhoto ?? false;
  const isComplex = hasChecklist || requiresPhoto;

  const allChecklistDone = useMemo(() => {
    if (!instance || instance.checklist.length === 0) return true;
    return instance.checklist.every(item => !!instance.checklistCompleted[item.id]);
  }, [instance]);

  const hasPhotos = (instance?.photos.length ?? 0) > 0;

  // Admin can complete any chore; members can only complete their own
  const canActOnChore = useMemo(() => {
    if (!instance || !activeProfile) return false;
    if (isAdmin) return true;
    return activeProfile.id === instance.assignedTo;
  }, [instance, activeProfile, isAdmin]);

  const canComplete = useMemo(() => {
    if (!instance || !canActOnChore) return false;
    if (hasChecklist && !allChecklistDone) return false;
    if (requiresPhoto && !hasPhotos) return false;
    return true;
  }, [instance, canActOnChore, hasChecklist, allChecklistDone, requiresPhoto, hasPhotos]);

  const isReadOnly = instance?.status === 'approved' || instance?.status === 'awaiting_approval';
  const displayStatus = instance ? getDisplayStatus(instance) : 'upcoming';

  // Admin completing someone else's chore auto-approves it.
  const shouldAutoApprove =
    !!instance && isAdmin && !!activeProfile && activeProfile.id !== instance.assignedTo;

  // ---- Handlers ----
  const handleMarkComplete = useCallback(() => {
    if (!instance || !id) return;
    if (isComplex) {
      setCompletionModalVisible(true);
    } else {
      completeChore(id, instance.checklistCompleted, instance.photos, {
        autoApprove: shouldAutoApprove,
      });
    }
  }, [id, instance, isComplex, completeChore, shouldAutoApprove]);

  const handleSubmitCompletion = useCallback(() => {
    if (!instance || !id) return;
    completeChore(id, instance.checklistCompleted, instance.photos, {
      autoApprove: shouldAutoApprove,
    });
    setCompletionModalVisible(false);
  }, [id, instance, completeChore, shouldAutoApprove]);

  const handleUnmark = useCallback(() => {
    if (id) unmarkChore(id);
  }, [id, unmarkChore]);

  const handleRedo = useCallback(() => {
    if (id) redoChore(id);
  }, [id, redoChore]);

  const handleApprove = useCallback(() => {
    if (id) {
      approveChore(id);
      setOverflowOpen(false);
    }
  }, [id, approveChore]);

  const handleRejectSubmit = useCallback(() => {
    if (id) {
      rejectChore(id, rejectFeedback);
      setRejectFeedback('');
      setRejectModalVisible(false);
      setOverflowOpen(false);
    }
  }, [id, rejectFeedback, rejectChore]);

  const handleToggleChecklist = useCallback(
    (itemId: string) => {
      if (id) toggleChecklistItem(id, itemId);
    },
    [id, toggleChecklistItem]
  );

  const handleAddPhoto = useCallback(
    (uri: string) => {
      if (id) addPhoto(id, uri);
    },
    [id, addPhoto]
  );

  const handleRemovePhoto = useCallback(
    (index: number) => {
      if (id) removePhoto(id, index);
    },
    [id, removePhoto]
  );

  // ---- Guard: instance not found ----
  if (!instance) {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            accessibilityLabel="Go back"
            accessibilityRole="button"
          >
            <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>Chore Not Found</Text>
          <View style={styles.headerRight} />
        </View>
        <View style={styles.centeredEmpty}>
          <Text style={styles.emptyText}>This chore could not be found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const banner = getBannerConfig(displayStatus, instance.xpAwarded, instance.rejectionFeedback);

  // ---- Render ----
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      {/* ---- Header ---- */}
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          accessibilityLabel="Go back"
          accessibilityRole="button"
        >
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {instance.choreName}
        </Text>
        <View style={styles.headerRight}>
          {isAdmin && (
            <Pressable
              onPress={() => setOverflowOpen(prev => !prev)}
              style={styles.overflowButton}
              accessibilityLabel="More options"
              accessibilityRole="button"
            >
              <Ionicons name="ellipsis-vertical" size={22} color={Colors.textSecondary} />
            </Pressable>
          )}
        </View>
      </View>

      {/* ---- Admin overflow dropdown ---- */}
      {isAdmin && overflowOpen && (
        <View style={styles.overflowMenu}>
          <Pressable onPress={handleApprove} style={styles.overflowItem} accessibilityRole="button">
            <Ionicons name="checkmark-circle-outline" size={20} color={Colors.success} />
            <Text style={[styles.overflowItemText, { color: Colors.success }]}>Approve</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setRejectModalVisible(true);
              setOverflowOpen(false);
            }}
            style={styles.overflowItem}
            accessibilityRole="button"
          >
            <Ionicons name="close-circle-outline" size={20} color={Colors.error} />
            <Text style={[styles.overflowItemText, { color: Colors.error }]}>Reject</Text>
          </Pressable>
        </View>
      )}

      {/* ---- ScrollView content ---- */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Status Banner */}
        <View style={[styles.banner, { backgroundColor: banner.bg }]}>
          <Text style={styles.bannerText}>{banner.label}</Text>
          {'subLabel' in banner && banner.subLabel ? (
            <Text style={styles.bannerSubText}>{banner.subLabel}</Text>
          ) : null}
        </View>

        {/* Detail Card */}
        <Card style={styles.detailCard}>
          <Text style={styles.choreName}>{instance.choreName}</Text>
          {instance.choreDescription ? (
            <Text style={styles.choreDescription}>{instance.choreDescription}</Text>
          ) : null}

          <View style={styles.infoSection}>
            <InfoRow icon="home-outline" label="Room" value={instance.room} />
            <InfoRow icon="folder-outline" label="Category" value={instance.category} />
            <InfoRow
              icon="flash-outline"
              label="Effort"
              value={<EffortDots level={instance.effortLevel} />}
            />
            <InfoRow icon="star-outline" label="Points" value={`${instance.rewardPoints} pts`} />
            <InfoRow icon="time-outline" label="Due by" value={formatDueTime(instance.dueTime)} />
            {parentChore && (
              <InfoRow
                icon="calendar-outline"
                label="Schedule"
                value={getScheduleDescription(parentChore)}
              />
            )}
            <InfoRow icon="person-outline" label="Assigned to" value={assigneeName} />
          </View>
        </Card>

        {/* Checklist Section */}
        {hasChecklist && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Steps to Complete</Text>
            <ChecklistView
              items={instance.checklist}
              completed={instance.checklistCompleted}
              onToggle={handleToggleChecklist}
              readOnly={isReadOnly}
            />
          </View>
        )}

        {/* Photo Section */}
        {requiresPhoto && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Photo Proof</Text>
            {isReadOnly ? (
              <PhotoCapture
                photos={instance.photos}
                onAddPhoto={() => {}}
                onRemovePhoto={() => {}}
              />
            ) : (
              <PhotoCapture
                photos={instance.photos}
                onAddPhoto={handleAddPhoto}
                onRemovePhoto={handleRemovePhoto}
                required
              />
            )}
          </View>
        )}

        {/* Approved success text */}
        {instance.status === 'approved' && (
          <View style={styles.successBanner}>
            <Ionicons name="checkmark-circle" size={24} color={Colors.success} />
            <Text style={styles.successText}>Completed and approved!</Text>
          </View>
        )}
      </ScrollView>

      {/* ---- Fixed Action Buttons ---- */}
      <SafeAreaView edges={['bottom']} style={styles.actionBar}>
        {instance.status === 'incomplete' && canActOnChore && (
          <>
            <Button
              title={
                isAdmin && activeProfile?.id !== instance.assignedTo
                  ? `Complete for ${assigneeName}`
                  : 'Mark Complete'
              }
              onPress={handleMarkComplete}
              fullWidth
              disabled={!canComplete}
            />
            {!canComplete && (
              <Text style={styles.hintText}>
                {hasChecklist && !allChecklistDone
                  ? 'Complete all checklist items to submit'
                  : 'Photo required'}
              </Text>
            )}
          </>
        )}
        {instance.status === 'awaiting_approval' && (
          <Button
            title="Unmark as Incomplete"
            variant="secondary"
            onPress={handleUnmark}
            fullWidth
          />
        )}
        {instance.status === 'rejected' && <Button title="Redo" onPress={handleRedo} fullWidth />}
      </SafeAreaView>

      {/* ---- Completion Modal ---- */}
      <Modal
        visible={completionModalVisible}
        onClose={() => setCompletionModalVisible(false)}
        title={`Complete: ${instance.choreName}`}
      >
        <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
          {hasChecklist && (
            <View style={styles.modalSection}>
              <ChecklistView
                items={instance.checklist}
                completed={instance.checklistCompleted}
                onToggle={handleToggleChecklist}
              />
            </View>
          )}

          {requiresPhoto && (
            <View style={styles.modalSection}>
              <PhotoCapture
                photos={instance.photos}
                onAddPhoto={handleAddPhoto}
                onRemovePhoto={handleRemovePhoto}
                required
              />
            </View>
          )}

          {/* Requirements status */}
          <View style={styles.requirementsList}>
            {hasChecklist && (
              <View style={styles.requirementRow}>
                <Ionicons
                  name={allChecklistDone ? 'checkmark-circle' : 'close-circle'}
                  size={20}
                  color={allChecklistDone ? Colors.success : Colors.error}
                />
                <Text style={[styles.requirementText, allChecklistDone && styles.requirementMet]}>
                  Complete all steps
                </Text>
              </View>
            )}
            {requiresPhoto && (
              <View style={styles.requirementRow}>
                <Ionicons
                  name={hasPhotos ? 'checkmark-circle' : 'close-circle'}
                  size={20}
                  color={hasPhotos ? Colors.success : Colors.error}
                />
                <Text style={[styles.requirementText, hasPhotos && styles.requirementMet]}>
                  Add at least one photo
                </Text>
              </View>
            )}
          </View>

          {/* Modal actions */}
          <View style={styles.modalActions}>
            <Button
              title={
                instance.requiresApproval && activeProfile?.role !== 'admin'
                  ? 'Submit for Approval'
                  : 'Mark Complete'
              }
              onPress={handleSubmitCompletion}
              fullWidth
              disabled={!canComplete}
            />
            <Pressable
              onPress={() => setCompletionModalVisible(false)}
              style={styles.cancelButton}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </ScrollView>
      </Modal>

      {/* ---- Reject Feedback Modal ---- */}
      <Modal
        visible={rejectModalVisible}
        onClose={() => {
          setRejectModalVisible(false);
          setRejectFeedback('');
        }}
        title="Reject Chore"
      >
        <Text style={styles.rejectLabel}>Feedback for the assignee:</Text>
        <RNTextInput
          style={styles.rejectInput}
          value={rejectFeedback}
          onChangeText={setRejectFeedback}
          placeholder="What needs to be fixed?"
          placeholderTextColor={Colors.textTertiary}
          multiline
          numberOfLines={3}
          textAlignVertical="top"
        />
        <View style={styles.modalActions}>
          <Button
            title="Submit Rejection"
            onPress={handleRejectSubmit}
            fullWidth
            disabled={rejectFeedback.trim().length === 0}
          />
          <Pressable
            onPress={() => {
              setRejectModalVisible(false);
              setRejectFeedback('');
            }}
            style={styles.cancelButton}
            accessibilityRole="button"
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  // Header
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    backgroundColor: Colors.background,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  headerRight: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overflowButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Overflow menu
  overflowMenu: {
    position: 'absolute',
    top: 56,
    right: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.xs,
    zIndex: 100,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    minWidth: 160,
  },
  overflowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.xs,
    minHeight: 44,
  },
  overflowItemText: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.medium,
  },

  // ScrollView
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.lg,
  },

  // Banner
  banner: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  bannerText: {
    ...Typography.body,
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },
  bannerSubText: {
    ...Typography.bodySmall,
    color: Colors.white,
    marginTop: 4,
  },

  // Detail Card
  detailCard: {
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
  },
  choreName: {
    ...Typography.h3,
    color: Colors.textPrimary,
  },
  choreDescription: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: Spacing.xs,
  },
  infoSection: {
    marginTop: Spacing.md,
    gap: Spacing.xs,
  },

  // Sections
  section: {
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
  },
  sectionTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },

  // Success text
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.md,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
  },
  successText: {
    ...Typography.bodyLarge,
    color: Colors.success,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // Action bar (fixed bottom)
  actionBar: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    backgroundColor: Colors.background,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },

  hintText: {
    ...Typography.caption,
    color: Colors.textTertiary,
    textAlign: 'center',
    marginTop: 4,
  },

  // Empty state
  centeredEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  emptyText: {
    ...Typography.body,
    color: Colors.textSecondary,
  },

  // Completion modal
  modalScroll: {
    maxHeight: 400,
  },
  modalSection: {
    marginBottom: Spacing.md,
  },
  requirementsList: {
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  requirementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  requirementText: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
  requirementMet: {
    color: Colors.success,
  },
  modalActions: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: Spacing.sm,
  },
  cancelText: {
    ...Typography.button,
    color: Colors.textSecondary,
  },

  // Reject modal
  rejectLabel: {
    ...Typography.body,
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  rejectInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    minHeight: 80,
    ...Typography.body,
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
});
