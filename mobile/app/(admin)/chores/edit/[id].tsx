import React, { useState, useCallback, useEffect } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, StatusBar, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Colors,
  Spacing,
  BorderRadius,
  Shadows,
  CHORE_ICON_CATEGORIES,
  Layout,
} from '../../../../src/constants';
import { useChoreStore, useProfileStore } from '../../../../src/stores';
import { useStackedButtonPair, useUnsavedChangesGuard } from '../../../../src/hooks';
import { apiErrorAlert } from '../../../../src/utils/apiErrorAlert';
import { shuffleDifferent } from '../../../../src/utils/shuffle';
import {
  RecurrenceConfig,
  SchedulePreview,
  ChoreStatusText,
  RotationOrderList,
  ChoreSchedulingExplainer,
  ChecklistReorderList,
} from '../../../../src/components/chores';
import {
  Avatar,
  Button,
  ConfirmDialog,
  EmojiPicker,
  PointStepper,
  TextInput,
  Toast,
  ToggleSwitch,
} from '../../../../src/components/ui';
import type {
  ScheduleType,
  RecurrencePattern,
  ChecklistItem,
  ChoreAssignment,
  MonthlyRule,
} from '../../../../src/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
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

const EFFORT_OPTIONS: {
  value: 1 | 2 | 3;
  label: string;
  color: string;
  defaultPts: number;
}[] = [
  { value: 1, label: 'Easy', color: Colors.success, defaultPts: 5 },
  { value: 2, label: 'Medium', color: Colors.warning, defaultPts: 15 },
  { value: 3, label: 'Hard', color: Colors.error, defaultPts: 30 },
];

const SCHEDULE_TYPES: { value: ScheduleType; label: string }[] = [
  { value: 'recurring', label: 'Recurring' },
  { value: 'on_request', label: 'On-Request' },
];

