import React, { useState, useMemo, useCallback } from 'react';
import { View, ScrollView, Pressable, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius } from '../../../src/constants';
import {
  Card,
  Button,
  ConfirmDialog,
  Modal,
  Text,
  TextInput,
  ScreenHero,
  IconButton,
} from '../../../src/components/ui';
import { EffortDots, ChecklistView, PhotoCapture } from '../../../src/components/chores';
import { useChoreStore, useProfileStore, getDisplayStatus } from '../../../src/stores';
import { useParentCatchUpPrompt } from '../../../src/hooks';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { goBackOrFallback } from '../../../src/utils/backNav';
import type { ChoreStatus } from '../../../src/types';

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
      if (chore.recurrencePattern === 'weekly') {
        const days = chore.recurrenceDays.map(d => WEEKDAYS[d]).join(' & ');
        const prefix =
          chore.recurrenceInterval > 1 ? `Every ${chore.recurrenceInterval} weeks` : 'Every week';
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

const InfoRow: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: React.ReactNode;
}> = ({ icon, label, value }) => (
  <View style={infoStyles.row}>
    <View style={infoStyles.iconWrap}>
      <Ionicons name={icon} size={20} color={Colors.textSecondary} />
    </View>
    <Text variant="body" color={Colors.textSecondary} style={infoStyles.label}>
      {label}
    </Text>
    <View style={infoStyles.valueWrap}>
      {typeof value === 'string' ? (
        <Text variant="body" weight="medium">
          {value}
        </Text>
      ) : (
        value
      )}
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
    marginLeft: Spacing.xs,
    flex: 1,
  },
  valueWrap: {
    flexShrink: 0,
    marginLeft: Spacing.xs,
  },
});

