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
import { EffortDots, RecurrenceConfig, SchedulePreview } from '../../../../src/components/chores';
import {
  Avatar,
  Button,
  Modal,
  PointStepper,
  Toast,
  DateWheelPicker,
  EmojiPicker,
} from '../../../../src/components/ui';
import type { ScheduleType, RecurrencePattern } from '../../../../src/types';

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

const EFFORT_OPTIONS: { value: 1 | 2 | 3; label: string; color: string; defaultPts: number }[] = [
  { value: 1, label: 'Easy', color: Colors.success, defaultPts: 5 },
  { value: 2, label: 'Medium', color: Colors.warning, defaultPts: 15 },
  { value: 3, label: 'Hard', color: Colors.error, defaultPts: 30 },
];

// ===========================================================================
// Accordion Section component
// ===========================================================================
interface AccordionProps {
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

const AccordionSection: React.FC<AccordionProps> = ({
  title,
  summary,
  defaultOpen = false,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={accordionStyles.container}>
      <Pressable
        onPress={() => setOpen(prev => !prev)}
        style={accordionStyles.header}
        accessibilityRole="button"
      >
        <View style={accordionStyles.headerLeft}>
          <Ionicons
            name={open ? 'chevron-down' : 'chevron-forward'}
            size={20}
            color={Colors.textSecondary}
          />
          <Text style={accordionStyles.title}>{title}</Text>
        </View>
        {summary && !open ? (
          <Text style={accordionStyles.summary} numberOfLines={1}>
            {summary}
          </Text>
        ) : null}
      </Pressable>
      {open && <View style={accordionStyles.body}>{children}</View>}
    </View>
  );
};

const accordionStyles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.sm,
    overflow: 'hidden',
    ...Shadows.sm,
  } as ViewStyle,
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    minHeight: 52,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flex: 1,
  },
  title: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  summary: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    maxWidth: '40%',
  },
  body: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
    gap: Spacing.sm,
  },
});