// ===========================================================================
// Screen
// ===========================================================================
export default function EditChoreScreen() {
  const stackFooter = useStackedButtonPair();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const updateChore = useChoreStore(s => s.updateChore);
  const deleteChore = useChoreStore(s => s.deleteChore);
  const profiles = useProfileStore(s => s.profiles);

  const chore = chores.find(c => c.id === id);

  // Check if this chore has active instances (for rotation warning)
  const hasActiveInstances = choreInstances.some(
    ci => ci.choreId === id && (ci.status === 'incomplete' || ci.status === 'upcoming')
  );

  // ---- Form state ----------------------------------------------------------
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [room, setRoom] = useState('');
  const [customRoom, setCustomRoom] = useState('');
  const [category, setCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [effortLevel, setEffortLevel] = useState<1 | 2 | 3>(2);
  const [rewardPoints, setRewardPoints] = useState(15);
  const [requiresPhoto, setRequiresPhoto] = useState(false);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [scheduleType, setScheduleType] = useState<ScheduleType>('recurring');
  const [recurrencePattern, setRecurrencePattern] = useState<RecurrencePattern>('weekly');
  const [recurrenceInterval, setRecurrenceInterval] = useState(1);
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [monthlyDays, setMonthlyDays] = useState<number[]>([1]);
  // Phase 3 hotfix 6 (Items 2+3): custom recurrence rules start empty.
  // Edit screen still hydrates from chore.monthlyRules below if the chore
  // already had rules saved — only new edits land in the empty state.
  const [monthlyRules, setMonthlyRules] = useState<MonthlyRule[]>([]);
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });
  const [neverRecur, setNeverRecur] = useState(false);
  const [completeByTime, setCompleteByTime] = useState('23:59');
  const [icon, setIcon] = useState<string | null>(null);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [nameError, setNameError] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'error'>('success');
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  // Pending swap captured when hasActiveInstances triggers a reorder
  // warning. The ConfirmDialog below fires it on confirm.
  const [pendingReorder, setPendingReorder] = useState<(() => void) | null>(null);
  const [rotationMode, setRotationMode] = useState<'same' | 'rotate'>('same');
  const [submitting, setSubmitting] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // QA-5 Item 7: Schedule explainer (i) — was added to create/detail/setup
  // in QA-2 #221 but missed here.
  const [explainerVisible, setExplainerVisible] = useState(false);
  // QA-5 Item 3: only autofocus the custom room/category input when the
  // user actively taps "Custom" — NOT when an existing chore's custom
  // value pre-fills the field on load (that popped the keyboard
  // unprompted). Starts false; the Custom pill onPress flips it true.
  const [roomCustomFocus, setRoomCustomFocus] = useState(false);
  const [categoryCustomFocus, setCategoryCustomFocus] = useState(false);
  // QA-5 Item 4: footer delete confirmation.
  const [confirmDeleteVisible, setConfirmDeleteVisible] = useState(false);

  // ---- Pre-fill from existing chore ----------------------------------------
  useEffect(() => {
    if (chore && !loaded) {
      setName(chore.name);
      setIcon(chore.icon ?? null);
      setDescription(chore.description);
      if (ROOMS.includes(chore.room)) {
        setRoom(chore.room);
      } else {
        setRoom('Custom');
        setCustomRoom(chore.room);
      }
      if (CATEGORIES.includes(chore.category)) {
        setCategory(chore.category);
      } else {
        setCategory('Custom');
        setCustomCategory(chore.category);
      }
      setEffortLevel(chore.effortLevel);
      setRewardPoints(chore.rewardPoints);
      setRequiresPhoto(chore.requiresPhoto);
      setChecklist([...chore.checklist]);
      setScheduleType(chore.scheduleType);
      setRecurrencePattern(chore.recurrencePattern ?? 'weekly');
      setRecurrenceInterval(chore.recurrenceInterval);
      setRecurrenceDays([...chore.recurrenceDays]);
      setMonthlyDays(chore.monthlyDays?.length ? [...chore.monthlyDays] : [1]);
      setMonthlyRules(chore.monthlyRules);
      setCompleteByTime(chore.completeByTime);
      // Phase 3 hotfix 6 (Item 4): Reminder Interval per-chore override
      // removed — backend keeps the stored value untouched on update.
      // δ-3 #11 pre-fill — backend defaults are sane (start_date backfilled
      // from created_at on the migration; never_recur=false).
      if (chore.startDate) setStartDate(chore.startDate);
      setNeverRecur(chore.neverRecur);
      // Pre-populate assignees
      const sorted = [...chore.assignments].sort((a, b) => a.rotationOrder - b.rotationOrder);
      setSelectedAssignees(sorted.map(a => a.profileId));
      const hasRotation = chore.assignments.some(a => a.rotationOrder > 0);
      setRotationMode(hasRotation ? 'rotate' : 'same');
      setLoaded(true);
    }
  }, [chore, loaded]);

  // Diff against the loaded chore. Shallow per-field comparison covers
  // every editable surface; arrays use length + every() for stability.
  const isDirty =
    loaded &&
    !!chore &&
    !submitting &&
    (name !== chore.name ||
      description !== chore.description ||
      icon !== (chore.icon ?? null) ||
      effortLevel !== chore.effortLevel ||
      rewardPoints !== chore.rewardPoints ||
      requiresPhoto !== chore.requiresPhoto ||
      scheduleType !== chore.scheduleType ||
      recurrencePattern !== (chore.recurrencePattern ?? 'weekly') ||
      completeByTime !== chore.completeByTime ||
      checklist.length !== chore.checklist.length ||
      recurrenceDays.length !== chore.recurrenceDays.length ||
      selectedAssignees.length !== chore.assignments.length);
  useUnsavedChangesGuard(isDirty);

  // ---- Checklist handlers --------------------------------------------------
  const addChecklistItem = useCallback(() => {
    const newItem: ChecklistItem = {
      id: `cl-edit-${Date.now()}`,
      description: '',
      order: checklist.length,
    };
    setChecklist(prev => [...prev, newItem]);
  }, [checklist.length]);

  const updateChecklistItem = useCallback((itemId: string, text: string) => {
    setChecklist(prev =>
      prev.map(item => (item.id === itemId ? { ...item, description: text } : item))
    );
  }, []);

  const removeChecklistItem = useCallback((itemId: string) => {
    setChecklist(prev =>
      prev.filter(item => item.id !== itemId).map((item, i) => ({ ...item, order: i }))
    );
  }, []);

  // ---- Assignee toggle handler --------------------------------------------
  const toggleAssignee = useCallback((profileId: string) => {
    setSelectedAssignees(prev =>
      prev.includes(profileId) ? prev.filter(pid => pid !== profileId) : [...prev, profileId]
    );
  }, []);

  // Phase 3 hotfix 8 Item 1: drag-reorder commits through this guard.
  // Preserves the existing pendingReorder/ConfirmDialog pattern from
  // the prior arrow-button stepper — if the chore has active instances,
  // the reorder is staged for confirmation. The visual reorder inside
  // DraggableFlatList animates but the `value` prop won't update until
  // confirm fires, so the row snaps back if the user cancels.
  const handleRotationOrderChange = useCallback(
    (next: string[]) => {
      if (hasActiveInstances) {
        setPendingReorder(() => () => setSelectedAssignees(next));
      } else {
        setSelectedAssignees(next);
      }
    },
    [hasActiveInstances]
  );

  // ---- Validate & Save ----------------------------------------------------
  const handleSave = useCallback(async () => {
    if (!name.trim()) {
      setNameError('Chore name is required');
      return;
    }
    setNameError('');

    // QA Wave 3 #18: recurring + Never is logically incoherent — backend
    // accepts it but generates zero instances, leaving the chore unusable.
    if (scheduleType === 'recurring' && neverRecur) {
      setToastMessage('Recurring chores must have a recurrence pattern selected.');
      setToastType('error');
      setToastVisible(true);
      return;
    }

    // Weekly chores must have at least one day picked, otherwise the
    // backend's instance generator silently produces zero rows.
    // δ-3 #10: bi_weekly enum dropped — every-other-week is now expressed
    // as weekly + recurrenceInterval=2 with the same validation.
    if (
      scheduleType === 'recurring' &&
      !neverRecur &&
      recurrencePattern === 'weekly' &&
      recurrenceDays.length === 0
    ) {
      setToastMessage('Please select at least one day for this schedule.');
      setToastType('error');
      setToastVisible(true);
      return;
    }

    // Phase 3 hotfix 6 (Items 2+3): custom recurrence rules must have at
    // least one rule configured — mirror of create.tsx validation.
    if (recurrencePattern === 'custom' && !neverRecur && monthlyRules.length === 0) {
      setToastMessage('Please configure the custom recurrence rule.');
      setToastType('error');
      setToastVisible(true);
      return;
    }

    // Empty checklist steps were previously silently dropped on save. See
    // create.tsx for the matching guard.
    if (checklist.some(c => c.description.trim() === '')) {
      setToastMessage('You have an empty checklist step. Fill it in or remove it before saving.');
      setToastType('error');
      setToastVisible(true);
      return;
    }

    if (!id) return;

    const requiresApproval = rewardPoints > 0;

    // Build assignments from selected assignees
    const assignments: ChoreAssignment[] = selectedAssignees.map((profileId, index) => ({
      profileId,
      rotationOrder: rotationMode === 'rotate' ? index : 0,
      timesAssigned: chore?.assignments.find(a => a.profileId === profileId)?.timesAssigned ?? 0,
      lastAssigned: chore?.assignments.find(a => a.profileId === profileId)?.lastAssigned ?? null,
    }));

    setSubmitting(true);
    try {
      await updateChore(id, {
        name: name.trim(),
        icon,
        description: description.trim(),
        effortLevel,
        rewardPoints,
        requiresPhoto,
        requiresApproval,
        scheduleType,
        recurrencePattern: scheduleType === 'recurring' ? recurrencePattern : null,
        recurrenceDays: scheduleType === 'recurring' ? recurrenceDays : [],
        monthlyDays: recurrencePattern === 'monthly' ? monthlyDays : [1],
        monthlyRules: recurrencePattern === 'custom' ? monthlyRules : [],
        recurrenceInterval: scheduleType === 'recurring' ? recurrenceInterval : 0,
        startDate,
        neverRecur,
        completeByTime,
        oneTimeDate: null,
        // Phase 3 hotfix 6 (Item 4): preserve the existing stored value
        // since the per-chore picker is removed. Backend defaults the
        // field on insert so unset is safe; on update, sending the loaded
        // value keeps existing chores unchanged.
        reminderInterval: chore?.reminderInterval ?? 'weekly',
        room: room === 'Custom' ? customRoom || 'General' : room || 'General',
        category: category === 'Custom' ? customCategory || 'General' : category || 'General',
        checklist: checklist.filter(c => c.description.trim() !== ''),
        assignments,
      });
      setToastMessage('Chore updated successfully!');
      setToastType('success');
      setToastVisible(true);
      // No setSubmitting(false) on success — the screen unmounts via the
      // setTimeout below. Re-enabling earlier opens a 500ms double-tap
      // window that could fire two PATCHes (mirrors create.tsx).
      setTimeout(() => router.back(), 500);
    } catch (err) {
      apiErrorAlert(err, 'Failed to update chore');
      setSubmitting(false);
    }
  }, [
    name,
    icon,
    description,
    effortLevel,
    rewardPoints,
    requiresPhoto,
    scheduleType,
    recurrencePattern,
    recurrenceInterval,
    recurrenceDays,
    monthlyDays,
    monthlyRules,
    startDate,
    neverRecur,
    completeByTime,
    room,
    customRoom,
    category,
    customCategory,
    checklist,
    selectedAssignees,
    rotationMode,
    chore,
    id,
    updateChore,
    router,
  ]);

  // =========================================================================
  // Not found
  // =========================================================================
  if (!chore) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.headerButton}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={24} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle} maxFontSizeMultiplier={Layout.headerTitleMaxFontScale}>
            Edit Chore
          </Text>
          <View style={styles.headerButton} />
        </View>
        <View style={styles.notFound}>
          <Ionicons name="alert-circle-outline" size={48} color={Colors.textTertiary} />
          <Text style={styles.notFoundText}>Chore not found</Text>
        </View>
      </SafeAreaView>
    );
  }

  // =========================================================================
  // Pre-fill gate (smoke nav, NAV_DOUBLE_TRANSITION_RECON Item A)
  // =========================================================================
  // The pre-fill effect above populates ~20 fields AFTER first paint, so the
  // screen used to present the EMPTY form and then snap to the loaded chore
  // mid-push — reading as a second transition. Hold the form off until
  // `loaded`: the pushed frame shows the stable header chrome, and the first
  // meaningful paint is the populated form in one frame. Nothing about what
  // loads (or the state shape) changes — only when it first paints. The
  // create screen has no pre-fill/loaded gate and is untouched.
  if (!loaded) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.headerButton}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={24} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle} maxFontSizeMultiplier={Layout.headerTitleMaxFontScale}>
            Edit Chore
          </Text>
          <View style={styles.headerButton} />
        </View>
      </SafeAreaView>
    );
  }

  // =========================================================================
  // Render
  // =========================================================================
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.headerButton}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Ionicons name="close" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle} maxFontSizeMultiplier={Layout.headerTitleMaxFontScale}>
          Edit Chore
        </Text>
        <View style={styles.headerButton} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Bryson #1 chore-level status — under the header so it reads as
            a status summary for the chore being edited. */}
        {chore?.statusSummary ? (
          <View style={styles.statusSummaryRow}>
            <ChoreStatusText statusSummary={chore.statusSummary} variant="bodySmall" />
          </View>
        ) : null}

        {/* ---- Section 1: Name & Description ---- */}
        <View style={styles.formSection}>
          <Text style={styles.sectionTitle}>Name & Description</Text>

          {/* Name */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>
              Name <Text style={styles.required}>*</Text>
            </Text>
            <TextInput
              value={name}
              onChangeText={t => {
                setName(t);
                if (t.trim()) setNameError('');
              }}
              placeholder="e.g. Clean Kitchen"
              autoCapitalize="sentences"
              error={nameError || undefined}
            />
          </View>

          {/* Icon */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Icon</Text>
            <View style={styles.iconRow}>
              <Pressable onPress={() => setEmojiPickerVisible(true)} style={styles.iconSelector}>
                {icon ? (
                  <Text style={styles.iconDisplay}>{icon}</Text>
                ) : (
                  <Ionicons name="add-circle-outline" size={28} color={Colors.textTertiary} />
                )}
              </Pressable>
              <Pressable onPress={() => setEmojiPickerVisible(true)} style={styles.iconLabelArea}>
                <Text style={icon ? styles.iconLabelSelected : styles.iconPlaceholderText}>
                  {icon ? 'Change Icon' : 'Choose an icon'}
                </Text>
              </Pressable>
              {icon && (
                <Pressable onPress={() => setIcon(null)} hitSlop={8}>
                  <Ionicons name="close-circle" size={20} color={Colors.error} />
                </Pressable>
              )}
            </View>
          </View>

          {/* Description */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Description</Text>
            <View style={styles.textAreaContainer}>
              <TextInput
                bare
                style={styles.textArea}
                value={description}
                onChangeText={setDescription}
                placeholder="Add steps or details..."
                multiline
                numberOfLines={3}
                textAlignVertical="top"
              />
            </View>
          </View>

          {/* Room */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Room</Text>
            <View style={styles.pillRow}>
              {ROOMS.map(r => (
                <Pressable
                  key={r}
                  onPress={() => {
                    if (r === 'Custom' && room !== 'Custom') setRoomCustomFocus(true);
                    setRoom(room === r ? '' : r);
                    if (r !== 'Custom') setCustomRoom('');
                  }}
                  style={[styles.pill, room === r && styles.pillActive]}
                >
                  <Text style={[styles.pillText, room === r && styles.pillTextActive]}>{r}</Text>
                </Pressable>
              ))}
            </View>
            {room === 'Custom' && (
              <View style={styles.textInputContainer}>
                <TextInput
                  bare
                  style={styles.textInput}
                  placeholder="Enter custom room"
                  value={customRoom}
                  onChangeText={setCustomRoom}
                  autoFocus={roomCustomFocus}
                />
              </View>
            )}
          </View>

          {/* Category */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Category</Text>
            <View style={styles.pillRow}>
              {CATEGORIES.map(c => (
                <Pressable
                  key={c}
                  onPress={() => {
                    if (c === 'Custom' && category !== 'Custom') setCategoryCustomFocus(true);
                    setCategory(category === c ? '' : c);
                    if (c !== 'Custom') setCustomCategory('');
                  }}
                  style={[styles.pill, category === c && styles.pillActive]}
                >
                  <Text style={[styles.pillText, category === c && styles.pillTextActive]}>
                    {c}
                  </Text>
                </Pressable>
              ))}
            </View>
            {category === 'Custom' && (
              <View style={styles.textInputContainer}>
                <TextInput
                  bare
                  style={styles.textInput}
                  placeholder="Enter custom category"
                  value={customCategory}
                  onChangeText={setCustomCategory}
                  autoFocus={categoryCustomFocus}
                />
              </View>
            )}
          </View>
        </View>

        {/* ---- Section 2: Points & Effort ---- */}
        <View style={styles.formSection}>
          <Text style={styles.sectionTitle}>Points & Effort</Text>

          {/* Effort Level */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Effort Level</Text>
            <View style={styles.effortRow}>
              {EFFORT_OPTIONS.map(opt => (
                <Pressable
                  key={opt.value}
                  onPress={() => setEffortLevel(opt.value)}
                  style={[
                    styles.effortButton,
                    effortLevel === opt.value && {
                      backgroundColor: opt.color,
                      borderColor: opt.color,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.effortButtonText,
                      effortLevel === opt.value && styles.effortButtonTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Reward Points */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Reward Points</Text>
            <PointStepper value={rewardPoints} onChange={setRewardPoints} />
            {rewardPoints > 0 && (
              <View style={styles.infoRow}>
                <Ionicons name="information-circle-outline" size={16} color={Colors.info} />
                <Text style={styles.infoText}>Chores with points auto-require approval</Text>
              </View>
            )}
          </View>
        </View>

        {/* ---- Section 3: Requirements ---- */}
        <View style={styles.formSection}>
          <Text style={styles.sectionTitle}>Requirements</Text>

          {/* Require Photo */}
          <View style={styles.toggleRow}>
            <View style={styles.toggleTextArea}>
              <Ionicons name="camera-outline" size={20} color={Colors.textSecondary} />
              <Text style={styles.toggleLabel}>Require photo proof for completion</Text>
            </View>
            <ToggleSwitch value={requiresPhoto} onValueChange={setRequiresPhoto} />
          </View>

          {/* Checklist */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Checklist Steps</Text>
            {/* QA-9 #13: drag-to-reorder (≡) replaces the up/down arrows. */}
            <ChecklistReorderList
              items={checklist}
              onChangeText={updateChecklistItem}
              onRemove={removeChecklistItem}
              onReorder={next => setChecklist(next.map((it, i) => ({ ...it, order: i })))}
            />
            <Pressable onPress={addChecklistItem} style={styles.addStepButton}>
              <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
              <Text style={styles.addStepText}>Add Step</Text>
            </Pressable>
          </View>
        </View>

        {/* ---- Section 4: Schedule ---- */}
        <View style={styles.formSection}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle}>Schedule</Text>
            {/* QA-5 Item 7: tap to open the Chore Scheduling explainer
                (recurring vs on-request) — mirrors create.tsx. */}
            <Pressable
              onPress={() => setExplainerVisible(true)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="What does Schedule mean?"
            >
              <Ionicons name="information-circle-outline" size={18} color={Colors.textTertiary} />
            </Pressable>
          </View>

          {/* Schedule Type Segmented Control */}
          <View style={styles.segmentedControl}>
            {SCHEDULE_TYPES.map(st => (
              <Pressable
                key={st.value}
                onPress={() => {
                  setScheduleType(st.value);
                  if (st.value === 'on_request') setRotationMode('same');
                }}
                style={[
                  styles.segmentButton,
                  scheduleType === st.value && styles.segmentButtonActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    scheduleType === st.value && styles.segmentTextActive,
                  ]}
                >
                  {st.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* δ-3 #11: RecurrenceConfig renders for BOTH schedule types
              now — start_date picker + Never pill at the top, pattern
              picker hides when neverRecur is checked. */}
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

          {/* Phase 3 hotfix 6 (Item 4): per-chore Reminder Interval
              picker removed — see create.tsx for the matching note. */}

          {/* Schedule Preview */}
          {scheduleType === 'recurring' && !neverRecur && (
            <SchedulePreview
              scheduleType={scheduleType}
              recurrencePattern={recurrencePattern}
              recurrenceDays={recurrenceDays}
              recurrenceInterval={recurrenceInterval}
              monthlyDays={monthlyDays}
              monthlyRules={monthlyRules}
            />
          )}
        </View>

        {/* ---- Section 5: Assignees ---- */}
        {scheduleType === 'on_request' ? (
          <View style={styles.formSection}>
            <Text style={styles.sectionTitle}>Assignees</Text>
            <View style={styles.infoRow}>
              <Ionicons name="information-circle-outline" size={16} color={Colors.info} />
              <Text style={styles.infoText}>
                On-request chores are assigned from the Requests page, not here.
              </Text>
            </View>
          </View>
        ) : (
          <View style={styles.formSection}>
            <Text style={styles.sectionTitle}>Assignees</Text>

            {/* Same Schedule / Rotate toggle — at the top of the section. Hidden
                for the on-request branch above. QA-Bryson #6: always visible
                (was gated on 2+ assignees), defaulting to Same Schedule. */}
            {scheduleType === 'recurring' && (
              <View style={styles.rotationContainer}>
                <Text style={styles.fieldLabel}>Assignment Mode</Text>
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
                      style={[
                        styles.rotationSegmentText,
                        rotationMode === 'same' && styles.rotationSegmentTextActive,
                      ]}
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
                      color={rotationMode === 'rotate' ? Colors.primary : Colors.textSecondary}
                    />
                    <Text
                      style={[
                        styles.rotationSegmentText,
                        rotationMode === 'rotate' && styles.rotationSegmentTextActive,
                      ]}
                    >
                      Rotate
                    </Text>
                  </Pressable>
                </View>
                <View style={styles.infoRow}>
                  <Ionicons name="information-circle-outline" size={16} color={Colors.info} />
                  <Text style={styles.infoText}>
                    {rotationMode === 'same'
                      ? 'All selected members will be assigned every time.'
                      : 'Members take turns in order each cycle.'}
                  </Text>
                </View>
              </View>
            )}

            {profiles.length === 0 ? (
              <Text style={styles.emptyAssigneesText}>No household members found</Text>
            ) : (
              <View style={styles.assigneeListContainer}>
                {profiles.map(p => {
                  const isSelected = selectedAssignees.includes(p.id);
                  return (
                    <Pressable
                      key={p.id}
                      onPress={() => toggleAssignee(p.id)}
                      style={[styles.assigneeCheckRow, isSelected && styles.assigneeCheckRowActive]}
                    >
                      <Avatar
                        name={p.name}
                        size="sm"
                        backgroundColor={p.avatarColor}
                        imageUrl={p.avatarUrl}
                      />
                      <Text style={styles.assigneeCheckName}>{p.name}</Text>
                      <Ionicons
                        name={isSelected ? 'checkbox' : 'square-outline'}
                        size={24}
                        color={isSelected ? Colors.primary : Colors.textTertiary}
                      />
                    </Pressable>
                  );
                })}
              </View>
            )}

            {/* Rotation Order — drag-to-reorder when Rotate mode is active.
                Phase 3 hotfix 8 Item 1: replaces the per-row arrow-button
                stepper with a DraggableFlatList (long-press to grab + drag).
                Web falls back to arrow buttons inside RotationOrderList.
                Existing chore order pre-fills via setSelectedAssignees on
                load (see useEffect above) — drag-reorder mutates the same
                array and `chore.assignments` is rebuilt on save. */}
            {selectedAssignees.length >= 2 && rotationMode === 'rotate' && (
              <View style={styles.assigneeOrderSection}>
                <View style={styles.rotationOrderHeader}>
                  <Text style={styles.fieldLabel}>Rotation Order</Text>
                  {/* QA-Bryson #7: shuffle the rotation order randomly.
                      Routed through handleRotationOrderChange so the
                      active-instances confirm dialog still gates it. */}
                  <Pressable
                    onPress={() => handleRotationOrderChange(shuffleDifferent(selectedAssignees))}
                    style={styles.randomizeButton}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Randomize rotation order"
                  >
                    <Ionicons name="shuffle-outline" size={16} color={Colors.primary} />
                    <Text style={styles.randomizeText}>Randomize</Text>
                  </Pressable>
                </View>
                <RotationOrderList
                  value={selectedAssignees}
                  profiles={profiles}
                  onChange={handleRotationOrderChange}
                />
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* QA-5 Item 4: sticky footer — Save stays visible at the bottom of the
          viewport (was the last child inside the ScrollView), with a 50/50
          Delete alongside it, matching the QA-1 setup-editor footer. */}
      <View style={[styles.footer, stackFooter && styles.footerStacked]}>
        <View style={[styles.footerButton, stackFooter && styles.footerButtonStacked]}>
          <Button
            title="Delete"
            variant="ghost"
            fullWidth
            disabled={submitting}
            onPress={() => setConfirmDeleteVisible(true)}
          />
        </View>
        <View style={[styles.footerButton, stackFooter && styles.footerButtonStacked]}>
          <Button
            title={submitting ? 'Saving…' : 'Save Changes'}
            fullWidth
            disabled={submitting}
            onPress={handleSave}
          />
        </View>
      </View>

      <Toast
        message={toastMessage}
        type={toastType}
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
      <EmojiPicker
        visible={emojiPickerVisible}
        onClose={() => setEmojiPickerVisible(false)}
        onSelect={setIcon}
        categories={CHORE_ICON_CATEGORIES}
        title="Choose an Icon"
        selectedEmoji={icon ?? undefined}
      />
      <ChoreSchedulingExplainer
        visible={explainerVisible}
        onDismiss={() => setExplainerVisible(false)}
      />
      <ConfirmDialog
        visible={confirmDeleteVisible}
        title="Delete this chore?"
        message="Delete this chore? This can't be undone."
        confirmLabel="Delete"
        cancelLabel="Keep"
        destructive
        onConfirm={async () => {
          setConfirmDeleteVisible(false);
          if (!id) return;
          try {
            await deleteChore(id);
            router.back();
          } catch (err) {
            apiErrorAlert(err, 'Failed to delete chore');
          }
        }}
        onCancel={() => setConfirmDeleteVisible(false)}
      />
      <ConfirmDialog
        visible={pendingReorder !== null}
        title="Reorder Assignees"
        message="Reordering assignees will reset the rotation order for this chore. Are you sure?"
        confirmLabel="Reorder"
        onConfirm={() => {
          pendingReorder?.();
          setPendingReorder(null);
        }}
        onCancel={() => setPendingReorder(null)}
      />
    </SafeAreaView>
  );
}

// ===========================================================================
// Styles
// ===========================================================================
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  // -- Header ---------------------------------------------------------------
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  headerButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    lineHeight: 28,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },

  // -- Not found ------------------------------------------------------------
  notFound: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  notFoundText: {
    fontSize: 16,
    lineHeight: 24,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textTertiary,
  },

  // -- Scroll ---------------------------------------------------------------
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xl,
  },

  // -- Section --------------------------------------------------------------
  formSection: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
    ...Shadows.sm,
  } as ViewStyle,
  statusSummaryRow: {
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    marginBottom: Spacing.sm,
  } as ViewStyle,
  sectionTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  // QA-5 Item 7: section title + trailing (i) info icon (Schedule).
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: 4,
  },

  // -- Field group ----------------------------------------------------------
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
  required: {
    color: Colors.error,
  },

  // -- Text inputs ----------------------------------------------------------
  textInputContainer: {
    height: 48,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    justifyContent: 'center',
  },
  textInputError: {
    borderColor: Colors.error,
  },
  textInput: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
    height: '100%',
  },
  textAreaContainer: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    minHeight: 80,
  },
  textArea: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
    minHeight: 60,
  },
  errorText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.error,
  },

  // -- Pill selectors -------------------------------------------------------
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  pill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillActive: {
    backgroundColor: Colors.primary,
  },
  pillText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
  pillTextActive: {
    color: Colors.white,
    fontFamily: 'Nunito_600SemiBold',
  },

  // -- Effort ---------------------------------------------------------------
  effortRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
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
  effortButtonText: {
    fontSize: 14,
    lineHeight: 18,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  effortButtonTextActive: {
    color: Colors.white,
    fontFamily: 'Nunito_600SemiBold',
  },

  // -- Stepper / Points -----------------------------------------------------
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointsInput: {
    width: 64,
    height: 44,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    textAlign: 'center',
    fontSize: 16,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
  },

  // -- Info row -------------------------------------------------------------
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  infoText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.info,
    flex: 1,
  },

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
  toggleLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
    flex: 1,
  },

  // -- Checklist items ------------------------------------------------------
  checklistItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  checklistInput: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
  },
  checklistNumber: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textTertiary,

    width: 20,
    textAlign: 'center',
  },
  checklistReorderButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checklistDeleteButton: {
    minWidth: 44,
    minHeight: 44,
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
  addStepText: {
    fontSize: 14,
    lineHeight: 18,
    fontFamily: 'Nunito_500Medium',
    color: Colors.primary,
  },

  // -- Segmented control ----------------------------------------------------
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: 4,
  },
  segmentButton: {
    flex: 1,
    height: 44,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentButtonActive: {
    backgroundColor: Colors.surface,
    ...Shadows.sm,
  } as ViewStyle,
  segmentText: {
    fontSize: 14,
    lineHeight: 18,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.primary,
    fontFamily: 'Nunito_600SemiBold',
  },

  // -- On-Request config ----------------------------------------------------
  oneTimeConfig: {
    gap: Spacing.sm,
  },
  // -- Assignee selection ---------------------------------------------------
  assigneeListContainer: {
    gap: Spacing.xs,
  },
  assigneeCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 52,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    borderRadius: BorderRadius.sm,
  },
  assigneeCheckRowActive: {
    backgroundColor: Colors.primaryTint10,
  },
  assigneeOrderSection: {
    marginTop: Spacing.sm,
    gap: Spacing.xs,
  },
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
  randomizeText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_500Medium',
    color: Colors.primary,
  },
  assigneeOrderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xs,
  },
  assigneeOrderName: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
    flex: 1,
  },
  assigneeReorderBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderArrowBtn: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assigneeCheckName: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
    flex: 1,
  },
  emptyAssigneesText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textTertiary,
    fontStyle: 'italic',
    paddingVertical: Spacing.xs,
  },

  // -- Rotation mode toggle ------------------------------------------------
  rotationContainer: {
    gap: 6,
    marginTop: Spacing.xs,
  },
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
  rotationSegmentText: {
    fontSize: 14,
    lineHeight: 18,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  rotationSegmentTextActive: {
    color: Colors.primary,
    fontFamily: 'Nunito_600SemiBold',
  },

  // -- Icon selector --------------------------------------------------------
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconSelector: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
  },
  iconDisplay: {
    fontSize: 28,
    lineHeight: 34,
  },
  iconLabelArea: {
    flex: 1,
  },
  iconLabelSelected: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.primary,
  },
  iconPlaceholderText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textTertiary,
  },

  // -- Save button ----------------------------------------------------------
  // QA-5 Item 4: sticky footer (Delete + Save, 50/50) — mirrors the setup
  // editor footer. Lives outside the ScrollView so Save is always visible.
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  // Narrow window / large text: the two buttons stack instead of breaking
  // their labels mid-word ("Delet / e", "Save Chan…").
  footerStacked: {
    flexDirection: 'column',
  },
  // flex: 1 in a column means "zero base height, share the space": the footer
  // collapsed and the buttons overflowed below the screen. Size to content.
  footerButtonStacked: {
    flex: 0,
  },
  footerButton: {
    flex: 1,
  },
});
