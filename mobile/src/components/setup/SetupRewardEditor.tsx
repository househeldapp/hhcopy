/**
 * SetupRewardEditor — modal overlay used by (setup)/rewards.tsx for the
 * reward tap-to-edit flow.
 *
 * QA-7 (Bryson literal-parity rebuild): mirrors (admin)/rewards/create.tsx
 * field-for-field — Basic Info (name, description, icon), Point Cost
 * (All-Users toggle + PointStepper, or per-user member pricing), Redemption
 * Limits (limit type, period, count + weekly/monthly reset day), and Options
 * (require-scheduling / require-approval with the same coupling).
 *
 * Pre-signup there are no Profile UUIDs, so per-user pricing is stored by
 * member NAME (`assigned_users` + name-keyed `user_pricing`) and resolved at
 * claim — the allowance per_user_amounts pattern.
 *
 * Reward reset days (Q4-A) are household-level and have no backend home, so
 * they're owned by setupStore (passed in via props) and rehydrated into
 * rewardStore after claim — matching in-app's ephemeral behaviour.
 *
 * Image upload is intentionally NOT built — see the commented hook in the
 * Basic Info section. It needs an anonymous-session upload path (Q2, pending
 * Bryson); every other in-app reward field is present.
 *
 * Save validation mirrors create.tsx word-for-word.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  Keyboard,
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

import { BorderRadius, Colors, Spacing } from '../../constants';
import { REWARD_ICON_CATEGORIES } from '../../constants/rewardIcons';
import { showAlert } from '../../utils/apiErrorAlert';
import { pickRewardImage } from '../../utils/pickRewardImage';
import {
  Avatar,
  Button,
  ConfirmDialog,
  EmojiPicker,
  PointStepper,
  PortalSafeModal,
  SegmentedToggle,
  Text,
  TextInput,
  ToggleSwitch,
} from '../ui';
import { FeedbackButton } from '../FeedbackButton';
import type { SetupMember, SetupReward } from '../../services/setup';

export type SetupRewardDraft = SetupReward;

type LimitType = NonNullable<SetupReward['limit_type']>;
type LimitPeriod = NonNullable<SetupReward['limit_period']>;

interface SetupRewardEditorProps {
  visible: boolean;
  initial: SetupRewardDraft | null;
  canDelete: boolean;
  // Setup roster — drives per-user pricing (members only, mirroring in-app
  // which lists role === 'member' profiles).
  members?: SetupMember[];
  // Household-level reset days (Q4-A) — owned by setupStore, edited here.
  weeklyResetDay?: number;
  monthlyResetDay?: number;
  onChangeWeeklyResetDay?: (day: number) => void;
  onChangeMonthlyResetDay?: (day: number) => void;
  // QA-7 PR-C: uploads a picked image via the anonymous endpoint and
  // returns its temp S3 key (+ signed url). Host wires it to
  // ensureSession + uploadSetupRewardImage. Optional so the editor renders
  // standalone in tests (the picker is shown but upload is a no-op).
  onUploadImage?: (localUri: string) => Promise<{ key: string; url: string }>;
  onSave: (reward: SetupRewardDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}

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

export function SetupRewardEditor({
  visible,
  initial,
  canDelete,
  members = [],
  weeklyResetDay = 1,
  monthlyResetDay = 1,
  onChangeWeeklyResetDay,
  onChangeMonthlyResetDay,
  onUploadImage,
  onSave,
  onDelete,
  onClose,
}: SetupRewardEditorProps) {
  const pricedMembers = useMemo(() => members.filter(m => m.role === 'member'), [members]);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState<string | null>(null);
  // QA-7 PR-C: imageUri = local preview of a fresh pick; imageKey = the
  // uploaded temp S3 key carried in the draft (migrated at claim).
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [imageKey, setImageKey] = useState<string>('');
  const [imageUploading, setImageUploading] = useState(false);
  const [pointCost, setPointCost] = useState(50);
  const [limitType, setLimitType] = useState<LimitType>('per_user');
  const [limitPeriod, setLimitPeriod] = useState<LimitPeriod>('weekly');
  const [limitCount, setLimitCount] = useState(1);
  const [requiresScheduling, setRequiresScheduling] = useState(true);
  const [requiresApproval, setRequiresApproval] = useState(false);

  // Per-user pricing (member NAME-keyed).
  const [allUsers, setAllUsers] = useState(true);
  const [selectedUserNames, setSelectedUserNames] = useState<string[]>([]);
  const [perUserPrices, setPerUserPrices] = useState<Record<string, number>>({});
  const [attemptedSave, setAttemptedSave] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [confirmDeleteVisible, setConfirmDeleteVisible] = useState(false);
  // Phase 3 hotfix 10 Item 4: Done bar above iOS numeric keyboards (the
  // PointStepper inline editor raises one); architecture-independent.
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    if (initial) {
      setName(initial.name ?? '');
      setDescription(initial.description ?? '');
      setIcon(initial.icon ? initial.icon : null);
      setPointCost(initial.price > 0 ? initial.price : 50);
      setLimitType(initial.limit_type === 'per_household' ? 'per_household' : 'per_user');
      const lp = initial.limit_period;
      setLimitPeriod(
        lp === 'daily' || lp === 'monthly' || lp === 'yearly' || lp === 'unlimited' ? lp : 'weekly'
      );
      setLimitCount(initial.limit_count && initial.limit_count > 0 ? initial.limit_count : 1);
      setRequiresScheduling(
        typeof initial.requires_scheduling === 'boolean' ? initial.requires_scheduling : true
      );
      setRequiresApproval(Boolean(initial.requires_approval));

      const assigned = initial.assigned_users ?? [];
      if (assigned.length > 0) {
        setAllUsers(false);
        setSelectedUserNames(assigned);
        setPerUserPrices({ ...(initial.user_pricing ?? {}) });
      } else {
        setAllUsers(true);
        setSelectedUserNames([]);
        setPerUserPrices({});
      }
      // Existing setup image: we hold the key but have no signed URL to
      // preview on re-open, so show the "attached" state (Replace/Remove).
      setImageKey(initial.image_key ?? '');
      setImageUri(null);
    } else {
      setName('');
      setDescription('');
      setIcon(null);
      setPointCost(50);
      setLimitType('per_user');
      setLimitPeriod('weekly');
      setLimitCount(1);
      setRequiresScheduling(true);
      setRequiresApproval(false);
      setAllUsers(true);
      setSelectedUserNames([]);
      setPerUserPrices({});
      setImageKey('');
      setImageUri(null);
    }
    setImageUploading(false);
    setAttemptedSave(false);
    setError(null);
  }, [visible, initial]);

  const pickImage = (source: 'camera' | 'library') => async () => {
    let localUri: string | null = null;
    try {
      localUri = await pickRewardImage(source);
    } catch {
      showAlert('Error', 'Could not open the image picker. Please try again.');
      return;
    }
    if (!localUri) return;
    setImageUri(localUri); // immediate local preview
    if (!onUploadImage) return; // standalone (tests) — no upload wired
    setImageUploading(true);
    try {
      const { key } = await onUploadImage(localUri);
      setImageKey(key);
    } catch {
      showAlert('Upload failed', 'Could not upload the image. Please try again.');
      setImageUri(null);
    } finally {
      setImageUploading(false);
    }
  };

  const removeImage = () => {
    setImageUri(null);
    setImageKey('');
  };

  const toggleUserSelected = (memberName: string) => {
    setSelectedUserNames(prev => {
      if (prev.includes(memberName)) return prev.filter(n => n !== memberName);
      // Default a newly-selected member's price to the All-Users cost so
      // admins don't re-enter the same number (mirrors in-app).
      if (!perUserPrices[memberName]) {
        setPerUserPrices(pp => ({ ...pp, [memberName]: pointCost }));
      }
      return [...prev, memberName];
    });
  };

  const setUserPrice = (memberName: string, value: number) => {
    setPerUserPrices(pp => ({ ...pp, [memberName]: value }));
  };

  const handleSave = () => {
    if (!name.trim()) {
      setError('Please enter a reward name');
      return;
    }
    if (allUsers && pointCost <= 0) {
      setError('Point cost must be greater than 0');
      return;
    }
    if (!allUsers && selectedUserNames.length === 0) {
      setError('Select at least one member or enable "All Users"');
      return;
    }
    if (!allUsers) {
      const zeroPriced = selectedUserNames.filter(n => (perUserPrices[n] ?? 0) <= 0);
      if (zeroPriced.length > 0) {
        setAttemptedSave(true);
        setError('Set a point cost for each selected member.');
        return;
      }
    }

    const draft: SetupRewardDraft = {
      name: name.trim(),
      description: description.trim() || undefined,
      icon: icon ?? '',
      price: pointCost,
      requires_approval: requiresApproval,
      requires_scheduling: requiresScheduling,
      limit_type: limitType,
      limit_period: limitPeriod,
      limit_count: limitPeriod === 'unlimited' ? 0 : limitCount,
      // All-Users ⇒ empty; per-user ⇒ names + name-keyed prices (resolved
      // to Profile UUIDs at claim).
      assigned_users: allUsers ? [] : selectedUserNames,
      user_pricing: allUsers
        ? {}
        : Object.fromEntries(selectedUserNames.map(n => [n, perUserPrices[n] ?? pointCost])),
      // QA-7 PR-C: temp setup image key (migrated at claim). Omit when none.
      image_key: imageKey || undefined,
    };
    onSave(draft);
  };

  const handleDeleteConfirmed = () => {
    setConfirmDeleteVisible(false);
    onDelete?.();
  };

  const headerText = useMemo(() => {
    if (!initial) return 'Add reward';
    return canDelete ? 'Edit reward' : 'Customize';
  }, [initial, canDelete]);

  const periodUnit =
    limitPeriod === 'daily'
      ? 'day'
      : limitPeriod === 'weekly'
        ? 'week'
        : limitPeriod === 'monthly'
          ? 'month'
          : 'year';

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
              {/* ---- Basic Info ---- */}
              <Text variant="h3" style={styles.sectionTitle}>
                Basic Info
              </Text>
              <TextInput
                label="Name"
                value={name}
                onChangeText={t => {
                  setName(t);
                  if (t.trim()) setError(null);
                }}
                placeholder="e.g., Movie Night"
                autoCapitalize="sentences"
              />
              <TextInput
                label="Description"
                value={description}
                onChangeText={setDescription}
                placeholder="What is this reward?"
                autoCapitalize="sentences"
                multiline
              />

              <Text variant="caption" color={Colors.textSecondary} style={styles.fieldLabel}>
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
                <Pressable onPress={() => setEmojiPickerVisible(true)} style={styles.iconLabelArea}>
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

              {/* QA-7 PR-C image picker — QA-7 hotfix-2: direct buttons, NOT
                  an ActionSheet. The ActionSheet (a Modal) dismiss raced the
                  iOS picker presentation and the gallery failed silently —
                  worse here, nested inside the editor's PortalSafeModal.
                  Direct buttons match the working chore PhotoCapture. Uploads
                  to setup/{session}/…; migrated to rewards/{household}/… at
                  claim. */}
              <View style={styles.imagePicker}>
                {imageUploading ? (
                  <Text variant="caption" color={Colors.textTertiary}>
                    Uploading…
                  </Text>
                ) : imageUri ? (
                  <Image source={{ uri: imageUri }} style={styles.imagePreview} />
                ) : imageKey ? (
                  <View style={styles.imageAttached}>
                    <Ionicons name="checkmark-circle" size={28} color={Colors.primary} />
                    <Text variant="caption" color={Colors.textSecondary}>
                      Image added
                    </Text>
                  </View>
                ) : (
                  <>
                    <Ionicons name="camera-outline" size={32} color={Colors.textTertiary} />
                    <Text variant="caption" color={Colors.textTertiary} style={styles.imageHint}>
                      No image
                    </Text>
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
                  <Text variant="caption" weight="semiBold" color={Colors.primary}>
                    Take Photo
                  </Text>
                </Pressable>
                <Pressable
                  style={styles.imageButton}
                  onPress={pickImage('library')}
                  accessibilityRole="button"
                  accessibilityLabel="Choose from gallery"
                >
                  <Ionicons name="images-outline" size={18} color={Colors.primary} />
                  <Text variant="caption" weight="semiBold" color={Colors.primary}>
                    Choose from Gallery
                  </Text>
                </Pressable>
              </View>
              {imageUri || imageKey ? (
                <Pressable
                  style={styles.removeImageRow}
                  onPress={removeImage}
                  accessibilityRole="button"
                  accessibilityLabel="Remove image"
                >
                  <Ionicons name="trash-outline" size={16} color={Colors.error} />
                  <Text variant="caption" color={Colors.error}>
                    Remove Image
                  </Text>
                </Pressable>
              ) : null}

              {/* ---- Point Cost ---- */}
              <Text variant="h3" style={styles.sectionTitle}>
                Point Cost
              </Text>
              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  <Text variant="body" weight="semiBold">
                    All Users
                  </Text>
                  <Text variant="caption" color={Colors.textTertiary}>
                    Apply the same price to everyone
                  </Text>
                </View>
                <ToggleSwitch
                  value={allUsers}
                  onValueChange={v => {
                    setAllUsers(v);
                    if (v) setSelectedUserNames([]);
                  }}
                />
              </View>

              {allUsers ? (
                <>
                  <PointStepper value={pointCost} onChange={setPointCost} step={10} />
                  <Text variant="caption" color={Colors.textTertiary} style={styles.helperText}>
                    10 points = $1.00
                  </Text>
                </>
              ) : (
                <>
                  <Text variant="caption" color={Colors.textSecondary} style={styles.fieldLabel}>
                    Select members and set their price
                  </Text>
                  {pricedMembers.map(member => {
                    const selected = selectedUserNames.includes(member.name);
                    return (
                      <View key={member.name} style={styles.memberRow}>
                        <Pressable
                          style={styles.memberCheckRow}
                          onPress={() => toggleUserSelected(member.name)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                        >
                          <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                            {selected ? (
                              <Ionicons name="checkmark" size={14} color={Colors.white} />
                            ) : null}
                          </View>
                          <Avatar
                            name={member.name}
                            size="sm"
                            backgroundColor={member.avatar_color}
                          />
                          <Text variant="body" style={styles.memberName}>
                            {member.name}
                          </Text>
                        </Pressable>
                        {selected ? (
                          <View
                            style={[
                              styles.memberPriceStepper,
                              attemptedSave &&
                                (perUserPrices[member.name] ?? 0) <= 0 &&
                                styles.memberPriceStepperInvalid,
                            ]}
                          >
                            <PointStepper
                              value={perUserPrices[member.name] ?? pointCost}
                              onChange={v => setUserPrice(member.name, v)}
                              step={10}
                            />
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                  {pricedMembers.length === 0 ? (
                    <Text variant="caption" color={Colors.textTertiary} style={styles.helperText}>
                      No members found in this household.
                    </Text>
                  ) : null}
                </>
              )}

              {/* ---- Redemption Limits ---- */}
              <Text variant="h3" style={styles.sectionTitle}>
                Redemption Limits
              </Text>

              <Text variant="caption" color={Colors.textSecondary} style={styles.fieldLabel}>
                Limit Type
              </Text>
              <SegmentedToggle
                options={LIMIT_TYPES}
                value={limitType}
                onChange={setLimitType}
                size="sm"
                fullWidth
              />

              <Text variant="caption" color={Colors.textSecondary} style={styles.fieldLabel}>
                Limit Period
              </Text>
              <SegmentedToggle
                options={LIMIT_PERIODS}
                value={limitPeriod}
                onChange={setLimitPeriod}
                size="sm"
                fullWidth
              />

              {limitPeriod !== 'unlimited' ? (
                <>
                  <Text variant="caption" color={Colors.textSecondary} style={styles.fieldLabel}>
                    Limit Count
                  </Text>
                  <View style={styles.stepperRow}>
                    <Pressable
                      style={styles.stepperButton}
                      onPress={() => setLimitCount(Math.max(1, limitCount - 1))}
                      accessibilityRole="button"
                      accessibilityLabel="Decrease limit count"
                    >
                      <Ionicons name="remove" size={20} color={Colors.textPrimary} />
                    </Pressable>
                    <Text variant="h3">{limitCount}</Text>
                    <Pressable
                      style={styles.stepperButton}
                      onPress={() => setLimitCount(limitCount + 1)}
                      accessibilityRole="button"
                      accessibilityLabel="Increase limit count"
                    >
                      <Ionicons name="add" size={20} color={Colors.textPrimary} />
                    </Pressable>
                  </View>
                  <Text variant="caption" color={Colors.textTertiary} style={styles.helperText}>
                    Limits reset at the start of each {periodUnit}
                  </Text>
                </>
              ) : null}

              {limitPeriod === 'weekly' ? (
                <>
                  <Text variant="caption" color={Colors.textSecondary} style={styles.fieldLabel}>
                    Weekly Reset Day
                  </Text>
                  <View style={styles.dayRow}>
                    {DAYS_OF_WEEK.map((day, index) => {
                      const active = weeklyResetDay === index;
                      return (
                        <Pressable
                          key={day}
                          style={[styles.dayChip, active && styles.dayChipActive]}
                          onPress={() => onChangeWeeklyResetDay?.(index)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                        >
                          <Text
                            variant="caption"
                            weight="semiBold"
                            color={active ? Colors.white : Colors.textSecondary}
                          >
                            {day}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <Text variant="caption" color={Colors.textTertiary} style={styles.helperText}>
                    All weekly rewards share this reset day
                  </Text>
                </>
              ) : null}

              {limitPeriod === 'monthly' ? (
                <>
                  <Text variant="caption" color={Colors.textSecondary} style={styles.fieldLabel}>
                    Monthly Reset Day
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.monthlyDayContent}
                  >
                    {MONTHLY_DAYS.map(day => {
                      const active = monthlyResetDay === day;
                      return (
                        <Pressable
                          key={day}
                          style={[styles.monthlyChip, active && styles.dayChipActive]}
                          onPress={() => onChangeMonthlyResetDay?.(day)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                        >
                          <Text
                            variant="caption"
                            weight="semiBold"
                            color={active ? Colors.white : Colors.textSecondary}
                          >
                            {day}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  <Text variant="caption" color={Colors.textTertiary} style={styles.helperText}>
                    All monthly rewards share this reset day
                  </Text>
                </>
              ) : null}

              {/* ---- Options ---- */}
              <Text variant="h3" style={styles.sectionTitle}>
                Options
              </Text>
              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  <Text variant="body" weight="semiBold">
                    Require scheduling
                  </Text>
                  <Text variant="caption" color={Colors.textTertiary}>
                    Users must pick a date/time when redeeming
                  </Text>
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
                  <Text variant="body" weight="semiBold">
                    Require approval
                  </Text>
                  <Text variant="caption" color={Colors.textTertiary}>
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
              <Text variant="caption" color={Colors.textTertiary} style={styles.noteText}>
                All admins are notified on any redemption.
              </Text>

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

            {Platform.OS === 'ios' && keyboardOpen ? (
              <Pressable
                onPress={() => Keyboard.dismiss()}
                style={styles.keyboardDoneBar}
                accessibilityRole="button"
                accessibilityLabel="Dismiss keyboard"
              >
                <Text variant="button" color={Colors.primary}>
                  Done
                </Text>
              </Pressable>
            ) : null}
          </KeyboardAvoidingView>

          {/* QA-6 Issue 3: EmojiPicker + ConfirmDialog must be DESCENDANTS of
              the editor's PortalSafeModal (iOS can't present a sibling modal
              over the open editor). */}
          <EmojiPicker
            visible={emojiPickerVisible}
            onClose={() => setEmojiPickerVisible(false)}
            onSelect={emoji => {
              setIcon(emoji);
              setEmojiPickerVisible(false);
            }}
            categories={REWARD_ICON_CATEGORIES}
            title="Choose a reward icon"
            selectedEmoji={icon ?? undefined}
          />

          <ConfirmDialog
            visible={confirmDeleteVisible}
            title="Remove this reward?"
            message="It will be removed from your setup. You can add it back from the suggestions."
            confirmLabel="Remove"
            destructive
            onConfirm={handleDeleteConfirmed}
            onCancel={() => setConfirmDeleteVisible(false)}
          />

          {/* QA-10 Item 2: feedback FAB rendered INSIDE the editor's
              PortalSafeModal so its feedback modal presents over the open
              editor on iOS (the QA-6 Issue 1/3 sibling-nesting fix). Anon-
              session relay already supported. Parity with SetupChoreEditor. */}
          <FeedbackButton />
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
  sectionTitle: { marginTop: Spacing.sm, marginBottom: 4 },
  fieldLabel: { marginTop: 4 },
  helperText: { textAlign: 'center' },
  noteText: { fontStyle: 'italic' },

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

  // -- Image picker (matches in-app dashed box) -----------------------------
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
  imagePreview: { width: '100%', height: '100%', borderRadius: BorderRadius.md },
  imageAttached: { alignItems: 'center', gap: 4 },
  imageHint: { marginTop: 4 },
  imageButtonRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xs },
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
  removeImageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.xs,
    minHeight: 36,
  },

  // -- Toggles --------------------------------------------------------------
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 52,
  },
  toggleInfo: { flex: 1, marginRight: Spacing.sm },

  // -- Count stepper --------------------------------------------------------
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

  // -- Per-user pricing -----------------------------------------------------
  memberRow: { marginBottom: Spacing.xs },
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
  checkboxSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  memberName: { flex: 1 },
  memberPriceStepper: { marginLeft: Spacing.xl, marginBottom: Spacing.xs },
  memberPriceStepperInvalid: {
    borderWidth: 1,
    borderColor: Colors.error,
    borderRadius: BorderRadius.sm,
    padding: 2,
  },

  // -- Reset day pickers ----------------------------------------------------
  dayRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginVertical: Spacing.xs },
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
  dayChipActive: { backgroundColor: Colors.primary },
  monthlyDayContent: { gap: 6, paddingVertical: 2 },
  monthlyChip: {
    width: 38,
    height: 38,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // -- Footer ---------------------------------------------------------------
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  footerButton: { flex: 1 },
  keyboardDoneBar: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    backgroundColor: Colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    alignItems: 'flex-end',
  } as ViewStyle,
});
