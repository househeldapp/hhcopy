import React, { useState, useCallback, useEffect } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput as RNTextInput,
  StyleSheet,
  StatusBar,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Colors,
  Spacing,
  BorderRadius,
  Shadows,
  CHORE_ICON_CATEGORIES,
} from '../../../src/constants';
import { useChoreStore, useProfileStore, useKeyboardDoneBarHandlers } from '../../../src/stores';
import { useUnsavedChangesGuard } from '../../../src/hooks';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { Avatar } from '../../../src/components/ui';
import {
  SuggestionPicker,
  RecurrenceConfig,
  SchedulePreview,
  RotationOrderList,
  ChoreSchedulingExplainer,
  ChecklistReorderList,
} from '../../../src/components/chores';
import {
  Toast,
  PointStepper,
  EmojiPicker,
  SegmentedToggle,
  ToggleSwitch,
  TextInput,
} from '../../../src/components/ui';
import { TutorialPopup } from '../../../src/components/tutorial/TutorialPopup';
import type {
  Chore,
  ScheduleType,
  RecurrencePattern,
  ReminderInterval,
  ChecklistItem,
  ChoreAssignment,
  MonthlyRule,
} from '../../../src/types';
import { suggestionScheduleDraft } from '../../../src/utils/suggestionSchedule';
import { shuffleDifferent } from '../../../src/utils/shuffle';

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

