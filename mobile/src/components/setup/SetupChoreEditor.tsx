/**
 * SetupChoreEditor — modal overlay used by (setup)/chores.tsx for the
 * tap-to-edit flow.
 *
 * QA-7 (Bryson literal-parity rebuild): this editor mirrors
 * (admin)/chores/create.tsx section-for-section — Name & Description
 * (incl. icon, description, room, category), Points & Effort, Requirements
 * (photo toggle + checklist), Schedule (full RecurrenceConfig: daily /
 * weekly / monthly / custom, interval, start date, never-recur,
 * complete-by-time), and Assignees (Same/Rotate + rotation order). The
 * shared chore components (RecurrenceConfig, SchedulePreview,
 * RotationOrderList) are reused directly so the controls are identical.
 *
 * Pre-signup there are no Profile UUIDs, so assignees are stored by member
 * NAME and resolved to Profile UUIDs at claim — the same pattern the setup
 * allowance already uses (backend onboarding/views.py _claim,
 * SetupAllowance.per_user_amounts). RotationOrderList is fed name-keyed
 * pseudo-profiles built from the setup roster.
 *
 * Assignee gate (QA-7 decision): ≥1 assignee is required only for
 * RECURRING chores, where the picker is shown — on-request chores show the
 * same info-text the in-app editor shows and are assigned later from the
 * Requests page. (In-app create.tsx gates ≥1 assignee unconditionally at
 * :286 but only renders the picker for recurring — a latent in-app trap we
 * deliberately do NOT replicate; see PR body.)
 *
 * Save validation mirrors create.tsx word-for-word: name required;
 * recurring needs an assignee + a real pattern (not Never); weekly needs a
 * day; custom needs a rule; no empty checklist steps.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Sentry from '@sentry/react-native';

import { BorderRadius, CHORE_ICON_CATEGORIES, Colors, Shadows, Spacing } from '../../constants';
import {
  Avatar,
  Button,
  ConfirmDialog,
  EmojiPicker,
  KeyboardDoneAccessory,
  PointStepper,
  PortalSafeModal,
  SegmentedToggle,
  Text,
  TextInput,
  Toast,
  ToggleSwitch,
} from '../ui';
import { FeedbackButton } from '../FeedbackButton';
import {
  ChecklistReorderList,
  ChoreSchedulingExplainer,
  RecurrenceConfig,
  RotationOrderList,
  SchedulePreview,
} from '../chores';
import { shuffleDifferent } from '../../utils/shuffle';
import type { SetupChore, SetupMember } from '../../services/setup';
import type { MonthlyRule, Profile } from '../../types';

export type SetupChoreDraft = SetupChore;

interface SetupChoreEditorProps {
  visible: boolean;
  initial: SetupChoreDraft | null;
  canDelete: boolean;
  // Setup roster — drives the assignee picker. Optional (defaults to [])
  // so the editor renders standalone in tests / on-request flows.
  members?: SetupMember[];
  onSave: (chore: SetupChoreDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
  // Bryson UR #13: blank "create your own" mode shows a "Start from
  // suggestion" button at the top; the parent closes the editor back to
  // the suggestions grid so the user can grab a preset instead.
  onStartFromSuggestion?: () => void;
  // Bryson UR #12: seed the assignment mode when opening a preset that has
  // no assignments yet (flagged presets default to Rotate). Re-edits still
  // derive the mode from the stored rotation_order values.
  initialRotationMode?: 'same' | 'rotate';
}

type ScheduleType = 'recurring' | 'on_request';
type RecurrencePattern = 'daily' | 'weekly' | 'monthly' | 'custom';
type RotationMode = 'same' | 'rotate';

interface LocalChecklistItem {
  id: string;
  description: string;
  order: number;
}

// ---------------------------------------------------------------------------
// Constants — mirror (admin)/chores/create.tsx exactly.
// ---------------------------------------------------------------------------
// PR-FIX-4: the multiline Description has no iOS Return "Done" key, so it gets
// a keyboard-dismiss accessory (the pattern numeric fields already use).
const DESCRIPTION_ACCESSORY_ID = 'setup-chore-description-done';

const ROOMS = [
  'Kitchen',
  'Bathroom',
  'Bedroom',
  'Living Room',
  'Dining Room',
  'Garage',
  'Yard',
  'Outdoor',
  'General',
  'Custom',
];
const CATEGORIES = [
  'Cleaning',
  'Kitchen',
  'Laundry',
  'Outdoor',
  'Pet Care',
  'Organization',
  'Hygiene',
  'Education',
  'General',
  'Custom',
];

const EFFORT_OPTIONS: { value: 1 | 2 | 3; label: string; color: string }[] = [
  { value: 1, label: 'Easy', color: Colors.success },
  { value: 2, label: 'Medium', color: Colors.warning },
  { value: 3, label: 'Hard', color: Colors.error },
];

const SCHEDULE_TYPE_OPTIONS: { value: ScheduleType; label: string }[] = [
  { value: 'recurring', label: 'Recurring' },
  { value: 'on_request', label: 'On-Request' },
];

function todayIso(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

let checklistKeySeq = 0;
function freshChecklistId(): string {
  checklistKeySeq += 1;
  return `cl-setup-${checklistKeySeq}`;
}

export function SetupChoreEditor({
  visible,
  initial,
  canDelete,
  members = [],
  onSave,
  onDelete,
  onClose,
  onStartFromSuggestion,
  initialRotationMode,
}: SetupChoreEditorProps) {
  // ---- Form state (mirrors create.tsx) ------------------------------------
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [room, setRoom] = useState('');
  const [customRoom, setCustomRoom] = useState('');
  const [category, setCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [effortLevel, setEffortLevel] = useState<1 | 2 | 3>(2);
  const [rewardPoints, setRewardPoints] = useState(0);
  const [requiresPhoto, setRequiresPhoto] = useState(false);
  const [checklist, setChecklist] = useState<LocalChecklistItem[]>([]);
  const [scheduleType, setScheduleType] = useState<ScheduleType>('recurring');
  const [recurrencePattern, setRecurrencePattern] = useState<RecurrencePattern>('weekly');
  const [recurrenceInterval, setRecurrenceInterval] = useState(1);
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [monthlyDays, setMonthlyDays] = useState<number[]>([1]);
  const [monthlyRules, setMonthlyRules] = useState<MonthlyRule[]>([]);
  const [startDate, setStartDate] = useState<string>(todayIso);
  const [neverRecur, setNeverRecur] = useState(false);
  const [completeByTime, setCompleteByTime] = useState('23:59');
  // On-request nudge cadence — carried from the preset and preserved on save.
  // Not editable in the setup editor (no picker); the in-app admin editor
  // refines it. Defaults to 'weekly' to match the backend model default.
  const [reminderInterval, setReminderInterval] = useState<
    'daily' | 'weekly' | 'biweekly' | 'monthly' | 'never'
  >('weekly');
  const [assigneeNames, setAssigneeNames] = useState<string[]>([]);
  const [rotationMode, setRotationMode] = useState<RotationMode>('same');

  const [error, setError] = useState<string | null>(null);
  // QA-9 #10: surface validation errors as a visible Toast (popup), not just
  // the easily-scrolled-off inline caption — mirrors the in-app editor. The
  // Toast renders inside this editor's PortalSafeModal so it shows over the
  // modal on iOS (a root/global toast can't present over it).
  const [errorToastVisible, setErrorToastVisible] = useState(false);
  const showError = (message: string) => {
    setError(message);
    setErrorToastVisible(true);
  };
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [confirmDeleteVisible, setConfirmDeleteVisible] = useState(false);
  const [explainerVisible, setExplainerVisible] = useState(false);

  // Re-seed every time the editor opens with a new initial chore. useState
  // initialisers only fire once, so this is the only place re-opening with
  // a different preset resets the form.
  useEffect(() => {
    if (!visible) return;
    if (initial) {
      setName(initial.name ?? '');
      setIcon(initial.icon ? initial.icon : null);
      setDescription(initial.description ?? '');
      const eff = (initial.effort_level ?? 2) as 1 | 2 | 3;
      setEffortLevel(eff === 1 || eff === 3 ? eff : 2);
      setRewardPoints(typeof initial.reward_points === 'number' ? initial.reward_points : 0);
      setRequiresPhoto(Boolean(initial.requires_photo));

      if (initial.room && ROOMS.includes(initial.room)) {
        setRoom(initial.room);
        setCustomRoom('');
      } else if (initial.room && initial.room !== 'General') {
        setRoom('Custom');
        setCustomRoom(initial.room);
      } else {
        setRoom('');
        setCustomRoom('');
      }
      if (initial.category && CATEGORIES.includes(initial.category)) {
        setCategory(initial.category);
        setCustomCategory('');
      } else if (initial.category && initial.category !== 'General') {
        setCategory('Custom');
        setCustomCategory(initial.category);
      } else {
        setCategory('');
        setCustomCategory('');
      }

      const sched: ScheduleType =
        initial.schedule_type === 'on_request' ? 'on_request' : 'recurring';
      setScheduleType(sched);
      const pattern = (initial.recurrence_pattern ?? '') as string;
      setRecurrencePattern(
        pattern === 'daily' || pattern === 'monthly' || pattern === 'custom' ? pattern : 'weekly'
      );
      setRecurrenceInterval(
        typeof initial.recurrence_interval === 'number' && initial.recurrence_interval > 0
          ? initial.recurrence_interval
          : 1
      );
      setRecurrenceDays(initial.recurrence_days ?? []);
      setMonthlyDays(initial.monthly_days?.length ? initial.monthly_days : [1]);
      setMonthlyRules(initial.monthly_rules ?? []);
      setReminderInterval(initial.reminder_interval ?? 'weekly');
      setStartDate(initial.start_date || todayIso());
      setNeverRecur(
        typeof initial.never_recur === 'boolean' ? initial.never_recur : sched === 'on_request'
      );
      setCompleteByTime(initial.complete_by_time || '23:59');

      setChecklist(
        (initial.checklist ?? []).map((c, i) => ({
          id: freshChecklistId(),
          description: c.description,
          order: typeof c.order === 'number' ? c.order : i,
        }))
      );

      const sortedAssignments = [...(initial.assignments ?? [])].sort(
        (a, b) => a.rotation_order - b.rotation_order
      );
      setAssigneeNames(sortedAssignments.map(a => a.name));
      // UR #12: no assignments yet (fresh preset add) → seed from the
      // preset's default; otherwise derive from the stored rotation_order.
      setRotationMode(
        sortedAssignments.length === 0
          ? (initialRotationMode ?? 'same')
          : sortedAssignments.some(a => a.rotation_order > 0)
            ? 'rotate'
            : 'same'
      );
    } else {
      setName('');
      setIcon(null);
      setDescription('');
      setRoom('');
      setCustomRoom('');
      setCategory('');
      setCustomCategory('');
      setEffortLevel(2);
      setRewardPoints(0);
      setRequiresPhoto(false);
      setChecklist([]);
      setScheduleType('recurring');
      setRecurrencePattern('weekly');
      setRecurrenceInterval(1);
      setRecurrenceDays([]);
      setMonthlyDays([1]);
      setMonthlyRules([]);
      setStartDate(todayIso());
      setNeverRecur(false);
      setCompleteByTime('23:59');
      setAssigneeNames([]);
      setRotationMode('same');
    }
    setError(null);
  }, [visible, initial, initialRotationMode]);

  // QA-6 Issue 4 (telemetry only): breadcrumb open/close so the
  // intermittent "freeze after selecting a chore" is diagnosable.
  useEffect(() => {
    Sentry.addBreadcrumb({
      category: 'setup.chore-editor',
      message: visible ? 'editor opened' : 'editor closed',
      level: 'info',
      data: { mode: initial ? (canDelete ? 'edit' : 'customize') : 'blank' },
    });
  }, [visible, initial, canDelete]);

  // Name-keyed pseudo-profiles so RotationOrderList (which resolves by
  // Profile.id) can render the setup roster. id === member name is the
  // stable pre-signup identifier; resolved to a real UUID at claim.
  const memberProfiles = useMemo<Profile[]>(
    () =>
      members.map(m => ({
        id: m.name,
        name: m.name,
        role: m.role,
        avatarUrl: null,
        avatarColor: m.avatar_color,
        dateOfBirth: m.date_of_birth ?? '',
        totalXp: 0,
        currentLevel: 1,
        pointsBalance: 0,
        earnedToday: 0,
        isActive: true,
        coppaConsentGiven: false,
        notificationsEnabled: false,
        pin: null,
        hasPinSet: false,
      })),
    [members]
  );

  // ---- Checklist handlers (mirror create.tsx) -----------------------------
  const addChecklistItem = () => {
    setChecklist(prev => [
      ...prev,
      { id: freshChecklistId(), description: '', order: prev.length },
    ]);
  };
  const updateChecklistItem = (id: string, text: string) => {
    setChecklist(prev =>
      prev.map(item => (item.id === id ? { ...item, description: text } : item))
    );
  };
  const removeChecklistItem = (id: string) => {
    setChecklist(prev =>
      prev.filter(item => item.id !== id).map((item, i) => ({ ...item, order: i }))
    );
  };
  const toggleAssignee = (memberName: string) => {
    setAssigneeNames(prev =>
      prev.includes(memberName) ? prev.filter(n => n !== memberName) : [...prev, memberName]
    );
  };

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      showError('Chore name is required');
      return;
    }
    // Recurring-only assignee gate (QA-7): on-request is assigned later
    // from the Requests page, mirroring the in-app editor's visible UX.
    if (scheduleType === 'recurring' && assigneeNames.length === 0) {
      showError('Please assign this chore to at least one person.');
      return;
    }
    if (scheduleType === 'recurring' && neverRecur) {
      showError('Recurring chores must have a recurrence pattern selected.');
      return;
    }
    if (
      scheduleType === 'recurring' &&
      !neverRecur &&
      recurrencePattern === 'weekly' &&
      recurrenceDays.length === 0
    ) {
      showError('Please select at least one day for this schedule.');
      return;
    }
    if (recurrencePattern === 'custom' && !neverRecur && monthlyRules.length === 0) {
      showError('Please configure the custom recurrence rule.');
      return;
    }
    if (checklist.some(c => c.description.trim() === '')) {
      showError('You have an empty checklist step. Fill it in or remove it before saving.');
      return;
    }

    const isRecurring = scheduleType === 'recurring';
    const draft: SetupChoreDraft = {
      name: trimmed,
      icon: icon ?? '',
      description: description.trim(),
      effort_level: effortLevel,
      reward_points: rewardPoints,
      requires_photo: requiresPhoto,
      // Mirrors create.tsx: requiresApproval = rewardPoints > 0.
      requires_approval: rewardPoints > 0,
      schedule_type: scheduleType,
      recurrence_pattern: isRecurring ? recurrencePattern : '',
      recurrence_days: isRecurring && recurrencePattern === 'weekly' ? recurrenceDays : [],
      monthly_days: isRecurring && recurrencePattern === 'monthly' ? monthlyDays : [],
      monthly_rules: isRecurring && recurrencePattern === 'custom' ? monthlyRules : [],
      recurrence_interval: isRecurring ? recurrenceInterval : 1,
      // On-request chores carry their nudge cadence (preserved from the preset);
      // recurring chores don't use it.
      reminder_interval: isRecurring ? undefined : reminderInterval,
      start_date: startDate,
      never_recur: neverRecur,
      complete_by_time: completeByTime,
      room: room === 'Custom' ? customRoom || 'General' : room || 'General',
      category: category === 'Custom' ? customCategory || 'General' : category || 'General',
      checklist: checklist
        .filter(c => c.description.trim() !== '')
        .map((c, i) => ({ description: c.description.trim(), order: i })),
      // on-request chores carry no assignments — assigned from Requests.
      assignments: isRecurring
        ? assigneeNames.map((memberName, i) => ({
            name: memberName,
            rotation_order: rotationMode === 'rotate' ? i : 0,
          }))
        : [],
    };

    Sentry.addBreadcrumb({ category: 'setup.chore-editor', message: 'chore saved', level: 'info' });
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
        <SafeAreaView style={styles.container} edges={['top']}>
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

            <ScrollView
              contentContainerStyle={styles.body}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Bryson UR #13: top-of-form escape hatch for the blank
                  create-your-own flow — jump back to the preset suggestions. */}
              {!initial && onStartFromSuggestion ? (
                <Pressable
                  onPress={onStartFromSuggestion}
                  style={styles.startFromSuggestion}
                  accessibilityRole="button"
                  accessibilityLabel="Start from suggestion"
                >
                  <Ionicons name="bulb-outline" size={18} color={Colors.primary} />
                  <Text variant="body" weight="semiBold" color={Colors.primary}>
                    Start from suggestion
                  </Text>
                </Pressable>
              ) : null}

              {/* ---- Section 1: Name & Description ---- */}
              <View style={styles.formSection}>
                <Text variant="h3" style={styles.sectionTitle}>
                  Name & Description
                </Text>

                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Name <Text style={styles.required}>*</Text>
                  </Text>
                  <TextInput
                    value={name}
                    onChangeText={t => {
                      setName(t);
                      if (t.trim()) setError(null);
                    }}
                    placeholder="e.g. Clean Kitchen"
                    autoCapitalize="sentences"
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Icon
                  </Text>
                  <View style={styles.iconRow}>
                    <Pressable
                      onPress={() => setEmojiPickerVisible(true)}
                      style={styles.iconSelector}
                      accessibilityRole="button"
                      accessibilityLabel="Change icon"
                    >
                      {icon ? (
                        <Text style={styles.iconDisplay}>{icon}</Text>
                      ) : (
                        <Ionicons name="add-circle-outline" size={28} color={Colors.textTertiary} />
                      )}
                    </Pressable>
                    <Pressable
                      onPress={() => setEmojiPickerVisible(true)}
                      style={styles.iconLabelArea}
                    >
                      <Text variant="body" color={icon ? Colors.primary : Colors.textTertiary}>
                        {icon ? 'Change Icon' : 'Choose an icon'}
                      </Text>
                    </Pressable>
                    {icon ? (
                      <Pressable onPress={() => setIcon(null)} hitSlop={8}>
                        <Ionicons name="close-circle" size={20} color={Colors.error} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Description
                  </Text>
                  <TextInput
                    value={description}
                    onChangeText={setDescription}
                    placeholder="Add steps or details..."
                    autoCapitalize="sentences"
                    multiline
                    inputAccessoryViewID={DESCRIPTION_ACCESSORY_ID}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Room
                  </Text>
                  <View style={styles.pillRow}>
                    {ROOMS.map(r => (
                      <Pressable
                        key={r}
                        onPress={() => {
                          setRoom(room === r ? '' : r);
                          if (r !== 'Custom') setCustomRoom('');
                        }}
                        style={[styles.pill, room === r && styles.pillActive]}
                      >
                        <Text
                          variant="caption"
                          weight={room === r ? 'semiBold' : 'regular'}
                          color={room === r ? Colors.white : Colors.textSecondary}
                        >
                          {r}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {room === 'Custom' ? (
                    <TextInput
                      value={customRoom}
                      onChangeText={setCustomRoom}
                      placeholder="Enter custom room..."
                      autoCapitalize="sentences"
                    />
                  ) : null}
                </View>

                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Category
                  </Text>
                  <View style={styles.pillRow}>
                    {CATEGORIES.map(c => (
                      <Pressable
                        key={c}
                        onPress={() => {
                          setCategory(category === c ? '' : c);
                          if (c !== 'Custom') setCustomCategory('');
                        }}
                        style={[styles.pill, category === c && styles.pillActive]}
                      >
                        <Text
                          variant="caption"
                          weight={category === c ? 'semiBold' : 'regular'}
                          color={category === c ? Colors.white : Colors.textSecondary}
                        >
                          {c}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {category === 'Custom' ? (
                    <TextInput
                      value={customCategory}
                      onChangeText={setCustomCategory}
                      placeholder="Enter custom category..."
                      autoCapitalize="sentences"
                    />
                  ) : null}
                </View>
              </View>

              {/* ---- Section 2: Points & Effort ---- */}
              <View style={styles.formSection}>
                <Text variant="h3" style={styles.sectionTitle}>
                  Points & Effort
                </Text>

                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Effort Level
                  </Text>
                  <View style={styles.effortRow}>
                    {EFFORT_OPTIONS.map(opt => {
                      const active = effortLevel === opt.value;
                      return (
                        <Pressable
                          key={opt.value}
                          onPress={() => setEffortLevel(opt.value)}
                          style={[
                            styles.effortButton,
                            active && { backgroundColor: opt.color, borderColor: opt.color },
                          ]}
                        >
                          <Text
                            variant="body"
                            weight={active ? 'semiBold' : 'medium'}
                            color={active ? Colors.white : Colors.textSecondary}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Reward Points
                  </Text>
                  <PointStepper value={rewardPoints} onChange={setRewardPoints} />
                  {rewardPoints > 0 ? (
                    <View style={styles.infoRow}>
                      <Ionicons name="information-circle-outline" size={16} color={Colors.info} />
                      <Text variant="caption" color={Colors.info} style={styles.infoText}>
                        Chores with points auto-require approval
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>

              {/* ---- Section 3: Requirements ---- */}
              <View style={styles.formSection}>
                <Text variant="h3" style={styles.sectionTitle}>
                  Requirements
                </Text>

                <View style={styles.toggleRow}>
                  <View style={styles.toggleTextArea}>
                    <Ionicons name="camera-outline" size={20} color={Colors.textSecondary} />
                    <Text variant="body" style={styles.toggleLabel}>
                      Require photo proof for completion
                    </Text>
                  </View>
                  <ToggleSwitch value={requiresPhoto} onValueChange={setRequiresPhoto} />
                </View>

                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Checklist Steps
                  </Text>
                  {/* QA-9 #13: drag-to-reorder (≡) replaces the up/down arrows. */}
                  <ChecklistReorderList
                    items={checklist}
                    onChangeText={updateChecklistItem}
                    onRemove={removeChecklistItem}
                    onReorder={next => setChecklist(next.map((it, i) => ({ ...it, order: i })))}
                  />
                  <Pressable onPress={addChecklistItem} style={styles.addStepButton}>
                    <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
                    <Text variant="body" weight="medium" color={Colors.primary}>
                      Add Step
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* ---- Section 4: Schedule ---- */}
              <View style={styles.formSection}>
                <View style={styles.labelRow}>
                  <Text variant="h3" style={styles.sectionTitle}>
                    Schedule
                  </Text>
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
                  onChange={value => {
                    setScheduleType(value);
                    if (value === 'on_request') {
                      setRotationMode('same');
                      setNeverRecur(true);
                    } else {
                      setNeverRecur(false);
                    }
                  }}
                  fullWidth
                />

                <RecurrenceConfig
                  scheduleType={scheduleType}
                  recurrencePattern={recurrencePattern}
                  recurrenceInterval={recurrenceInterval}
                  recurrenceDays={recurrenceDays}
                  completeByTime={completeByTime}
                  monthlyDays={monthlyDays}
                  monthlyRules={monthlyRules}
                  startDate={startDate}
                  onChangeStartDate={setStartDate}
                  neverRecur={neverRecur}
                  onChangeNeverRecur={setNeverRecur}
                  onChangePattern={p => setRecurrencePattern(p as RecurrencePattern)}
                  onChangeInterval={setRecurrenceInterval}
                  onChangeDays={setRecurrenceDays}
                  onChangeTime={setCompleteByTime}
                  onChangeMonthlyDays={setMonthlyDays}
                  onChangeMonthlyRules={setMonthlyRules}
                />

                {scheduleType === 'recurring' && !neverRecur ? (
                  <SchedulePreview
                    scheduleType={scheduleType}
                    recurrencePattern={recurrencePattern}
                    recurrenceDays={recurrenceDays}
                    recurrenceInterval={recurrenceInterval}
                    monthlyDays={monthlyDays}
                    monthlyRules={monthlyRules}
                  />
                ) : null}
              </View>

              {/* ---- Section 5: Assignees ---- */}
              {scheduleType === 'on_request' ? (
                <View style={styles.formSection}>
                  <Text variant="h3" style={styles.sectionTitle}>
                    Assignees
                  </Text>
                  <View style={styles.infoRow}>
                    <Ionicons name="information-circle-outline" size={16} color={Colors.info} />
                    <Text variant="caption" color={Colors.info} style={styles.infoText}>
                      On-request chores are assigned from the Requests page. Save this chore, then
                      open Requests to send it to household members.
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={styles.formSection}>
                  <Text variant="h3" style={styles.sectionTitle}>
                    Assignees
                  </Text>

                  {/* QA-Bryson #6: always visible (was gated on 2+
                      assignees), defaulting to Same Schedule — kept in
                      lockstep with the /chores create + edit forms. */}
                  {scheduleType === 'recurring' ? (
                    <View style={styles.rotationContainer}>
                      <Text variant="caption" color={Colors.textSecondary}>
                        Assignment Mode
                      </Text>
                      <View style={styles.rotationSegmentedControl}>
                        <Pressable
                          onPress={() => setRotationMode('same')}
                          style={[
                            styles.rotationSegmentButton,
                            rotationMode === 'same' && styles.rotationSegmentButtonActive,
                          ]}
                        >
                          <Ionicons
                            name="people-outline"
                            size={16}
                            color={rotationMode === 'same' ? Colors.primary : Colors.textSecondary}
                          />
                          <Text
                            variant="body"
                            weight={rotationMode === 'same' ? 'semiBold' : 'medium'}
                            color={rotationMode === 'same' ? Colors.primary : Colors.textSecondary}
                          >
                            Same Schedule
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setRotationMode('rotate')}
                          style={[
                            styles.rotationSegmentButton,
                            rotationMode === 'rotate' && styles.rotationSegmentButtonActive,
                          ]}
                        >
                          <Ionicons
                            name="swap-horizontal-outline"
                            size={16}
                            color={
                              rotationMode === 'rotate' ? Colors.primary : Colors.textSecondary
                            }
                          />
                          <Text
                            variant="body"
                            weight={rotationMode === 'rotate' ? 'semiBold' : 'medium'}
                            color={
                              rotationMode === 'rotate' ? Colors.primary : Colors.textSecondary
                            }
                          >
                            Rotate
                          </Text>
                        </Pressable>
                      </View>
                      <View style={styles.infoRow}>
                        <Ionicons name="information-circle-outline" size={16} color={Colors.info} />
                        <Text variant="caption" color={Colors.info} style={styles.infoText}>
                          {rotationMode === 'same'
                            ? 'All selected members will be assigned every time.'
                            : 'Members take turns in order each cycle.'}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {members.length === 0 ? (
                    <Text
                      variant="caption"
                      color={Colors.textTertiary}
                      style={styles.emptyAssignees}
                    >
                      No household members found
                    </Text>
                  ) : (
                    <View style={styles.assigneeListContainer}>
                      {members.map(m => {
                        const selected = assigneeNames.includes(m.name);
                        return (
                          <Pressable
                            key={m.name}
                            onPress={() => toggleAssignee(m.name)}
                            style={[styles.assigneeRow, selected && styles.assigneeRowActive]}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: selected }}
                          >
                            <Avatar name={m.name} size="sm" backgroundColor={m.avatar_color} />
                            <Text variant="body" style={styles.assigneeName}>
                              {m.name}
                            </Text>
                            <Ionicons
                              name={selected ? 'checkbox' : 'square-outline'}
                              size={24}
                              color={selected ? Colors.primary : Colors.textTertiary}
                            />
                          </Pressable>
                        );
                      })}
                    </View>
                  )}

                  {assigneeNames.length >= 2 && rotationMode === 'rotate' ? (
                    <View style={styles.assigneeOrderSection}>
                      <View style={styles.rotationOrderHeader}>
                        <Text variant="caption" color={Colors.textSecondary}>
                          Rotation Order
                        </Text>
                        {/* QA-Bryson #7: shuffle the rotation order randomly. */}
                        <Pressable
                          onPress={() => setAssigneeNames(shuffleDifferent(assigneeNames))}
                          style={styles.randomizeButton}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel="Randomize rotation order"
                        >
                          <Ionicons name="shuffle-outline" size={16} color={Colors.primary} />
                          <Text variant="caption" weight="medium" color={Colors.primary}>
                            Randomize
                          </Text>
                        </Pressable>
                      </View>
                      <RotationOrderList
                        value={assigneeNames}
                        profiles={memberProfiles}
                        onChange={setAssigneeNames}
                      />
                    </View>
                  ) : null}
                </View>
              )}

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

          {/* QA-6 Issue 1 + 3: explainer, EmojiPicker and ConfirmDialog must
              be DESCENDANTS of the editor's PortalSafeModal, or on iOS they
              can't present over the open editor. */}
          <ChoreSchedulingExplainer
            visible={explainerVisible}
            onDismiss={() => setExplainerVisible(false)}
          />

          <EmojiPicker
            visible={emojiPickerVisible}
            onClose={() => setEmojiPickerVisible(false)}
            onSelect={emoji => {
              setIcon(emoji);
              setEmojiPickerVisible(false);
            }}
            categories={CHORE_ICON_CATEGORIES}
            title="Choose a chore icon"
            selectedEmoji={icon ?? undefined}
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

          {/* QA-10 Item 2: feedback FAB rendered INSIDE the editor's
              PortalSafeModal so its feedback modal presents over the open
              editor on iOS (the QA-6 Issue 1/3 sibling-nesting fix — a
              root-mounted FAB's modal can't stack over the editor modal).
              Anon-session relay already supported. */}
          <FeedbackButton />

          {/* QA-9 #10: validation errors as a visible popup (over the editor). */}
          <Toast
            message={error ?? ''}
            type="error"
            visible={errorToastVisible}
            onHide={() => setErrorToastVisible(false)}
          />

          {/* PR-FIX-4: keyboard-dismiss for the multiline Description (iOS has no
              Return "Done" on multiline). Mounted inside the editor's
              PortalSafeModal so the accessory attaches in the same native
              window as the input. */}
          <KeyboardDoneAccessory nativeID={DESCRIPTION_ACCESSORY_ID} />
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
  headerTitle: { flex: 1 },
  body: {
    padding: Spacing.md,
    gap: Spacing.sm,
  },

  // -- Start from suggestion (Bryson UR #13) ---------------------------------
  startFromSuggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    minHeight: 44,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderStyle: 'dashed',
  },

  // -- Section card (mirrors create.tsx formSection) ------------------------
  formSection: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...Shadows.sm,
  } as ViewStyle,
  sectionTitle: { marginBottom: 4 },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  fieldGroup: { gap: 6 },
  required: { color: Colors.error },

  // -- Icon -----------------------------------------------------------------
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  iconSelector: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
  },
  iconDisplay: { fontSize: 28, lineHeight: 34 },
  iconLabelArea: { flex: 1 },

  // -- Pills (Room / Category) ----------------------------------------------
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  pill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillActive: { backgroundColor: Colors.primary },

  // -- Effort ---------------------------------------------------------------
  effortRow: { flexDirection: 'row', gap: Spacing.xs },
  effortButton: {
    flex: 1,
    height: 48,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // -- Info row -------------------------------------------------------------
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  infoText: { flex: 1 },

  // -- Toggle ---------------------------------------------------------------
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
  },
  toggleTextArea: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flex: 1,
    marginRight: Spacing.sm,
  },
  toggleLabel: { flex: 1 },

  // -- Checklist ------------------------------------------------------------
  checklistItemRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  checklistNumber: { width: 20, textAlign: 'center' },
  checklistInput: { flex: 1 },
  checklistIconBtn: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addStepButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    minHeight: 44,
    paddingVertical: Spacing.xs,
  },

  // -- Assignees ------------------------------------------------------------
  assigneeListContainer: { gap: Spacing.xs },
  assigneeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 52,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    borderRadius: BorderRadius.sm,
  },
  assigneeRowActive: { backgroundColor: Colors.primaryTint10 },
  assigneeName: { flex: 1 },
  emptyAssignees: { fontStyle: 'italic', paddingVertical: Spacing.xs },
  assigneeOrderSection: { marginTop: Spacing.sm, gap: Spacing.xs },
  rotationOrderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  randomizeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xxs,
  },

  // -- Rotation mode --------------------------------------------------------
  rotationContainer: { gap: 6, marginTop: Spacing.xs },
  rotationSegmentedControl: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: 4,
  },
  rotationSegmentButton: {
    flex: 1,
    height: 44,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  rotationSegmentButtonActive: {
    backgroundColor: Colors.surface,
    ...Shadows.sm,
  } as ViewStyle,

  // -- Footer ---------------------------------------------------------------
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  footerButton: { flex: 1 },
});
