/**
 * SetupChoreEditor — modal overlay used by (setup)/chores.tsx for the
 * tap-to-edit flow (Phase 3 hotfix 7, Item 2).
 *
 * Open via a tap on either:
 *   - A preset card (not yet added) → preset values pre-fill, save
 *     adds a new SetupChore entry
 *   - An already-added setup chore card → existing SetupChore values
 *     pre-fill, save patches the entry in place
 *
 * Save validation:
 *   - Name non-empty
 *   - Schedule type must be set explicitly (recurring + days picked,
 *     or on_request) — blank schedule is rejected (matches Hotfix 6
 *     custom-rules validation philosophy)
 *
 * Deliberately narrower than (admin)/chores/create.tsx — no assignees,
 * no checklist, no rotation. setup auth context doesn't have profiles
 * populated yet and chore-detail customization (description, room,
 * category, schedule depth) is reachable in the admin form post-signup.
 *
 * QA-3 Item 3: reward points are now editable here via PointStepper,
 * matching the in-app editor's DIRECT-entry model (points are
 * independent of effort — the effort segment is a difficulty label, it
 * does NOT derive points). Previously points were silently hardcoded to
 * 5 regardless of effort. requires_approval follows points > 0, exactly
 * as (admin)/chores/create.tsx derives it.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Sentry from '@sentry/react-native';

import { BorderRadius, CHORE_ICON_CATEGORIES, Colors, Spacing } from '../../constants';
import {
  Button,
  ConfirmDialog,
  EmojiPicker,
  PointStepper,
  PortalSafeModal,
  SegmentedToggle,
  Text,
  TextInput,
} from '../ui';
import { ChoreSchedulingExplainer } from '../chores';
import type { SetupChore } from '../../services/setup';

export type SetupChoreDraft = SetupChore;

interface SetupChoreEditorProps {
  visible: boolean;
  // Pre-fill source. Either an existing setup chore (re-tap) or a
  // template-derived draft from the preset (first add). Treated
  // uniformly — the editor just owns the form state.
  initial: SetupChoreDraft | null;
  // Existing-chore mode shows the Delete button; preset-add mode hides
  // it (nothing to delete yet).
  canDelete: boolean;
  onSave: (chore: SetupChoreDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}

type ScheduleType = 'recurring' | 'on_request';
type RecurrencePattern = 'daily' | 'weekly' | 'monthly';

const SCHEDULE_TYPE_OPTIONS: { value: ScheduleType; label: string }[] = [
  { value: 'recurring', label: 'Recurring' },
  { value: 'on_request', label: 'On-Request' },
];

const RECURRENCE_PATTERN_OPTIONS: { value: RecurrencePattern; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

// SegmentedToggle is generic <T extends string>; keep effort as string
// keys and convert at save time.
type EffortKey = '1' | '2' | '3';
const EFFORT_OPTIONS: { value: EffortKey; label: string }[] = [
  { value: '1', label: 'Easy' },
  { value: '2', label: 'Medium' },
  { value: '3', label: 'Hard' },
];

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Month day grid stops at 28 to avoid the 30/31 edge-cases in short
// months; chore generator handles the missing dates gracefully but
// the picker UI keeps it simple by exposing only the always-valid range.
const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

export function SetupChoreEditor({
  visible,
  initial,
  canDelete,
  onSave,
  onDelete,
  onClose,
}: SetupChoreEditorProps) {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<string>('📋');
  const [effort, setEffort] = useState<EffortKey>('2');
  // QA-3 Item 3: directly-entered reward points. Default 0 mirrors the
  // in-app create form (admin/chores/create.tsx) where rewardPoints
  // starts at 0; preset-derived drafts seed from the template's
  // suggestedPoints (see chores.tsx templateToDraft).
  const [rewardPoints, setRewardPoints] = useState(0);
  const [scheduleType, setScheduleType] = useState<ScheduleType>('recurring');
  const [recurrencePattern, setRecurrencePattern] = useState<RecurrencePattern>('weekly');
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  // Phase 3 hotfix 9 Item 2: monthly day-of-month state, empty by
  // default so the user has to explicitly pick day(s). Validate on
  // Save (parallels the weekly-days + custom-rules patterns).
  const [monthlyDays, setMonthlyDays] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [confirmDeleteVisible, setConfirmDeleteVisible] = useState(false);
  const [explainerVisible, setExplainerVisible] = useState(false);

  // Re-seed form state every time the editor opens with a new initial
  // chore. useState initialisers only fire once, so this is the only way
  // to make re-opening the editor with a different preset reset the form.
  useEffect(() => {
    if (!visible) return;
    if (initial) {
      setName(initial.name ?? '');
      setIcon(initial.icon || '📋');
      const eff = String(initial.effort_level ?? 2) as EffortKey;
      setEffort(eff === '1' || eff === '3' ? eff : '2');
      setRewardPoints(typeof initial.reward_points === 'number' ? initial.reward_points : 0);
      setScheduleType(initial.schedule_type === 'on_request' ? 'on_request' : 'recurring');
      const pattern = (initial.recurrence_pattern ?? '') as string;
      if (pattern === 'daily' || pattern === 'weekly' || pattern === 'monthly') {
        setRecurrencePattern(pattern);
      } else {
        setRecurrencePattern('weekly');
      }
      setRecurrenceDays(initial.recurrence_days ?? []);
      setMonthlyDays(initial.monthly_days ?? []);
    } else {
      setName('');
      setIcon('📋');
      setEffort('2');
      setRewardPoints(0);
      setScheduleType('recurring');
      setRecurrencePattern('weekly');
      setRecurrenceDays([]);
      setMonthlyDays([]);
    }
    setError(null);
  }, [visible, initial]);

  // QA-6 Issue 4 (telemetry only): breadcrumb the editor open/close so the
  // intermittent "freeze after selecting a chore" is diagnosable from
  // Sentry. No behavioural change.
  useEffect(() => {
    Sentry.addBreadcrumb({
      category: 'setup.chore-editor',
      message: visible ? 'editor opened' : 'editor closed',
      level: 'info',
      data: { mode: initial ? (canDelete ? 'edit' : 'customize') : 'blank' },
    });
  }, [visible, initial, canDelete]);

  const dayPickerVisible = scheduleType === 'recurring' && recurrencePattern === 'weekly';
  const monthPickerVisible = scheduleType === 'recurring' && recurrencePattern === 'monthly';
  const dailyCaptionVisible = scheduleType === 'recurring' && recurrencePattern === 'daily';

  const toggleDay = (idx: number) => {
    setRecurrenceDays(prev =>
      prev.includes(idx) ? prev.filter(d => d !== idx) : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const toggleMonthDay = (day: number) => {
    setMonthlyDays(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a chore name.');
      return;
    }
    if (
      scheduleType === 'recurring' &&
      recurrencePattern === 'weekly' &&
      recurrenceDays.length === 0
    ) {
      setError('Please select at least one day for this chore.');
      return;
    }
    if (
      scheduleType === 'recurring' &&
      recurrencePattern === 'monthly' &&
      monthlyDays.length === 0
    ) {
      setError('Please select at least one day of the month.');
      return;
    }
    const draft: SetupChoreDraft = {
      name: trimmed,
      icon,
      effort_level: parseInt(effort, 10),
      // QA-3 Item 3: send the user-entered points (was hardcoded 5).
      // requires_approval tracks points > 0, matching the in-app
      // create/edit derivation (requiresApproval = rewardPoints > 0).
      reward_points: rewardPoints,
      requires_photo: false,
      requires_approval: rewardPoints > 0,
      schedule_type: scheduleType,
      recurrence_pattern: scheduleType === 'recurring' ? recurrencePattern : '',
      recurrence_days:
        scheduleType === 'recurring' && recurrencePattern === 'weekly' ? recurrenceDays : [],
      monthly_days:
        scheduleType === 'recurring' && recurrencePattern === 'monthly' ? monthlyDays : [],
      room: initial?.room ?? 'General',
      category: initial?.category ?? 'General',
    };
    Sentry.addBreadcrumb({
      category: 'setup.chore-editor',
      message: 'chore saved',
      level: 'info',
    });
    onSave(draft);
  };

  const handleDeleteConfirmed = () => {
    setConfirmDeleteVisible(false);
    onDelete?.();
  };

  const headerText = useMemo(() => {
    if (!initial) return 'Add chore';
    return canDelete ? 'Edit chore' : 'Customize';
  }, [initial, canDelete]);

  return (
    <>
      <PortalSafeModal visible={visible} onRequestClose={onClose}>
        {/* Phase 3 hotfix 8 Item 5: SafeAreaView edges=['top'] keeps the
            header below the iPhone status bar / Dynamic Island.
            PortalSafeModal is transparent and doesn't apply insets on
            its own. SafeAreaView from react-native-safe-area-context is
            a no-op on web, so the existing Vercel layout is preserved. */}
        <SafeAreaView style={styles.container} edges={['top']}>
          {/* KeyboardAvoidingView keeps the footer Save button visible
              when the name TextInput keyboard slides up (otherwise the
              iOS keyboard covers it). Same pattern as
              (setup)/allowance.tsx from Hotfix 5. Android keyboards use
              adjustResize natively, so behavior is iOS-only. */}
          <KeyboardAvoidingView
            style={styles.kav}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.header}>
              <Text variant="h3" style={styles.headerTitle}>
                {headerText}
              </Text>
              <Pressable
                onPress={onClose}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close editor"
              >
                <Ionicons name="close" size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
              <View style={styles.iconRow}>
                <Pressable
                  style={styles.iconButton}
                  onPress={() => setEmojiPickerVisible(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Change icon"
                >
                  <Text variant="h2" style={styles.iconText}>
                    {icon}
                  </Text>
                </Pressable>
                <Text variant="caption" color={Colors.textSecondary}>
                  Tap to change
                </Text>
              </View>

              <View style={styles.fieldGroup}>
                <Text variant="caption" color={Colors.textSecondary}>
                  Name
                </Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Wash dishes"
                  autoCapitalize="sentences"
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text variant="caption" color={Colors.textSecondary}>
                  Effort
                </Text>
                <SegmentedToggle
                  options={EFFORT_OPTIONS}
                  value={effort}
                  onChange={setEffort}
                  fullWidth
                />
              </View>

              {/* QA-3 Item 3: reward points — direct entry via the shared
                  PointStepper (same control the in-app editor uses), so
                  points no longer silently default to 5. */}
              <View style={styles.fieldGroup}>
                <Text variant="caption" color={Colors.textSecondary}>
                  Reward points
                </Text>
                <PointStepper value={rewardPoints} onChange={setRewardPoints} />
              </View>

              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Schedule
                  </Text>
                  {/* QA-2 #10: tap to open "Chore Scheduling" explainer
                      (recurring vs on-request). Replaces the one-shot
                      first-preset-tap trigger that was on the setup
                      list page. */}
                  <Pressable
                    onPress={() => setExplainerVisible(true)}
                    hitSlop={12}
                    accessibilityRole="button"
                    accessibilityLabel="What does Schedule mean?"
                  >
                    <Ionicons
                      name="information-circle-outline"
                      size={18}
                      color={Colors.textTertiary}
                    />
                  </Pressable>
                </View>
                <SegmentedToggle
                  options={SCHEDULE_TYPE_OPTIONS}
                  value={scheduleType}
                  onChange={setScheduleType}
                  fullWidth
                />
              </View>

              {scheduleType === 'recurring' ? (
                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Repeats
                  </Text>
                  <SegmentedToggle
                    options={RECURRENCE_PATTERN_OPTIONS}
                    value={recurrencePattern}
                    onChange={setRecurrencePattern}
                    fullWidth
                  />
                </View>
              ) : null}

              {dayPickerVisible ? (
                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Which days?
                  </Text>
                  <View style={styles.daysRow}>
                    {DAYS_OF_WEEK.map((label, idx) => {
                      const selected = recurrenceDays.includes(idx);
                      return (
                        <Pressable
                          key={label}
                          style={[styles.dayPill, selected && styles.dayPillActive]}
                          onPress={() => toggleDay(idx)}
                          accessibilityRole="button"
                          accessibilityLabel={`Toggle ${label}`}
                          accessibilityState={{ selected }}
                        >
                          <Text
                            variant="caption"
                            weight={selected ? 'semiBold' : 'medium'}
                            color={selected ? Colors.surface : Colors.textPrimary}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {monthPickerVisible ? (
                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Which day(s) of the month?
                  </Text>
                  <View style={styles.monthGrid}>
                    {MONTH_DAYS.map(day => {
                      const selected = monthlyDays.includes(day);
                      return (
                        <Pressable
                          key={day}
                          style={[styles.monthCell, selected && styles.monthCellActive]}
                          onPress={() => toggleMonthDay(day)}
                          accessibilityRole="button"
                          accessibilityLabel={`Toggle day ${day}`}
                          accessibilityState={{ selected }}
                        >
                          <Text
                            variant="caption"
                            weight={selected ? 'semiBold' : 'medium'}
                            color={selected ? Colors.surface : Colors.textPrimary}
                          >
                            {day}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {dailyCaptionVisible ? (
                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textTertiary}>
                    Repeats every day at the chore&apos;s due time.
                  </Text>
                </View>
              ) : null}

              {error ? (
                <Text variant="caption" color={Colors.error}>
                  {error}
                </Text>
              ) : null}
            </ScrollView>

            <View style={styles.footer}>
              {canDelete ? (
                <View style={styles.footerButton}>
                  <Button
                    title="Delete"
                    variant="ghost"
                    fullWidth
                    onPress={() => setConfirmDeleteVisible(true)}
                  />
                </View>
              ) : null}
              <View style={styles.footerButton}>
                <Button title="Save" onPress={handleSave} fullWidth />
              </View>
            </View>
          </KeyboardAvoidingView>

          {/* QA-6 Issue 1: the explainer must be a DESCENDANT of the
              editor's PortalSafeModal. On iOS PortalSafeModal is a native
              RN.Modal; a sibling modal rendered outside it can't present
              over the open editor (it stacked fine on web's overlay, which
              hid the bug). Nested here it presents within the same native
              window — matches the working create.tsx behaviour. */}
          <ChoreSchedulingExplainer
            visible={explainerVisible}
            onDismiss={() => setExplainerVisible(false)}
          />

          {/* QA-6 Issue 3: same nesting fix as Issue 1 — EmojiPicker and
              ConfirmDialog must be DESCENDANTS of the editor's
              PortalSafeModal, or on iOS they can't present over the open
              editor (the icon picker silently failed to open). */}
          <EmojiPicker
            visible={emojiPickerVisible}
            onClose={() => setEmojiPickerVisible(false)}
            onSelect={emoji => {
              setIcon(emoji);
              setEmojiPickerVisible(false);
            }}
            categories={CHORE_ICON_CATEGORIES}
            title="Choose a chore icon"
            selectedEmoji={icon}
          />

          <ConfirmDialog
            visible={confirmDeleteVisible}
            title="Remove this chore?"
            message="It will be removed from your setup. You can add it back from the suggestions."
            confirmLabel="Remove"
            destructive
            onConfirm={handleDeleteConfirmed}
            onCancel={() => setConfirmDeleteVisible(false)}
          />
        </SafeAreaView>
      </PortalSafeModal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
  },
  kav: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  headerTitle: {
    flex: 1,
  },
  body: {
    padding: Spacing.md,
    gap: Spacing.md,
  },
  iconRow: {
    alignItems: 'center',
    gap: Spacing.xs,
  },
  iconButton: {
    width: 72,
    height: 72,
    borderRadius: BorderRadius.lg,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  iconText: {
    fontSize: 36,
    lineHeight: 40,
  },
  // Inline row: section label + trailing info icon. QA-2 #10.
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  fieldGroup: {
    gap: Spacing.xs,
  },
  daysRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  dayPill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.circle,
    borderWidth: 1,
    borderColor: Colors.border,
    minWidth: 44,
    alignItems: 'center',
  },
  dayPillActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  monthCell: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthCellActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  // Each footer button takes 50% of the row when both Save+Delete are
  // rendered; when only Save is rendered (preset-add mode), its flex:1
  // parent fills the whole row → effectively full-width still. (QA-1 #6)
  footerButton: {
    flex: 1,
  },
});