const EFFORT_OPTIONS: { value: 1 | 2 | 3; label: string; color: string; defaultPts: number }[] = [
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
export default function CreateChoreScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    name?: string;
    effort?: string;
    points?: string;
    room?: string;
    category?: string;
    scheduleType?: string;
  }>();
  const createChore = useChoreStore(s => s.createChore);
  const profiles = useProfileStore(s => s.profiles);
  const loadProfileData = useProfileStore(s => s.load);

  // Ensure profile data is loaded
  useEffect(() => {
    if (profiles.length === 0) loadProfileData();
  }, [profiles.length, loadProfileData]);

  const assignableProfiles = profiles;

  // ---- Form state ----------------------------------------------------------
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // Raw multiline/custom inputs on this screen register with the shared
  // <KeyboardDoneBar> (the chore-name field uses the wrapper, which registers
  // itself). ONE hook instance PER input: the hook's focusedRef is
  // per-instance, so a shared instance drops the count to 0 on direct focus
  // moves between these fields and hides the bar mid-focus
  // (KEYBOARD_DONE_BAR_RECON bonus defect).
  const descriptionBarHandlers = useKeyboardDoneBarHandlers();
  const customRoomBarHandlers = useKeyboardDoneBarHandlers();
  const customCategoryBarHandlers = useKeyboardDoneBarHandlers();
  const [room, setRoom] = useState('');
  const [customRoom, setCustomRoom] = useState('');
  const [category, setCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [effortLevel, setEffortLevel] = useState<1 | 2 | 3>(2);
  const [rewardPoints, setRewardPoints] = useState(0);
  const [requiresPhoto, setRequiresPhoto] = useState(false);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [scheduleType, setScheduleType] = useState<ScheduleType>('recurring');
  const [recurrencePattern, setRecurrencePattern] = useState<RecurrencePattern>('weekly');
  const [recurrenceInterval, setRecurrenceInterval] = useState(1);
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [monthlyDays, setMonthlyDays] = useState<number[]>([1]);
  // Phase 3 hotfix 6 (Items 2+3): custom recurrence rules start empty so
  // the parent has to deliberately configure the cadence. Validated below
  // — saving with custom + zero rules surfaces a toast instead of
  // silently committing an unusable chore.
  const [monthlyRules, setMonthlyRules] = useState<MonthlyRule[]>([]);
  // δ-3 #11: start_date defaults to today on create. neverRecur defaults
  // false for recurring, flipped true when the user picks on_request below
  // (so on-request chores ship with the Never pill checked per Bryson).
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });
  const [neverRecur, setNeverRecur] = useState(false);
  const [completeByTime, setCompleteByTime] = useState('23:59');
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [rotationMode, setRotationMode] = useState<'same' | 'rotate'>('same');
  const [icon, setIcon] = useState<string | null>(null);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [explainerVisible, setExplainerVisible] = useState(false);
  const [nameError, setNameError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'error'>('success');

  // Guard back-navigation while the form has meaningful state. We don't
  // compare every field — just the high-signal ones that indicate
  // intent (the user typed a name, picked an icon, added members /
  // checklist, set a reward). Template pre-fill from params trips this
  // immediately, which is the right behaviour — back-out from a primed
  // template still drops their starting point.
  const isDirty =
    !submitting &&
    (name.trim() !== '' ||
      description.trim() !== '' ||
      icon !== null ||
      rewardPoints > 0 ||
      selectedAssignees.length > 0 ||
      checklist.length > 0);
  useUnsavedChangesGuard(isDirty);

  // Pre-fill from params (template selection from manage screen)
  useEffect(() => {
    if (params.name) setName(params.name);
    if (params.effort) {
      const e = parseInt(params.effort, 10) as 1 | 2 | 3;
      if (e >= 1 && e <= 3) setEffortLevel(e);
    }
    if (params.points) {
      const p = parseInt(params.points, 10);
      if (!isNaN(p)) setRewardPoints(p);
    }
    if (params.room) setRoom(params.room);
    if (params.category) setCategory(params.category);
    if (params.scheduleType === 'on_request') setScheduleType('on_request');
  }, [
    params.name,
    params.effort,
    params.points,
    params.room,
    params.category,
    params.scheduleType,
  ]);

  // ---- Suggestion handler --------------------------------------------------
  const handleSuggestionSelect = useCallback(
    (template: {
      name: string;
      icon: string;
      effort: 1 | 2 | 3;
      points: number;
      room: string;
      category: string;
      defaultScheduleType?: ScheduleType;
      recurrencePattern?: RecurrencePattern;
      recurrenceDays?: number[];
      recurrenceInterval?: number;
      monthlyDays?: number[];
      monthlyRules?: MonthlyRule[];
      reminderInterval?: ReminderInterval;
      defaultAssignmentMode?: 'same' | 'rotate';
    }) => {
      setName(template.name);
      setIcon(template.icon);
      setEffortLevel(template.effort);
      setRewardPoints(template.points);
      setRoom(template.room);
      setCategory(template.category);
      // PR-FIX-1: seed the preset's FULL schedule (daily/weekly/monthly/custom)
      // the way the setup wizard's templateToDraft does — previously only
      // on-request was handled and recurring presets kept the editor's WEEKLY
      // default, so e.g. a daily preset displayed Weekly. Seed all fields so
      // each pick is deterministic regardless of a prior pick. reminderInterval
      // is intentionally not applied (no per-chore reminder in this form —
      // hotfix-6 Item 4; reminder cadence is a global household setting).
      const draft = suggestionScheduleDraft(template);
      setScheduleType(draft.scheduleType);
      setNeverRecur(draft.neverRecur);
      setRecurrencePattern(draft.recurrencePattern);
      setRecurrenceDays(draft.recurrenceDays);
      setRecurrenceInterval(draft.recurrenceInterval);
      setMonthlyDays(draft.monthlyDays);
      setMonthlyRules(draft.monthlyRules);
      // Bryson UR #12: flagged presets default to Rotate. Seeded per pick so
      // each selection is deterministic regardless of a prior pick.
      setRotationMode(template.defaultAssignmentMode ?? 'same');
    },
    []
  );

  // ---- Effort change handler -----------------------------------------------
  const handleEffortChange = useCallback((level: 1 | 2 | 3) => {
    setEffortLevel(level);
  }, []);

  // ---- Checklist handlers --------------------------------------------------
  const addChecklistItem = useCallback(() => {
    const newItem: ChecklistItem = {
      id: `cl-new-${Date.now()}`,
      description: '',
      order: checklist.length,
    };
    setChecklist(prev => [...prev, newItem]);
  }, [checklist.length]);

  const updateChecklistItem = useCallback((id: string, text: string) => {
    setChecklist(prev =>
      prev.map(item => (item.id === id ? { ...item, description: text } : item))
    );
  }, []);

  const removeChecklistItem = useCallback((id: string) => {
    setChecklist(prev =>
      prev.filter(item => item.id !== id).map((item, i) => ({ ...item, order: i }))
    );
  }, []);

  // ---- Assignee toggle handler --------------------------------------------
  const toggleAssignee = useCallback((profileId: string) => {
    setSelectedAssignees(prev =>
      prev.includes(profileId) ? prev.filter(id => id !== profileId) : [...prev, profileId]
    );
  }, []);

  // ---- Validate & Save ----------------------------------------------------
  const handleSave = useCallback(async () => {
    // Validate
    if (!name.trim()) {
      setNameError('Chore name is required');
      return;
    }
    setNameError('');

    // Without at least one assignee, the backend's instance generator has
    // nothing to fan out to and silently produces zero ChoreInstance rows.
    // selectedAssignees is the state that drives the local `assignments`
    // array built later in this function.
    if (selectedAssignees.length === 0) {
      setToastMessage('Please assign this chore to at least one person.');
      setToastType('error');
      setToastVisible(true);
      return;
    }

    // QA Wave 3 #18: recurring + Never is logically incoherent — backend
    // accepts it but generates zero instances, leaving the chore unusable.
    // Block at save time with the same toast pattern as the day-of-week
    // validation below.
    if (scheduleType === 'recurring' && neverRecur) {
      setToastMessage('Recurring chores must have a recurrence pattern selected.');
      setToastType('error');
      setToastVisible(true);
      return;
    }

    // Weekly chores must have at least one day picked, otherwise the
    // backend's instance generator silently produces zero rows.
    // δ-3 #10: bi_weekly enum dropped — every-other-week is now
    // expressed as weekly + recurrenceInterval=2, same validation rule.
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
    // least one rule configured. Applies regardless of scheduleType because
    // RecurrenceConfig renders the same picker for recurring + on-request
    // (δ-3 #11), and we want to fail loud on save rather than silently
    // commit an empty custom pattern.
    if (recurrencePattern === 'custom' && !neverRecur && monthlyRules.length === 0) {
      setToastMessage('Please configure the custom recurrence rule.');
      setToastType('error');
      setToastVisible(true);
      return;
    }

    // Empty checklist steps were previously silently dropped on save. Make
    // it explicit so the user knows their typed-but-unsaved row didn't get
    // committed (mirrors the add-members.tsx draft guard pattern).
    if (checklist.some(c => c.description.trim() === '')) {
      setToastMessage('You have an empty checklist step. Fill it in or remove it before saving.');
      setToastType('error');
      setToastVisible(true);
      return;
    }

    const requiresApproval = rewardPoints > 0;

    // Build assignments from selected assignees
    const assignments: ChoreAssignment[] = selectedAssignees.map((profileId, index) => ({
      profileId,
      rotationOrder: rotationMode === 'rotate' ? index : 0,
      timesAssigned: 0,
      lastAssigned: null,
    }));

    const newChore: Chore = {
      id: `c-${Date.now()}`,
      name: name.trim(),
      icon,
      description: description.trim(),
      effortLevel,
      rewardPoints,
      defaultRequestPoints: 0,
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
      // Phase 3 hotfix 6 (Item 4): per-chore Reminder Interval picker
      // removed from the form. Backend Chore.reminder_interval still has
      // a 'weekly' DB default so existing reminder logic continues to
      // fire as before; future household-wide notification settings will
      // replace this.
      reminderInterval: 'weekly',
      room: room === 'Custom' ? customRoom || 'General' : room || 'General',
      category: category === 'Custom' ? customCategory || 'General' : category || 'General',
      isActive: true,
      checklist: checklist.filter(c => c.description.trim() !== ''),
      assignments,
      createdAt: new Date().toISOString(),
      statusSummary: null,
    };

    setSubmitting(true);
    try {
      await createChore(newChore);
      setToastMessage('Chore created successfully!');
      setToastType('success');
      setToastVisible(true);
      // Intentionally do NOT setSubmitting(false) on success — the screen
      // unmounts via the setTimeout below, and re-enabling the button
      // before that fires opens a 500ms double-tap window where a second
      // identical chore could be created. The screen leaving is the
      // safe end-state.
      // Phase 3 C5: /(onboarding)/* deleted — setup-first flow uses
      // presets only and creates chores via signup-and-claim. The
      // fromOnboarding param is dead but kept on the destructure to
      // preserve any cached URLs. Always router.back() now.
      setTimeout(() => router.back(), 500);
    } catch (err) {
      apiErrorAlert(err, 'Failed to create chore');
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
    createChore,
    router,
  ]);

  // =========================================================================
  // Render
  // =========================================================================
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.headerButton} hitSlop={8}>
          <Ionicons name="close" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Create Chore</Text>
        <View style={styles.headerButton} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Suggestion Picker */}
        <View style={styles.formSection}>
          <SuggestionPicker onSelect={handleSuggestionSelect} />
        </View>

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
              <RNTextInput
                style={styles.textArea}
                value={description}
                onChangeText={setDescription}
                placeholder="Add steps or details..."
                placeholderTextColor={Colors.textTertiary}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                onFocus={descriptionBarHandlers.onFocus}
                onBlur={descriptionBarHandlers.onBlur}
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
                <RNTextInput
                  style={styles.textInput}
                  placeholder="Enter custom room..."
                  placeholderTextColor={Colors.textTertiary}
                  value={customRoom}
                  onChangeText={setCustomRoom}
                  autoFocus
                  onFocus={customRoomBarHandlers.onFocus}
                  onBlur={customRoomBarHandlers.onBlur}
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
                <RNTextInput
                  style={styles.textInput}
                  placeholder="Enter custom category..."
                  placeholderTextColor={Colors.textTertiary}
                  value={customCategory}
                  onChangeText={setCustomCategory}
                  autoFocus
                  onFocus={customCategoryBarHandlers.onFocus}
                  onBlur={customCategoryBarHandlers.onBlur}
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
                  onPress={() => handleEffortChange(opt.value)}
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
            {/* QA-2 #10: tap to open "Chore Scheduling" explainer. */}
            <Pressable
              onPress={() => setExplainerVisible(true)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="What does Schedule mean?"
            >
              <Ionicons name="information-circle-outline" size={18} color={Colors.textTertiary} />
            </Pressable>
          </View>

          {/* Schedule Type — recurring vs on-request. Adopting the shared
              SegmentedToggle keeps this in lockstep with the same control
              elsewhere; the inline version was identical visually. */}
          <SegmentedToggle
            options={SCHEDULE_TYPES}
            value={scheduleType}
            onChange={value => {
              setScheduleType(value);
              if (value === 'on_request') {
                setRotationMode('same');
                // δ-3 #11: on_request chores default to neverRecur=true so
                // they don't auto-generate instances. User can uncheck the
                // Never pill if they want the on-request chore to ALSO
                // auto-recur as a reminder.
                setNeverRecur(true);
              } else {
                setNeverRecur(false);
              }
            }}
          />

          {/* δ-3 #11: RecurrenceConfig renders for BOTH schedule types now.
              The start_date picker + Never pill are at the top; the
              pattern picker hides when neverRecur=true. */}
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

          {/* Phase 3 hotfix 6 (Item 4): the per-chore Reminder Interval
              picker is removed — Bryson confirmed the reminder cadence
              should follow the household-wide notification setting,
              not per-chore overrides. Backend Chore.reminder_interval
              still defaults to WEEKLY on insert so existing chores +
              future creates remain functionally identical to the prior
              "default weekly" state. */}

          {/* Schedule Preview — hidden when Never pill is checked since
              there's nothing recurring to preview. */}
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
                On-request chores are assigned from the Requests page. Save this chore, then open
                Requests to send it to household members.
              </Text>
            </View>
          </View>
        ) : (
          <View style={styles.formSection}>
            <Text style={styles.sectionTitle}>Assignees</Text>

            {/* Same Schedule / Rotate toggle — at the top of the section.
                QA-Bryson #6: always visible (was gated on 2+ assignees),
                defaulting to Same Schedule; recurring-only since on-request
                is its own branch above.
                Kept as inline Pressables (not SegmentedToggle) because each
                option carries an Ionicon, and SegmentedToggle takes
                label-only options. Adding icon support to SegmentedToggle
                is deferred to its own follow-up. */}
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

            {assignableProfiles.length === 0 ? (
              <Text style={styles.emptyAssigneesText}>No household members found</Text>
            ) : (
              <View style={styles.assigneeListContainer}>
                {assignableProfiles.map(p => {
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
                Phase 3 hotfix 8 Item 1: replaces the old per-row arrow-button
                stepper with a DraggableFlatList (long-press to grab + drag).
                Web falls back to arrow buttons inside RotationOrderList. */}
            {selectedAssignees.length >= 2 && rotationMode === 'rotate' && (
              <View style={styles.assigneeOrderSection}>
                <View style={styles.rotationOrderHeader}>
                  <Text style={styles.fieldLabel}>Rotation Order</Text>
                  {/* QA-Bryson #7: shuffle the rotation order randomly. */}
                  <Pressable
                    onPress={() => setSelectedAssignees(shuffleDifferent(selectedAssignees))}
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
                  profiles={assignableProfiles}
                  onChange={setSelectedAssignees}
                />
              </View>
            )}
          </View>
        )}

        {/* ---- Save Button ---- */}
        <Pressable
          onPress={handleSave}
          disabled={submitting}
          style={({ pressed }) => [
            styles.saveButton,
            pressed && !submitting && styles.saveButtonPressed,
            submitting && styles.saveButtonDisabled,
          ]}
        >
          {submitting ? (
            <ActivityIndicator size="small" color={Colors.white} />
          ) : (
            <Text style={styles.saveButtonText}>Create Chore</Text>
          )}
        </Pressable>
      </ScrollView>

      <Toast
        message={toastMessage}
        type={toastType}
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
      <TutorialPopup tutorialId="chore_creation" />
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
  sectionTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  // Section title + trailing info icon. QA-2 #10.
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

  // -- Pill selectors (Room / Category) -------------------------------------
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
  saveButton: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  saveButtonPressed: {
    opacity: 0.7,
  },
  saveButtonDisabled: {
    opacity: 0.5,
  },
  saveButtonText: {
    fontSize: 16,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.white,
  },
});