export default function ChoreDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  // The (app) Tabs navigator runs backBehavior="fullHistory", so back
  // retraces the real origin (Calendar / My Chores / Notifications / request
  // screen) — the old per-pusher `?from=` compensation is retired. The
  // fallback only fires on a deep link / cold start with no history.
  const onBack = () => goBackOrFallback(router, '/(app)/chores' as Href);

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

  const [overflowOpen, setOverflowOpen] = useState(false);
  const [completionModalVisible, setCompletionModalVisible] = useState(false);
  const [rejectModalVisible, setRejectModalVisible] = useState(false);
  const [rejectFeedback, setRejectFeedback] = useState('');
  // Tracks chore-instance IDs whose action is in flight. Same shape as
  // (admin)/approvals/index.tsx — rapid taps were previously letting the
  // user fire two completes/approves before the first resolved.
  const [inFlight, setInFlight] = useState<Set<string>>(new Set());

  const markInFlight = useCallback((actionId: string) => {
    setInFlight(prev => {
      const next = new Set(prev);
      next.add(actionId);
      return next;
    });
  }, []);
  const clearInFlight = useCallback((actionId: string) => {
    setInFlight(prev => {
      const next = new Set(prev);
      next.delete(actionId);
      return next;
    });
  }, []);

  const isAdmin = activeProfile?.role === 'admin';

  // Catch-up revision (Bryson #2, parent popup): after a parent completes or
  // approves this instance, offer to catch up EARLIER open siblings. Parent
  // surfaces only — kids get the OverdueGroupCard batch instead.
  const { maybePrompt: maybePromptCatchUp, dialogProps: catchUpDialogProps } =
    useParentCatchUpPrompt();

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

  const shouldAutoApprove =
    !!instance && isAdmin && !!activeProfile && activeProfile.id !== instance.assignedTo;

  const handleMarkComplete = useCallback(async () => {
    if (!instance || !id) return;
    if (isComplex) {
      setCompletionModalVisible(true);
      return;
    }
    if (inFlight.has(id)) return;
    markInFlight(id);
    try {
      await completeChore(id, instance.checklistCompleted, instance.photos, {
        autoApprove: shouldAutoApprove,
      });
      // Bryson #2: a parent completing an instance gets the catch-up offer
      // for earlier open siblings; kid completions never prompt.
      if (isAdmin) maybePromptCatchUp(instance);
    } catch (err) {
      apiErrorAlert(err, 'Could not mark complete');
    } finally {
      clearInFlight(id);
    }
  }, [
    id,
    instance,
    isComplex,
    isAdmin,
    completeChore,
    shouldAutoApprove,
    maybePromptCatchUp,
    inFlight,
    markInFlight,
    clearInFlight,
  ]);

  const handleSubmitCompletion = useCallback(async () => {
    if (!instance || !id) return;
    if (inFlight.has(id)) return;
    markInFlight(id);
    try {
      await completeChore(id, instance.checklistCompleted, instance.photos, {
        autoApprove: shouldAutoApprove,
      });
      setCompletionModalVisible(false);
      // Bryson #2: parent-only catch-up offer — after the completion modal
      // closes, so the confirm never nests inside it.
      if (isAdmin) maybePromptCatchUp(instance);
    } catch (err) {
      apiErrorAlert(err, 'Could not mark complete');
    } finally {
      clearInFlight(id);
    }
  }, [
    id,
    instance,
    isAdmin,
    completeChore,
    shouldAutoApprove,
    maybePromptCatchUp,
    inFlight,
    markInFlight,
    clearInFlight,
  ]);

  const handleUnmark = useCallback(async () => {
    if (!id || inFlight.has(id)) return;
    markInFlight(id);
    try {
      await unmarkChore(id);
    } catch (err) {
      apiErrorAlert(err, 'Could not unmark');
    } finally {
      clearInFlight(id);
    }
  }, [id, unmarkChore, inFlight, markInFlight, clearInFlight]);

  const handleRedo = useCallback(async () => {
    if (!id || inFlight.has(id)) return;
    markInFlight(id);
    try {
      await redoChore(id);
    } catch (err) {
      apiErrorAlert(err, 'Could not redo');
    } finally {
      clearInFlight(id);
    }
  }, [id, redoChore, inFlight, markInFlight, clearInFlight]);

  const handleApprove = useCallback(async () => {
    if (!id || !instance || inFlight.has(id)) return;
    markInFlight(id);
    try {
      await approveChore(id);
      setOverflowOpen(false);
      // Bryson #2: approving here is a parent action (approve is admin-only)
      // — offer to catch up earlier open siblings.
      maybePromptCatchUp(instance);
    } catch (err) {
      apiErrorAlert(err, 'Could not approve');
    } finally {
      clearInFlight(id);
    }
  }, [id, instance, approveChore, maybePromptCatchUp, inFlight, markInFlight, clearInFlight]);

  const handleRejectSubmit = useCallback(async () => {
    if (!id || inFlight.has(id)) return;
    markInFlight(id);
    try {
      await rejectChore(id, rejectFeedback);
      setRejectFeedback('');
      setRejectModalVisible(false);
      setOverflowOpen(false);
    } catch (err) {
      apiErrorAlert(err, 'Could not reject');
    } finally {
      clearInFlight(id);
    }
  }, [id, rejectFeedback, rejectChore, inFlight, markInFlight, clearInFlight]);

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

  if (!instance) {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <ScreenHero title="Chore Not Found" onBack={onBack} />
        <View style={styles.centeredEmpty}>
          <Text variant="body" color={Colors.textSecondary}>
            This chore could not be found.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const banner = getBannerConfig(displayStatus, instance.xpAwarded, instance.rejectionFeedback);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <ScreenHero
        title={instance.choreName}
        onBack={onBack}
        trailing={
          isAdmin ? (
            <IconButton
              icon="ellipsis-vertical"
              onPress={() => setOverflowOpen(prev => !prev)}
              color={Colors.textSecondary}
              accessibilityLabel="More options"
            />
          ) : undefined
        }
      />

      {isAdmin && overflowOpen && (
        <>
          {/* QA-9 #8a: tap outside the menu dismisses it. */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOverflowOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Dismiss menu"
          />
          <View style={styles.overflowMenu}>
            <Pressable
              onPress={handleApprove}
              style={[styles.overflowItem, !!id && inFlight.has(id) && styles.overflowItemDisabled]}
              disabled={!!id && inFlight.has(id)}
              accessibilityRole="button"
            >
              <Ionicons name="checkmark-circle-outline" size={20} color={Colors.success} />
              <Text variant="body" weight="medium" color={Colors.success}>
                Approve
              </Text>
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
              <Text variant="body" weight="medium" color={Colors.error}>
                Reject
              </Text>
            </Pressable>
            {/* QA-9 #8a: explicit Cancel to dismiss the approve/reject menu. */}
            <Pressable
              onPress={() => setOverflowOpen(false)}
              style={styles.overflowItem}
              accessibilityRole="button"
            >
              <Ionicons name="close-outline" size={20} color={Colors.textSecondary} />
              <Text variant="body" weight="medium" color={Colors.textSecondary}>
                Cancel
              </Text>
            </Pressable>
          </View>
        </>
      )}

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.banner, { backgroundColor: banner.bg }]}>
          <Text variant="body" weight="semiBold" color={Colors.white}>
            {banner.label}
          </Text>
          {'subLabel' in banner && banner.subLabel ? (
            <Text variant="bodySmall" color={Colors.white} style={styles.bannerSubSpacing}>
              {banner.subLabel}
            </Text>
          ) : null}
        </View>

        <Card style={styles.detailCard}>
          <Text variant="h3">{instance.choreName}</Text>
          {instance.choreDescription ? (
            <Text
              variant="body"
              color={Colors.textSecondary}
              style={styles.choreDescriptionSpacing}
            >
              {instance.choreDescription}
            </Text>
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

        {hasChecklist && (
          <View style={styles.section}>
            <Text variant="h4" style={styles.sectionTitleSpacing}>
              Steps to Complete
            </Text>
            <ChecklistView
              items={instance.checklist}
              completed={instance.checklistCompleted}
              onToggle={handleToggleChecklist}
              readOnly={isReadOnly}
            />
          </View>
        )}

        {requiresPhoto && (
          <View style={styles.section}>
            <Text variant="h4" style={styles.sectionTitleSpacing}>
              Photo Proof
            </Text>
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

        {instance.status === 'approved' && (
          <View style={styles.successBanner}>
            <Ionicons name="checkmark-circle" size={24} color={Colors.success} />
            <Text variant="bodyLarge" weight="semiBold" color={Colors.success}>
              Completed and approved!
            </Text>
          </View>
        )}
      </ScrollView>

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
              disabled={!canComplete || (!!id && inFlight.has(id))}
            />
            {!canComplete && (
              <Text variant="caption" color={Colors.textTertiary} style={styles.hintTextSpacing}>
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
            disabled={!!id && inFlight.has(id)}
          />
        )}
        {instance.status === 'rejected' && (
          <Button title="Redo" onPress={handleRedo} fullWidth disabled={!!id && inFlight.has(id)} />
        )}
      </SafeAreaView>

      {/* scrollable={false}: the body is already a ScrollView. Nesting one
          inside the Modal's would make both compete for the same gesture.
          NOTE: the reject modal below is NOT exempt — its body is plain
          content, so it takes the new scrolling behaviour. */}
      <Modal
        visible={completionModalVisible}
        onClose={() => setCompletionModalVisible(false)}
        title={`Complete: ${instance.choreName}`}
        scrollable={false}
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

          <View style={styles.requirementsList}>
            {hasChecklist && (
              <View style={styles.requirementRow}>
                <Ionicons
                  name={allChecklistDone ? 'checkmark-circle' : 'close-circle'}
                  size={20}
                  color={allChecklistDone ? Colors.success : Colors.error}
                />
                <Text variant="body" color={allChecklistDone ? Colors.success : Colors.textPrimary}>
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
                <Text variant="body" color={hasPhotos ? Colors.success : Colors.textPrimary}>
                  Add at least one photo
                </Text>
              </View>
            )}
          </View>
        </ScrollView>

        {/* Sweep S-38: outside the ScrollView, so Submit is always on screen.
            Inside it, a checklist + photo pushed it below the fold with no
            hint, and a tap where it seemed to be closed the sheet. */}
        <View style={styles.modalActions}>
          <Button
            title={
              instance.requiresApproval && activeProfile?.role !== 'admin'
                ? 'Submit for Approval'
                : 'Mark Complete'
            }
            onPress={handleSubmitCompletion}
            fullWidth
            disabled={!canComplete || (!!id && inFlight.has(id))}
          />
          <Button
            title="Cancel"
            variant="ghost"
            fullWidth
            onPress={() => setCompletionModalVisible(false)}
          />
        </View>
      </Modal>

      <Modal
        visible={rejectModalVisible}
        onClose={() => {
          setRejectModalVisible(false);
          setRejectFeedback('');
        }}
        title="Reject Chore"
      >
        <Text variant="body" style={styles.rejectLabelSpacing}>
          Feedback for the assignee:
        </Text>
        <TextInput
          bare
          style={styles.rejectInput}
          value={rejectFeedback}
          onChangeText={setRejectFeedback}
          placeholder="What needs to be fixed?"
          multiline
          numberOfLines={3}
          textAlignVertical="top"
        />
        <View style={styles.modalActions}>
          <Button
            title="Submit Rejection"
            onPress={handleRejectSubmit}
            fullWidth
            disabled={rejectFeedback.trim().length === 0 || (!!id && inFlight.has(id))}
          />
          <Button
            title="Cancel"
            variant="ghost"
            fullWidth
            onPress={() => {
              setRejectModalVisible(false);
              setRejectFeedback('');
            }}
          />
        </View>
      </Modal>

      {/* Catch-up revision (Bryson #2): screen-root confirm for catching up
          earlier open siblings after a parent completes/approves this one. */}
      <ConfirmDialog {...catchUpDialogProps} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  overflowMenu: {
    position: 'absolute',
    top: 56,
    right: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.xs,
    zIndex: 100,
    elevation: 6,
    shadowColor: Colors.black,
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
  overflowItemDisabled: {
    opacity: 0.5,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.lg,
  },
  banner: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  bannerSubSpacing: {
    marginTop: 4,
  },
  detailCard: {
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
  },
  choreDescriptionSpacing: {
    marginTop: Spacing.xs,
  },
  infoSection: {
    marginTop: Spacing.md,
    gap: Spacing.xs,
  },
  section: {
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
  },
  sectionTitleSpacing: {
    marginBottom: Spacing.sm,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.md,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
  },
  actionBar: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    backgroundColor: Colors.background,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  hintTextSpacing: {
    textAlign: 'center',
    marginTop: 4,
  },
  centeredEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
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
  modalActions: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  rejectLabelSpacing: {
    marginBottom: Spacing.xs,
  },
  rejectInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    minHeight: 80,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
});