// ===========================================================================
// Screen
// ===========================================================================
export default function ChoreDetailEditScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const updateChore = useChoreStore(s => s.updateChore);
  const deleteChore = useChoreStore(s => s.deleteChore);
  const toggleAssignment = useChoreStore(s => s.toggleAssignment);
  const profiles = useProfileStore(s => s.profiles);
  const loadProfileData = useProfileStore(s => s.loadMockData);

  const chore = chores.find(c => c.id === id);

  // -- Form state -----------------------------------------------------------
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [room, setRoom] = useState('');
  const [customRoom, setCustomRoom] = useState('');
  const [category, setCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [effortLevel, setEffortLevel] = useState<1 | 2 | 3>(2);
  const [rewardPoints, setRewardPoints] = useState(15);
  const [requiresPhoto, setRequiresPhoto] = useState(false);
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [scheduleType, setScheduleType] = useState<ScheduleType>('recurring');
  const [recurrencePattern, setRecurrencePattern] = useState<RecurrencePattern>('weekly');
  const [recurrenceInterval, setRecurrenceInterval] = useState(1);
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [monthlyOrdinal, setMonthlyOrdinal] = useState(1);
  const [monthlyDayOfWeek, setMonthlyDayOfWeek] = useState(1);
  const [completeByTime, setCompleteByTime] = useState('11:59 PM');
  const [oneTimeDateObj, setOneTimeDateObj] = useState<Date>(new Date());
  const [oneTimeTimeObj, setOneTimeTimeObj] = useState<Date>(() => {
    const d = new Date();
    d.setHours(17, 0, 0, 0);
    return d;
  });

  const [icon, setIcon] = useState<string | null>(null);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [rotationMode, setRotationMode] = useState<'same' | 'rotate'>('same');

  // UI state
  const [showAssigneePicker, setShowAssigneePicker] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  // Load data
  useEffect(() => {
    if (profiles.length === 0) loadProfileData();
  }, [profiles.length, loadProfileData]);

  // Pre-fill form from chore
  useEffect(() => {
    if (!chore) return;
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
    setRequiresApproval(chore.requiresApproval);
    setIsActive(chore.isActive);
    setScheduleType(chore.scheduleType);
    setRecurrencePattern(chore.recurrencePattern ?? 'weekly');
    setRecurrenceInterval(chore.recurrenceInterval);
    setRecurrenceDays(chore.recurrenceDays);
    if (chore.monthlyRules.length > 0) {
      setMonthlyOrdinal(chore.monthlyRules[0].ordinal);
      setMonthlyDayOfWeek(chore.monthlyRules[0].dayOfWeek);
    }
    setCompleteByTime(chore.completeByTime);
    // Detect rotation mode from existing assignments
    const hasRotation =
      chore.assignments.length >= 2 && chore.assignments.some(a => a.rotationOrder > 0);
    setRotationMode(hasRotation ? 'rotate' : 'same');
  }, [chore]);

  // Auto-require approval when points > 0
  useEffect(() => {
    if (rewardPoints > 0) setRequiresApproval(true);
  }, [rewardPoints]);

  // Sort assignedProfiles by rotation order
  const assignedProfiles = chore
    ? ([...chore.assignments]
        .sort((a, b) => a.rotationOrder - b.rotationOrder)
        .map(a => profiles.find(p => p.id === a.profileId))
        .filter(Boolean) as typeof profiles)
    : [];

  const hasActiveInstances = choreInstances.some(
    ci => ci.choreId === id && (ci.status === 'incomplete' || ci.status === 'upcoming')
  );

  const swapAssignees = useCallback(
    (index: number, direction: 'up' | 'down') => {
      if (!chore) return;
      const performSwap = () => {
        const sorted = [...chore.assignments].sort((a, b) => a.rotationOrder - b.rotationOrder);
        const target = direction === 'up' ? index - 1 : index + 1;
        [sorted[index], sorted[target]] = [sorted[target], sorted[index]];
        const reordered = sorted.map((a, i) => ({ ...a, rotationOrder: i }));
        updateChore(chore.id, { assignments: reordered });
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
    [chore, hasActiveInstances, updateChore]
  );

  // -- Handlers -------------------------------------------------------------
  const handleSave = useCallback(() => {
    if (!chore || !name.trim()) return;

    // Update rotation order on existing assignments
    const updatedAssignments = chore.assignments.map((a, index) => ({
      ...a,
      rotationOrder: rotationMode === 'rotate' ? index : 0,
    }));

    updateChore(chore.id, {
      name: name.trim(),
      icon,
      description: description.trim(),
      room: room === 'Custom' ? customRoom || 'General' : room || 'General',
      category: category === 'Custom' ? customCategory || 'General' : category || 'General',
      effortLevel,
      rewardPoints,
      requiresPhoto,
      requiresApproval,
      isActive,
      scheduleType,
      recurrencePattern: scheduleType === 'recurring' ? recurrencePattern : null,
      recurrenceInterval,
      recurrenceDays,
      completeByTime,
      assignments: updatedAssignments,
    });
    setToastMessage('Changes saved!');
    setToastVisible(true);
  }, [
    chore,
    name,
    description,
    room,
    customRoom,
    category,
    customCategory,
    effortLevel,
    rewardPoints,
    requiresPhoto,
    requiresApproval,
    isActive,
    scheduleType,
    recurrencePattern,
    recurrenceInterval,
    recurrenceDays,
    completeByTime,
    rotationMode,
    updateChore,
  ]);

  const handleDelete = useCallback(() => {
    if (!chore) return;
    Alert.alert(`Delete "${chore.name}"?`, 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteChore(chore.id);
          router.back();
        },
      },
    ]);
  }, [chore, deleteChore, router]);

  const handleToggleAssignee = useCallback(
    (profileId: string) => {
      if (!chore) return;
      toggleAssignment(chore.id, profileId);
    },
    [chore, toggleAssignment]
  );

  // -- Not found state ------------------------------------------------------
  if (!chore) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.centered}>
          <Ionicons name="alert-circle-outline" size={48} color={Colors.textTertiary} />
          <Text style={styles.notFoundText}>Chore not found</Text>
          <Button title="Go Back" variant="secondary" onPress={() => router.back()} />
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
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.headerLabel}>Edit</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {chore.name}
          </Text>
        </View>
        <Pressable onPress={handleDelete} style={styles.deleteButton} hitSlop={8}>
          <Ionicons name="trash-outline" size={20} color={Colors.error} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ▸ Name & Description */}
        <AccordionSection title="Name & Description" summary={name}>
          <Text style={styles.fieldLabel}>Name</Text>
          <RNTextInput
            style={styles.textInput}
            value={name}
            onChangeText={setName}
            placeholder="Chore name"
            placeholderTextColor={Colors.textTertiary}
          />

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

          <Text style={styles.fieldLabel}>Description</Text>
          <RNTextInput
            style={[styles.textInput, styles.textArea]}
            value={description}
            onChangeText={setDescription}
            placeholder="Add steps or details..."
            placeholderTextColor={Colors.textTertiary}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
          />

          <Text style={styles.fieldLabel}>Room</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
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
          </ScrollView>
          {room === 'Custom' && (
            <View style={styles.customInputContainer}>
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

          <Text style={styles.fieldLabel}>Category</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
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
          </ScrollView>
          {category === 'Custom' && (
            <View style={styles.customInputContainer}>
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
        </AccordionSection>

        {/* ▸ Assignees */}
        <AccordionSection
          title="Assignees"
          summary={`Assigned to ${assignedProfiles.length} user${assignedProfiles.length !== 1 ? 's' : ''}`}
        >
          {assignedProfiles.length > 0 ? (
            <View style={styles.assigneeList}>
              {assignedProfiles.map((p, index) => (
                <View key={p.id} style={styles.assigneeRow}>
                  <Avatar
                    name={p.name}
                    size="sm"
                    backgroundColor={p.avatarColor}
                    imageUrl={p.avatarUrl}
                  />
                  <Text style={styles.assigneeName}>{p.name}</Text>
                  {assignedProfiles.length >= 2 && index > 0 && (
                    <Pressable
                      onPress={() => swapAssignees(index, 'up')}
                      style={styles.reorderArrowBtn}
                      hitSlop={8}
                    >
                      <Ionicons name="chevron-up" size={22} color={Colors.primary} />
                    </Pressable>
                  )}
                  {assignedProfiles.length >= 2 && index < assignedProfiles.length - 1 && (
                    <Pressable
                      onPress={() => swapAssignees(index, 'down')}
                      style={styles.reorderArrowBtn}
                      hitSlop={8}
                    >
                      <Ionicons name="chevron-down" size={22} color={Colors.primary} />
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.emptyAssignees}>No assignees yet</Text>
          )}

          <Pressable
            onPress={() => setShowAssigneePicker(true)}
            style={styles.selectAssigneesButton}
          >
            <Ionicons name="people-outline" size={18} color={Colors.primary} />
            <Text style={styles.selectAssigneesText}>Select Assignees</Text>
          </Pressable>

          {/* Same Schedule / Rotate toggle — shown when 2+ assignees */}
          {assignedProfiles.length >= 2 && (
            <View style={styles.rotationContainer}>
              <Text style={styles.rotationLabel}>Assignment Mode</Text>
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
              <View style={styles.rotationInfoRow}>
                <Ionicons name="information-circle-outline" size={16} color={Colors.info} />
                <Text style={styles.rotationInfoText}>
                  {rotationMode === 'same'
                    ? 'All assigned members will be assigned every time.'
                    : 'Members take turns in order each cycle.'}
                </Text>
              </View>
            </View>
          )}
        </AccordionSection>

        {/* ▸ Options */}
        <AccordionSection title="Options">
          <Text style={styles.fieldLabel}>Effort Level</Text>
          <View style={styles.effortRow}>
            {EFFORT_OPTIONS.map(opt => {
              const selected = effortLevel === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => {
                    setEffortLevel(opt.value);
                    setRewardPoints(opt.defaultPts);
                  }}
                  style={[
                    styles.effortOption,
                    selected && { backgroundColor: `${opt.color}20`, borderColor: opt.color },
                  ]}
                >
                  <EffortDots level={opt.value} size={8} />
                  <Text
                    style={[
                      styles.effortLabel,
                      selected && { color: opt.color, fontFamily: Typography.fontFamily.semiBold },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.fieldLabel}>Reward Points</Text>
          <PointStepper value={rewardPoints} onChange={setRewardPoints} />
          {rewardPoints > 0 && (
            <Text style={styles.infoText}>Chores with points auto-require approval</Text>
          )}

          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>Require photo proof</Text>
            <Switch
              value={requiresPhoto}
              onValueChange={setRequiresPhoto}
              trackColor={{ false: Colors.border, true: Colors.primary }}
            />
          </View>

          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>Require approval</Text>
            <Switch
              value={requiresApproval}
              onValueChange={setRequiresApproval}
              trackColor={{ false: Colors.border, true: Colors.primary }}
              disabled={rewardPoints > 0}
            />
          </View>

          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>Pause this chore</Text>
            <Switch
              value={!isActive}
              onValueChange={v => setIsActive(!v)}
              trackColor={{ false: Colors.border, true: Colors.warning }}
            />
          </View>
        </AccordionSection>

        {/* ▸ Schedule */}
        <AccordionSection title="Schedule">
          <View style={styles.scheduleTypeRow}>
            {(['recurring', 'one_time', 'on_request'] as ScheduleType[]).map(st => {
              const labels: Record<ScheduleType, string> = {
                recurring: 'Recurring',
                one_time: 'One-Time',
                on_request: 'On-Request',
              };
              const isSelected = scheduleType === st;
              return (
                <Pressable
                  key={st}
                  onPress={() => setScheduleType(st)}
                  style={[styles.scheduleTypeOption, isSelected && styles.scheduleTypeActive]}
                >
                  <Text
                    style={[styles.scheduleTypeText, isSelected && styles.scheduleTypeTextActive]}
                  >
                    {labels[st]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {scheduleType === 'recurring' && (
            <>
              <RecurrenceConfig
                scheduleType={scheduleType}
                recurrencePattern={recurrencePattern}
                recurrenceInterval={recurrenceInterval}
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
              />
              <SchedulePreview
                scheduleType={scheduleType}
                recurrencePattern={recurrencePattern}
                recurrenceDays={recurrenceDays}
                recurrenceInterval={recurrenceInterval}
                monthlyOrdinal={monthlyOrdinal}
                monthlyDayOfWeek={monthlyDayOfWeek}
              />
            </>
          )}

          {scheduleType === 'one_time' && (
            <View style={{ gap: Spacing.sm }}>
              <DateWheelPicker
                value={oneTimeDateObj}
                onChange={date => setOneTimeDateObj(date)}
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
                  setCompleteByTime(`${hours}:${minutes}`);
                }}
                mode="time"
                label="Time"
              />
            </View>
          )}

          {scheduleType === 'on_request' && (
            <View style={styles.onRequestNote}>
              <Ionicons name="information-circle-outline" size={18} color={Colors.info} />
              <Text style={styles.onRequestNoteText}>
                This chore will appear in the Request Chores list.
              </Text>
            </View>
          )}
        </AccordionSection>

        {/* Save Button */}
        <Pressable
          onPress={handleSave}
          style={({ pressed }) => [styles.saveButton, pressed && styles.saveButtonPressed]}
        >
          <Text style={styles.saveButtonText}>Save Changes</Text>
        </Pressable>
      </ScrollView>

      {/* Assignee Picker Modal */}
      <Modal
        visible={showAssigneePicker}
        onClose={() => setShowAssigneePicker(false)}
        title="Select Assignees"
      >
        <View style={styles.pickerList}>
          {profiles.map(p => {
            const assigned = chore.assignments.some(a => a.profileId === p.id);
            return (
              <Pressable
                key={p.id}
                onPress={() => handleToggleAssignee(p.id)}
                style={styles.pickerRow}
              >
                <Avatar
                  name={p.name}
                  size="sm"
                  backgroundColor={p.avatarColor}
                  imageUrl={p.avatarUrl}
                />
                <Text style={styles.pickerName}>{p.name}</Text>
                <Ionicons
                  name={assigned ? 'checkbox' : 'square-outline'}
                  size={24}
                  color={assigned ? Colors.primary : Colors.textTertiary}
                />
              </Pressable>
            );
          })}
        </View>
        <Button
          title="Done"
          variant="primary"
          fullWidth
          onPress={() => setShowAssigneePicker(false)}
        />
      </Modal>

      {/* Toast */}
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
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  notFoundText: {
    ...Typography.body,
    color: Colors.textSecondary,
  },

  // -- Header ---------------------------------------------------------------
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  headerButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    marginHorizontal: Spacing.xs,
  },
  headerLabel: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  headerTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
  },
  deleteButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // -- Scroll ---------------------------------------------------------------
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },

  // -- Form fields ----------------------------------------------------------
  fieldLabel: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  customInputContainer: {
    marginTop: Spacing.xs,
  },
  textInput: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    ...Typography.body,
    color: Colors.textPrimary,
    minHeight: 44,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },

  // -- Pill selectors -------------------------------------------------------
  pillRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingVertical: 4,
  },
  pill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: 36,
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

  // -- Assignees ------------------------------------------------------------
  assigneeList: {
    gap: Spacing.xs,
  },
  assigneeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    minHeight: 44,
  },
  assigneeName: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
  assigneeRole: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  reorderArrowBtn: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyAssignees: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
    fontStyle: 'italic',
    paddingVertical: Spacing.xs,
  },
  selectAssigneesButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    minHeight: 44,
    paddingVertical: Spacing.xs,
  },
  selectAssigneesText: {
    ...Typography.body,
    color: Colors.primary,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // -- Rotation mode toggle ------------------------------------------------
  rotationContainer: {
    gap: 6,
    marginTop: Spacing.xs,
  },
  rotationLabel: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textSecondary,
    marginBottom: 4,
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
  rotationInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  rotationInfoText: {
    ...Typography.caption,
    color: Colors.info,
    flex: 1,
  },

  // -- Effort selector ------------------------------------------------------
  effortRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  effortOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  effortLabel: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },

  infoText: {
    ...Typography.caption,
    color: Colors.info,
    marginTop: 2,
  },

  // -- Toggle rows ----------------------------------------------------------
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  toggleLabel: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },

  // -- Schedule type --------------------------------------------------------
  scheduleTypeRow: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: 4,
  },
  scheduleTypeOption: {
    flex: 1,
    minHeight: 40,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleTypeActive: {
    backgroundColor: Colors.surface,
    ...Shadows.sm,
  } as ViewStyle,
  scheduleTypeText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  scheduleTypeTextActive: {
    color: Colors.primary,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // -- On-request note ------------------------------------------------------
  onRequestNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: `${Colors.info}10`,
    borderRadius: BorderRadius.sm,
    padding: Spacing.sm,
  },
  onRequestNoteText: {
    ...Typography.bodySmall,
    color: Colors.info,
    flex: 1,
  },

  // -- Save button ----------------------------------------------------------
  saveButton: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.md,
  },
  saveButtonPressed: {
    opacity: 0.7,
  },
  saveButtonText: {
    ...Typography.button,
    color: Colors.white,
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

  // -- Assignee picker modal ------------------------------------------------
  pickerList: {
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    paddingVertical: 4,
  },
  pickerName: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
  },
});
