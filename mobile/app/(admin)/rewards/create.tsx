import { useState } from 'react';
import { View, Text, Image, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { pickRewardImage } from '../../../src/utils/pickRewardImage';
import { Colors, Spacing, BorderRadius, REWARD_ICON_CATEGORIES } from '../../../src/constants';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { useUnsavedChangesGuard } from '../../../src/hooks';
import { apiErrorAlert, showAlert } from '../../../src/utils/apiErrorAlert';
import {
  Avatar,
  Button,
  EmojiPicker,
  KeyboardDoneBar,
  PointStepper,
  TextInput,
  ToggleSwitch,
} from '../../../src/components/ui';
import { RewardSuggestionPicker } from '../../../src/components/rewards/RewardSuggestionPicker';
import { uploadRewardImage } from '../../../src/services/rewards';
import { LimitPeriod, LimitType } from '../../../src/mocks/rewards';

const LIMIT_TYPES: { value: LimitType; label: string }[] = [
  { value: 'per_user', label: 'Per User' },
  { value: 'per_household', label: 'Per Household' },
];

const LIMIT_PERIODS: { value: LimitPeriod; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'unlimited', label: 'Unlimited' },
];

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHLY_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

export default function CreateReward() {
  const router = useRouter();
  // Phase 3 C5: fromOnboarding param is dead (the onboarding flow is
  // deleted). useLocalSearchParams import preserved for future params.
  useLocalSearchParams<{ fromOnboarding?: string }>();
  const { createReward } = useRewardStore();
  const profiles = useProfileStore(s => s.profiles);
  const members = profiles.filter(p => p.role === 'member');
  const weeklyResetDay = useRewardStore(s => s.weeklyResetDay);
  const monthlyResetDay = useRewardStore(s => s.monthlyResetDay);
  const storeSetWeeklyResetDay = useRewardStore(s => s.setWeeklyResetDay);
  const storeSetMonthlyResetDay = useRewardStore(s => s.setMonthlyResetDay);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [descriptionFocused, setDescriptionFocused] = useState(false);
  const [icon, setIcon] = useState<string | null>(null);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [pointCost, setPointCost] = useState(50);
  const [limitType, setLimitType] = useState<LimitType>('per_user');
  const [limitPeriod, setLimitPeriod] = useState<LimitPeriod>('weekly');
  const [limitCount, setLimitCount] = useState(1);
  const [requiresScheduling, setRequiresScheduling] = useState(true);
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [imageUri, setImageUri] = useState<string | null>(null);

  // Per-user pricing state
  const [allUsers, setAllUsers] = useState(true);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [perUserPrices, setPerUserPrices] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  // Flips true on the first save attempt with a per-user-price gap.
  // Drives the red-border affordance on offending rows so the user sees
  // which selections need a price without re-reading the alert.
  const [attemptedSave, setAttemptedSave] = useState(false);

  // High-signal dirty check — any meaningful field touched.
  const isDirty =
    !submitting &&
    (name.trim() !== '' ||
      description.trim() !== '' ||
      icon !== null ||
      imageUri !== null ||
      selectedUserIds.length > 0);
  useUnsavedChangesGuard(isDirty);

  const toggleUserSelected = (userId: string) => {
    setSelectedUserIds(prev => {
      if (prev.includes(userId)) {
        return prev.filter(id => id !== userId);
      }
      // Initialize price when selecting. Defaults to the All-Users
      // pointCost so admins don't have to re-enter the same number
      // they just chose at the top of the form; previously this was
      // 0 and tripped γ-1's per-user-price validation on every save.
      if (!perUserPrices[userId]) {
        setPerUserPrices(pp => ({ ...pp, [userId]: pointCost }));
      }
      return [...prev, userId];
    });
  };

  const setUserPrice = (userId: string, value: number) => {
    setPerUserPrices(pp => ({ ...pp, [userId]: value }));
  };

  const pickImage = (source: 'camera' | 'library') => async () => {
    try {
      const uri = await pickRewardImage(source);
      if (uri) setImageUri(uri);
    } catch {
      showAlert('Error', 'Could not open the image picker. Please try again.');
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      showAlert('Required', 'Please enter a reward name');
      return;
    }
    if (allUsers && pointCost <= 0) {
      showAlert('Required', 'Point cost must be greater than 0');
      return;
    }
    if (!allUsers && selectedUserIds.length === 0) {
      showAlert('Required', 'Select at least one member or enable "All Users"');
      return;
    }
    // Every selected user must have a price > 0. toggleUserSelected
    // initialises a new selection to 0, so an admin who selects a row
    // without bumping the stepper would otherwise persist a free reward.
    if (!allUsers) {
      const zeroPriceIds = selectedUserIds.filter(id => (perUserPrices[id] ?? 0) <= 0);
      if (zeroPriceIds.length > 0) {
        setAttemptedSave(true);
        showAlert('Required', 'Set a point cost for each selected member.');
        return;
      }
    }

    const assignedUsers = allUsers ? [] : selectedUserIds;
    const userPricing = allUsers ? { __all__: pointCost } : perUserPrices;

    setSubmitting(true);
    try {
      // QA-7 PR-C: upload the picked image to Bucketeer first and send the
      // returned S3 KEY (fixes the old 400 from posting a local file:// URI
      // into a URLField). imageUrl is display-only (server-signed on read).
      let imageKey: string | undefined;
      if (imageUri) {
        imageKey = await uploadRewardImage(imageUri);
      }
      await createReward({
        name: name.trim(),
        icon,
        description: description.trim(),
        assignedUsers,
        userPricing,
        imageUrl: null,
        imageKey,
        limitType,
        limitPeriod,
        limitCount: limitPeriod === 'unlimited' ? 0 : limitCount,
        requiresScheduling,
        requiresApproval,
        isActive: true,
      });
      // Phase 3 C5: /(onboarding)/* deleted — setup-first flow uses
      // presets only. The fromOnboarding param is dead but kept on
      // the destructure to preserve any cached URLs. Always
      // router.back() now.
      router.back();
    } catch (err) {
      apiErrorAlert(err, 'Failed to create reward');
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.headerButton}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Create Reward</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        {/* Suggested Rewards */}
        <RewardSuggestionPicker
          onSelect={template => {
            setName(template.name);
            setIcon(template.icon);
            setDescription(template.description);
            setPointCost(template.suggestedPoints);
            setLimitType(template.limitType);
            setLimitPeriod(template.limitPeriod);
            // Unlimited presets carry count 0; keep the stepper at a sane
            // minimum (it's hidden while period is 'unlimited').
            setLimitCount(template.limitCount > 0 ? template.limitCount : 1);
            setRequiresScheduling(template.requiresScheduling);
            // All presets ship requiresApproval: true; OR with the
            // scheduling→approval invariant the toggles enforce.
            setRequiresApproval(template.requiresApproval || template.requiresScheduling);
          }}
        />

        {/* Basic Info */}
        <Text style={styles.sectionTitle}>Basic Info</Text>
        <TextInput
          label="Name"
          value={name}
          onChangeText={setName}
          placeholder="e.g., Movie Night"
        />
        <TextInput
          label="Description"
          value={description}
          onChangeText={setDescription}
          placeholder="What is this reward?"
          multiline
          onFocus={() => setDescriptionFocused(true)}
          onBlur={() => setDescriptionFocused(false)}
        />

        {/* Icon */}
        <Text style={styles.label}>Icon</Text>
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

        {/* Image picker — QA-7 hotfix-2: direct buttons (no ActionSheet).
            Launching the picker from an ActionSheet action races the modal
            dismiss on iOS and the gallery fails silently; PhotoCapture (the
            working chore flow) uses direct buttons. */}
        <View style={styles.imagePicker}>
          {imageUri ? (
            <Image source={{ uri: imageUri }} style={styles.imagePreview} />
          ) : (
            <>
              <Ionicons name="camera-outline" size={32} color={Colors.textTertiary} />
              <Text style={styles.imagePickerText}>No image</Text>
            </>
          )}
        </View>
        <View style={styles.imageButtonRow}>
          <Pressable
            style={styles.imageButton}
            onPress={pickImage('camera')}
            accessibilityRole="button"
            accessibilityLabel="Take photo"
          >
            <Ionicons name="camera-outline" size={18} color={Colors.primary} />
            <Text style={styles.imageButtonText}>Take Photo</Text>
          </Pressable>
          <Pressable
            style={styles.imageButton}
            onPress={pickImage('library')}
            accessibilityRole="button"
            accessibilityLabel="Choose from gallery"
          >
            <Ionicons name="images-outline" size={18} color={Colors.primary} />
            <Text style={styles.imageButtonText}>Choose from Gallery</Text>
          </Pressable>
        </View>
        {imageUri ? (
          <Pressable
            style={styles.removeImageButton}
            onPress={() => setImageUri(null)}
            accessibilityRole="button"
            accessibilityLabel="Remove image"
          >
            <Ionicons name="trash-outline" size={16} color={Colors.error} />
            <Text style={styles.removeImageText}>Remove Image</Text>
          </Pressable>
        ) : null}

        {/* Point Cost / Per-User Pricing */}
        <Text style={styles.sectionTitle}>Point Cost</Text>

        <View style={styles.toggleRow}>
          <View style={styles.toggleInfo}>
            <Text style={styles.toggleLabel}>All Users</Text>
            <Text style={styles.toggleHelper}>Apply the same price to everyone</Text>
          </View>
          <ToggleSwitch
            value={allUsers}
            onValueChange={v => {
              setAllUsers(v);
              if (v) setSelectedUserIds([]);
            }}
          />
        </View>

        {allUsers ? (
          <>
            <PointStepper value={pointCost} onChange={setPointCost} step={10} />
            <Text style={styles.helperText}>10 points = $1.00</Text>
          </>
        ) : (
          <>
            <Text style={styles.label}>Select members and set their price</Text>
            {members.map(member => {
              const isSelected = selectedUserIds.includes(member.id);
              return (
                <View key={member.id} style={styles.memberRow}>
                  <Pressable
                    style={styles.memberCheckRow}
                    onPress={() => toggleUserSelected(member.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected }}
                  >
                    <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
                      {isSelected && <Ionicons name="checkmark" size={14} color={Colors.white} />}
                    </View>
                    <Avatar name={member.name} imageUrl={member.avatarUrl} size="sm" />
                    <Text style={styles.memberName}>{member.name}</Text>
                  </Pressable>
                  {isSelected && (
                    <View
                      style={[
                        styles.memberPriceStepper,
                        attemptedSave &&
                          (perUserPrices[member.id] ?? 0) <= 0 &&
                          styles.memberPriceStepperInvalid,
                      ]}
                    >
                      <PointStepper
                        value={perUserPrices[member.id] ?? pointCost}
                        onChange={v => setUserPrice(member.id, v)}
                        step={10}
                      />
                    </View>
                  )}
                </View>
              );
            })}
            {members.length === 0 && (
              <Text style={styles.helperText}>No members found in this household.</Text>
            )}
          </>
        )}

        {/* Redemption Limits */}
        <Text style={styles.sectionTitle}>Redemption Limits</Text>

        <Text style={styles.label}>Limit Type</Text>
        <View style={styles.segmentedControl}>
          {LIMIT_TYPES.map(opt => (
            <Pressable
              key={opt.value}
              style={[styles.segment, limitType === opt.value && styles.segmentActive]}
              onPress={() => setLimitType(opt.value)}
            >
              <Text
                style={[styles.segmentText, limitType === opt.value && styles.segmentTextActive]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>Limit Period</Text>
        <View style={styles.segmentedControl}>
          {LIMIT_PERIODS.map(opt => (
            <Pressable
              key={opt.value}
              style={[styles.segment, limitPeriod === opt.value && styles.segmentActive]}
              onPress={() => setLimitPeriod(opt.value)}
            >
              <Text
                style={[styles.segmentText, limitPeriod === opt.value && styles.segmentTextActive]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {limitPeriod !== 'unlimited' && (
          <>
            <Text style={styles.label}>Limit Count</Text>
            <View style={styles.stepperRow}>
              <Pressable
                style={styles.stepperButton}
                onPress={() => setLimitCount(Math.max(1, limitCount - 1))}
              >
                <Ionicons name="remove" size={20} color={Colors.textPrimary} />
              </Pressable>
              <Text style={styles.stepperValueText}>{limitCount}</Text>
              <Pressable style={styles.stepperButton} onPress={() => setLimitCount(limitCount + 1)}>
                <Ionicons name="add" size={20} color={Colors.textPrimary} />
              </Pressable>
            </View>
            <Text style={styles.helperText}>
              Limits reset at the start of each{' '}
              {limitPeriod === 'daily'
                ? 'day'
                : limitPeriod === 'weekly'
                  ? 'week'
                  : limitPeriod === 'monthly'
                    ? 'month'
                    : 'year'}
            </Text>
          </>
        )}

        {/* Reset Day Picker */}
        {limitPeriod === 'weekly' && (
          <>
            <Text style={styles.label}>Weekly Reset Day</Text>
            <View style={styles.dayRow}>
              {DAYS_OF_WEEK.map((day, index) => {
                const isActive = weeklyResetDay === index;
                return (
                  <Pressable
                    key={day}
                    style={[styles.dayChip, isActive && styles.dayChipActive]}
                    onPress={() => storeSetWeeklyResetDay(index)}
                  >
                    <Text style={[styles.dayChipText, isActive && styles.dayChipTextActive]}>
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.helperText}>All weekly rewards share this reset day</Text>
          </>
        )}

        {limitPeriod === 'monthly' && (
          <>
            <Text style={styles.label}>Monthly Reset Day</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.monthlyDayScroll}
              contentContainerStyle={styles.monthlyDayContent}
            >
              {MONTHLY_DAYS.map(day => {
                const isActive = monthlyResetDay === day;
                return (
                  <Pressable
                    key={day}
                    style={[styles.monthlyChip, isActive && styles.dayChipActive]}
                    onPress={() => storeSetMonthlyResetDay(day)}
                  >
                    <Text style={[styles.dayChipText, isActive && styles.dayChipTextActive]}>
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Text style={styles.helperText}>All monthly rewards share this reset day</Text>
          </>
        )}

        {/* Options */}
        <Text style={styles.sectionTitle}>Options</Text>

        <View style={styles.toggleRow}>
          <View style={styles.toggleInfo}>
            <Text style={styles.toggleLabel}>Require scheduling</Text>
            <Text style={styles.toggleHelper}>Users must pick a date/time when redeeming</Text>
          </View>
          <ToggleSwitch
            value={requiresScheduling}
            onValueChange={val => {
              setRequiresScheduling(val);
              if (val) setRequiresApproval(true);
            }}
          />
        </View>

        <View style={styles.toggleRow}>
          <View style={styles.toggleInfo}>
            <Text style={styles.toggleLabel}>Require approval</Text>
            <Text style={styles.toggleHelper}>
              {requiresScheduling
                ? 'Scheduled rewards always require approval'
                : 'Redemption requires parent approval'}
            </Text>
          </View>
          <ToggleSwitch
            value={requiresApproval}
            onValueChange={setRequiresApproval}
            disabled={requiresScheduling}
          />
        </View>
        <Text style={styles.noteText}>All admins are notified on any redemption.</Text>

        <Button
          title={submitting ? 'Creating…' : 'Create Reward'}
          onPress={handleSave}
          disabled={submitting}
          fullWidth
        />
      </ScrollView>
      <EmojiPicker
        visible={emojiPickerVisible}
        onClose={() => setEmojiPickerVisible(false)}
        onSelect={setIcon}
        categories={REWARD_ICON_CATEGORIES}
        title="Choose a Reward Icon"
        selectedEmoji={icon ?? undefined}
      />
      <KeyboardDoneBar visible={descriptionFocused} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  headerButton: {
    width: 60,
    minHeight: 44,
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textSecondary,
  },
  headerTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  form: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  sectionTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
    marginBottom: 4,
  },
  imagePicker: {
    borderWidth: 2,
    borderColor: Colors.border,
    borderStyle: 'dashed',
    borderRadius: BorderRadius.md,
    height: 120,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Spacing.xs,
    overflow: 'hidden',
  },
  imagePickerText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textTertiary,
    marginTop: 4,
  },
  imagePreview: {
    width: '100%',
    height: '100%',
    borderRadius: BorderRadius.md,
  },
  imageButtonRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  imageButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  imageButtonText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.primary,
  },
  removeImageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.xs,
    minHeight: 36,
  },
  removeImageText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
    color: Colors.error,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    marginVertical: Spacing.xs,
  },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.surfaceSecondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperValueText: {
    fontSize: 20,
    lineHeight: 28,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
  },
  helperText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textTertiary,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: 2,
  },
  segment: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: BorderRadius.md - 2,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: Colors.primary,
  },
  segmentText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.white,
    fontFamily: 'Nunito_600SemiBold',
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 52,
  },
  toggleInfo: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  toggleLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
  },
  toggleHelper: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textTertiary,
  },
  noteText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_500Medium',
    color: Colors.textTertiary,
    fontStyle: 'italic',
    marginBottom: Spacing.md,
  },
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
  // Member pricing
  memberRow: {
    marginBottom: Spacing.xs,
  },
  memberCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
    minHeight: 44,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: BorderRadius.sm,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  checkboxSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  memberName: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
    flex: 1,
  },
  memberPriceStepper: {
    marginLeft: Spacing.xl,
    marginBottom: Spacing.xs,
  },
  memberPriceStepperInvalid: {
    borderWidth: 1,
    borderColor: Colors.error,
    borderRadius: BorderRadius.sm,
    padding: 2,
  },
  // Reset day pickers
  dayRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
    marginVertical: Spacing.xs,
  },
  dayChip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    minWidth: 42,
    alignItems: 'center',
    minHeight: 36,
    justifyContent: 'center',
  },
  dayChipActive: {
    backgroundColor: Colors.primary,
  },
  dayChipText: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textSecondary,
  },
  dayChipTextActive: {
    color: Colors.white,
  },
  monthlyDayScroll: {
    marginVertical: Spacing.xs,
  },
  monthlyDayContent: {
    gap: 6,
    paddingVertical: 2,
  },
  monthlyChip: {
    width: 38,
    height: 38,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
