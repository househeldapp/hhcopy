import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  Switch,
  TextInput as RNTextInput,
  StyleSheet,
  StatusBar,
  Alert,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Colors,
  Typography,
  Spacing,
  BorderRadius,
  Shadows,
  CHORE_ICON_CATEGORIES,
} from '../../../../src/constants';
import { useChoreStore, useProfileStore } from '../../../../src/stores';
import { RecurrenceConfig, SchedulePreview } from '../../../../src/components/chores';
import {
  Toast,
  PointStepper,
  DateWheelPicker,
  EmojiPicker,
  Avatar,
} from '../../../../src/components/ui';
import type {
  ScheduleType,
  RecurrencePattern,
  ChecklistItem,
  ChoreAssignment,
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
  { value: 'one_time', label: 'One-Time' },
  { value: 'on_request', label: 'On-Request' },
];

// ===========================================================================
// Screen
// ===========================================================================
export default function EditChoreScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const updateChore = useChoreStore(s => s.updateChore);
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
  const [monthlyOrdinal, setMonthlyOrdinal] = useState(1);
  const [monthlyDayOfWeek, setMonthlyDayOfWeek] = useState(1);
  const [biWeeklyWeek, setBiWeeklyWeek] = useState<1 | 2>(1);
  const [completeByTime, setCompleteByTime] = useState('23:59');
  const [oneTimeTime, setOneTimeTime] = useState('');
  const [oneTimeDateObj, setOneTimeDateObj] = useState<Date>(new Date());
  const [oneTimeTimeObj, setOneTimeTimeObj] = useState<Date>(() => {
    const d = new Date();
    d.setHours(17, 0, 0, 0);
    return d;
  });
  const [idealInterval, setIdealInterval] = useState('7');
  const [icon, setIcon] = useState<string | null>(null);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [nameError, setNameError] = useState('');
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [rotationMode, setRotationMode] = useState<'same' | 'rotate'>('same');
  const [loaded, setLoaded] = useState(false);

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
      if (chore.monthlyRules.length > 0) {
        setMonthlyOrdinal(chore.monthlyRules[0].ordinal);
        setMonthlyDayOfWeek(chore.monthlyRules[0].dayOfWeek);
      }
      setBiWeeklyWeek(chore.biWeeklyWeek ?? 1);
      setCompleteByTime(chore.completeByTime);
      if (chore.scheduleType === 'on_request') {
        setIdealInterval(String(chore.recurrenceInterval || 7));
      }
      // Pre-populate assignees
      const sorted = [...chore.assignments].sort((a, b) => a.rotationOrder - b.rotationOrder);
      setSelectedAssignees(sorted.map(a => a.profileId));
      const hasRotation = chore.assignments.some(a => a.rotationOrder > 0);
      setRotationMode(hasRotation ? 'rotate' : 'same');
      setLoaded(true);
    }
  }, [chore, loaded]);

  // ---- Effort change handler -----------------------------------------------
  const handleEffortChange = useCallback((level: 1 | 2 | 3) => {
    setEffortLevel(level);
    const opt = EFFORT_OPTIONS.find(o => o.value === level);
    if (opt) setRewardPoints(opt.defaultPts);
  }, []);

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

  const moveChecklistItem = useCallback((index: number, direction: 'up' | 'down') => {
    setChecklist(prev => {
      const arr = [...prev];
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= arr.length) return prev;
      [arr[index], arr[targetIndex]] = [arr[targetIndex], arr[index]];
      return arr.map((item, i) => ({ ...item, order: i }));
    });
  }, []);

  // ---- Assignee toggle handler --------------------------------------------
  const toggleAssignee = useCallback((profileId: string) => {
    setSelectedAssignees(prev =>
      prev.includes(profileId) ? prev.filter(pid => pid !== profileId) : [...prev, profileId]
    );
  }, []);

  // ---- Reorder with rotation warning (edit screen has active instances) ----
  const swapAssignees = useCallback(
    (index: number, direction: 'up' | 'down') => {
      const performSwap = () => {
        setSelectedAssignees(prev => {
          const arr = [...prev];
          const target = direction === 'up' ? index - 1 : index + 1;
          [arr[index], arr[target]] = [arr[target], arr[index]];
          return arr;
        });
      };

      if (hasActiveInstances) {
        Alert.alert(
          'Reorder Assignees',
          'Reordering assignees will reset the rotation order for this chore. Are you sure?',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Reorder', onPress: performSwap },
          ]
        );
      } else {
        performSwap();
      }
    },
    [hasActiveInstances]
  );

  // ---- Validate & Save ----------------------------------------------------
  const handleSave = useCallback(() => {
    if (!name.trim()) {
      setNameError('Chore name is required');
      return;
    }
    setNameError('');

    if (!id) return;

    const requiresApproval = rewardPoints > 0;

    // Build assignments from selected assignees
    const assignments: ChoreAssignment[] = selectedAssignees.map((profileId, index) => ({
      profileId,
      rotationOrder: rotationMode === 'rotate' ? index : 0,
      timesAssigned: chore?.assignments.find(a => a.profileId === profileId)?.timesAssigned ?? 0,
      lastAssigned: chore?.assignments.find(a => a.profileId === profileId)?.lastAssigned ?? null,
    }));

    updateChore(id, {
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
      monthlyRules:
        scheduleType === 'recurring' && recurrencePattern === 'monthly'
          ? [{ ordinal: monthlyOrdinal, dayOfWeek: monthlyDayOfWeek }]
          : [],
      recurrenceInterval:
        scheduleType === 'recurring'
          ? recurrencePattern === 'bi_weekly'
            ? 2
            : recurrenceInterval
          : scheduleType === 'on_request'
            ? parseInt(idealInterval, 10) || 7
            : 0,
      biWeeklyWeek: recurrencePattern === 'bi_weekly' ? biWeeklyWeek : 1,
      completeByTime: scheduleType === 'one_time' ? oneTimeTime || '17:00' : completeByTime,
      room: room === 'Custom' ? customRoom || 'General' : room || 'General',
      category: category === 'Custom' ? customCategory || 'General' : category || 'General',
      checklist: checklist.filter(c => c.description.trim() !== ''),
      assignments,
    });

    setToastMessage('Chore updated successfully!');
    setToastVisible(true);
    setTimeout(() => router.back(), 500);
  }, [
    name,
    description,
    effortLevel,
    rewardPoints,
    requiresPhoto,
    scheduleType,
    recurrencePattern,
    recurrenceInterval,
    recurrenceDays,
    monthlyOrdinal,
    monthlyDayOfWeek,
    biWeeklyWeek,
    completeByTime,
    oneTimeTime,
    idealInterval,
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
          <Pressable onPress={() => router.back()} style={styles.headerButton} hitSlop={8}>
            <Ionicons name="close" size={24} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>Edit Chore</Text>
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
        <Text style={styles.headerTitle}>Edit Chore</Text>
        <View style={styles.headerButton} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ---- Section 1: Basic Info ---- */}
        <View style={styles.formSection}>
          <Text style={styles.sectionTitle}>Basic Info</Text>

          {/* Name */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>
              Name <Text style={styles.required}>*</Text>
            </Text>
            <View style={[styles.textInputContainer, nameError ? styles.textInputError : null]}>
              <RNTextInput
                style={styles.textInput}
                value={name}
                onChangeText={t => {
                  setName(t);
                  if (t.trim()) setNameError('');
                }}
                placeholder="e.g. Clean Kitchen"
                placeholderTextColor={Colors.textTertiary}
              />
            </View>
            {nameError ? <Text style={styles.errorText}>{nameError}</Text> : null}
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
                  placeholder="Enter custom room"
                  placeholderTextColor={Colors.textTertiary}
                  value={customRoom}
                  onChangeText={setCustomRoom}
                  autoFocus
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
                  placeholder="Enter custom category"
                  placeholderTextColor={Colors.textTertiary}
                  value={customCategory}
                  onChangeText={setCustomCategory}
                  autoFocus
                />
              </View>
            )}
          </View>
        </View>

        {/* ---- Section 2: Effort & Points ---- */}
        <View style={styles.formSection}>
          <Text style={styles.sectionTitle}>Effort & Points</Text>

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
            <Switch
              value={requiresPhoto}
              onValueChange={setRequiresPhoto}
              trackColor={{
                false: Colors.border,
                true: Colors.primaryLight,
              }}
              thumbColor={requiresPhoto ? Colors.primary : Colors.surfaceSecondary}
            />
          </View>

          {/* Checklist */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Checklist Steps</Text>
            {checklist.map((item, index) => (
              <View key={item.id} style={styles.checklistItemRow}>
                <Text style={styles.checklistNumber}>{index + 1}</Text>
                <RNTextInput
                  style={styles.checklistInput}
                  value={item.description}
                  onChangeText={t => updateChecklistItem(item.id, t)}
                  placeholder={`Step ${index + 1}`}
                  placeholderTextColor={Colors.textTertiary}
                />
                {index > 0 && (
                  <Pressable
                    onPress={() => moveChecklistItem(index, 'up')}
                    style={styles.checklistReorderButton}
                    hitSlop={4}
                  >
                    <Ionicons name="arrow-up" size={18} color={Colors.textSecondary} />
                  </Pressable>
                )}
                {index < checklist.length - 1 && (
                  <Pressable
                    onPress={() => moveChecklistItem(index, 'down')}
                    style={styles.checklistReorderButton}
                    hitSlop={4}
                  >
                    <Ionicons name="arrow-down" size={18} color={Colors.textSecondary} />
                  </Pressable>
                )}
                <Pressable
                  onPress={() => removeChecklistItem(item.id)}
                  style={styles.checklistDeleteButton}
                  hitSlop={8}
                >
                  <Ionicons name="close-circle" size={20} color={Colors.error} />
                </Pressable>
              </View>
            ))}
            <Pressable onPress={addChecklistItem} style={styles.addStepButton}>
              <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
              <Text style={styles.addStepText}>Add Step</Text>
            </Pressable>
          </View>
        </View>

        {/* ---- Section 4: Schedule ---- */}
        <View style={styles.formSection}>
          <Text style={styles.sectionTitle}>Schedule</Text>

          {/* Schedule Type Segmented Control */}
          <View style={styles.segmentedControl}>
            {SCHEDULE_TYPES.map(st => (
              <Pressable
                key={st.value}
                onPress={() => setScheduleType(st.value)}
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

          {/* Recurring config */}
          {scheduleType === 'recurring' && (
            <RecurrenceConfig
              scheduleType={scheduleType}
              recurrencePattern={recurrencePattern}
              recurrenceInterval={recurrencePattern === 'bi_weekly' ? 2 : recurrenceInterval}
              recurrenceDays={recurrenceDays}
              completeByTime={completeByTime}
              monthlyOrdinal={monthlyOrdinal}
              monthlyDayOfWeek={monthlyDayOfWeek}
              onChangePattern={p => setRecurrencePattern(p as RecurrencePattern)}
              onChangeInterval={setRecurrenceInterval}
              onChangeDays={setRecurrenceDays}
              onChangeTime={setCompleteByTime}
              onChangeMonthlyOrdinal={setMonthlyOrdinal}
              onChangeMonthlyDayOfWeek={setMonthlyDayOfWeek}
              biWeeklyWeek={biWeeklyWeek}
              onChangeBiWeeklyWeek={setBiWeeklyWeek}
            />
          )}

          {/* One-Time config */}
          {scheduleType === 'one_time' && (
            <View style={styles.oneTimeConfig}>
              <DateWheelPicker
                value={oneTimeDateObj}
                onChange={date => {
                  setOneTimeDateObj(date);
                }}
                mode="date"
                label="Date"
                minimumDate={new Date()}
              />
              <DateWheelPicker
                value={oneTimeTimeObj}
                onChange={date => {
                  setOneTimeTimeObj(date);
                  const hours = date.getHours().toString().padStart(2, '0');
                  const minutes = date.getMinutes().toString().padStart(2, '0');
                  setOneTimeTime(`${hours}:${minutes}`);
                }}
                mode="time"
                label="Time"
              />
            </View>
          )}

          {/* On-Request config */}
          {scheduleType === 'on_request' && (
            <View style={styles.onRequestConfig}>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Ideal Interval (days)</Text>
                <View style={styles.textInputContainer}>
                  <RNTextInput
                    style={styles.textInput}
                    value={idealInterval}
                    onChangeText={setIdealInterval}
                    keyboardType="number-pad"
                    placeholder="7"
                    placeholderTextColor={Colors.textTertiary}
                  />
                </View>
              </View>
              <View style={styles.infoRow}>
                <Ionicons name="information-circle-outline" size={16} color={Colors.info} />
                <Text style={styles.infoText}>
                  This chore will appear in the Request Chores list.
                </Text>
              </View>
            </View>
          )}

          {/* Schedule Preview */}
          {scheduleType === 'recurring' && (
            <SchedulePreview
              scheduleType={scheduleType}
              recurrencePattern={recurrencePattern}
              recurrenceDays={recurrenceDays}
              recurrenceInterval={recurrencePattern === 'bi_weekly' ? 2 : recurrenceInterval}
              monthlyOrdinal={monthlyOrdinal}
              monthlyDayOfWeek={monthlyDayOfWeek}
              biWeeklyWeek={biWeeklyWeek}
            />
          )}
        </View>

        {/* ---- Section 5: Assign To ---- */}
        <View style={styles.formSection}>
          <Text style={styles.sectionTitle}>Assign To</Text>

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

          {/* Reorder selected assignees */}
          {selectedAssignees.length >= 2 && (
            <View style={styles.assigneeOrderSection}>
              <Text style={styles.fieldLabel}>Rotation Order</Text>
              {selectedAssignees.map((aid, index) => {
                const p = profiles.find(pr => pr.id === aid);
                if (!p) return null;
                return (
                  <View key={aid} style={styles.assigneeOrderRow}>
                    <Avatar
                      name={p.name}
                      size="sm"
                      backgroundColor={p.avatarColor}
                      imageUrl={p.avatarUrl}
                    />
                    <Text style={styles.assigneeOrderName}>{p.name}</Text>
                    {index > 0 && (
                      <Pressable
                        onPress={() => swapAssignees(index, 'up')}
                        style={styles.reorderArrowBtn}
                        hitSlop={8}
                      >
                        <Ionicons name="chevron-up" size={22} color={Colors.primary} />
                      </Pressable>
                    )}
                    {index < selectedAssignees.length - 1 && (
                      <Pressable
                        onPress={() => swapAssignees(index, 'down')}
                        style={styles.reorderArrowBtn}
                        hitSlop={8}
                      >
                        <Ionicons name="chevron-down" size={22} color={Colors.primary} />
                      </Pressable>
                    )}
                    <Pressable
                      onPress={() => toggleAssignee(aid)}
                      style={styles.reorderArrowBtn}
                      hitSlop={8}
                    >
                      <Ionicons name="close-circle" size={20} color={Colors.error} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}

          {/* Same Schedule / Rotate toggle */}
          {selectedAssignees.length >= 2 && (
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
        </View>

        {/* ---- Save Button ---- */}
        <Pressable
          onPress={handleSave}
          style={({ pressed }) => [styles.saveButton, pressed && styles.saveButtonPressed]}
        >
          <Text style={styles.saveButtonText}>Save Changes</Text>
        </Pressable>
      </ScrollView>

      <Toast
        message={toastMessage}
        type="success"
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
    ...Typography.h3,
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
    ...Typography.bodyLarge,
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
  sectionTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginBottom: 4,
  },

  // -- Field group ----------------------------------------------------------
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    ...Typography.bodySmall,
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
    ...Typography.body,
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
    ...Typography.body,
    color: Colors.textPrimary,
    minHeight: 60,
  },
  errorText: {
    ...Typography.bodySmall,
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
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  pillTextActive: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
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
    ...Typography.buttonSmall,
    color: Colors.textSecondary,
  },
  effortButtonTextActive: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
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
    ...Typography.bodyLarge,
    fontFamily: Typography.fontFamily.semiBold,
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
    ...Typography.bodySmall,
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
    ...Typography.body,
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
    ...Typography.body,
    color: Colors.textPrimary,
  },
  checklistNumber: {
    ...Typography.caption,
    color: Colors.textTertiary,
    fontFamily: Typography.fontFamily.semiBold,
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
    ...Typography.buttonSmall,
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
    ...Typography.buttonSmall,
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.primary,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // -- One-Time / On-Request config -----------------------------------------
  oneTimeConfig: {
    gap: Spacing.sm,
  },
  onRequestConfig: {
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
    backgroundColor: `${Colors.primary}10`,
  },
  assigneeOrderSection: {
    marginTop: Spacing.sm,
    gap: Spacing.xs,
  },
  assigneeOrderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xs,
  },
  assigneeOrderName: {
    ...Typography.body,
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
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  emptyAssigneesText: {
    ...Typography.bodySmall,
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
    ...Typography.buttonSmall,
    color: Colors.textSecondary,
  },
  rotationSegmentTextActive: {
    color: Colors.primary,
    fontFamily: Typography.fontFamily.semiBold,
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
  },
  iconLabelArea: {
    flex: 1,
  },
  iconLabelSelected: {
    ...Typography.body,
    color: Colors.primary,
  },
  iconPlaceholderText: {
    ...Typography.body,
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
  saveButtonText: {
    ...Typography.button,
    color: Colors.white,
  },
});
