/**
 * SetupRewardEditor — modal overlay used by (setup)/rewards.tsx for
 * the reward tap-to-edit flow (Phase 3 hotfix 7, Item 3).
 *
 * Same shape as SetupChoreEditor (sibling) but narrower — rewards
 * don't have a schedule. Fields: name, description, icon, price
 * (points), redemption-limit period + count.
 *
 * QA-3 Item 7: the limit period now offers the full in-app set
 * (Unlimited / Daily / Weekly / Monthly / Yearly) rather than the old
 * Unlimited-or-Monthly toggle, and an optional multiline description
 * was added. requires_approval=true / requires_scheduling=false remain
 * hardcoded — an intentional onboarding simplification (scheduling +
 * per-user pricing + image upload stay in the post-signup admin editor;
 * see QA3_SETUP_PARITY_AUDIT.md "Design Decisions").
 *
 * Save validation: name non-empty, price > 0.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { BorderRadius, Colors, Spacing } from '../../constants';
import { REWARD_ICON_CATEGORIES } from '../../constants/rewardIcons';
import {
  Button,
  ConfirmDialog,
  EmojiPicker,
  PortalSafeModal,
  SegmentedToggle,
  Text,
  TextInput,
} from '../ui';
import type { SetupReward } from '../../services/setup';

export type SetupRewardDraft = SetupReward;

interface SetupRewardEditorProps {
  visible: boolean;
  initial: SetupRewardDraft | null;
  canDelete: boolean;
  onSave: (reward: SetupRewardDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
}

// Full in-app limit-period set (mirrors mocks/rewards LimitPeriod and the
// (admin)/rewards editor). 'unlimited' is an explicit enum value, not
// null; limit_count is ignored (sent as 0) when unlimited.
type LimitPeriod = NonNullable<SetupReward['limit_period']>;

const LIMIT_OPTIONS: { value: LimitPeriod; label: string }[] = [
  { value: 'unlimited', label: 'Unlimited' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

// "Times per <unit>" caption for the count field, per selected period.
const PERIOD_UNIT: Record<Exclude<LimitPeriod, 'unlimited'>, string> = {
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
  yearly: 'year',
};

// Phase 3 hotfix 10 Item 4: KeyboardDoneAccessory + inputAccessoryViewID
// don't work through the RNModal native-window boundary on iOS — the
// previous nativeID lookup silently no-op'd even after Hotfix 9 moved
// the accessory inside the modal tree. Switched to a Keyboard.addListener
// + always-on-top "Done" Pressable approach that doesn't depend on iOS
// InputAccessoryView resolution.

export function SetupRewardEditor({
  visible,
  initial,
  canDelete,
  onSave,
  onDelete,
  onClose,
}: SetupRewardEditorProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('🎁');
  const [priceStr, setPriceStr] = useState('');
  const [limitPeriod, setLimitPeriod] = useState<LimitPeriod>('unlimited');
  const [limitCountStr, setLimitCountStr] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [emojiPickerVisible, setEmojiPickerVisible] = useState(false);
  const [confirmDeleteVisible, setConfirmDeleteVisible] = useState(false);
  // Phase 3 hotfix 10 Item 4: track keyboard visibility so we can show
  // an explicit Done bar above the keyboard when iOS numeric keypads
  // are up. iOS numeric pads have no Return key — the previous
  // KeyboardDoneAccessory approach failed to resolve through the
  // modal's native window. This listener-driven approach is
  // architecture-independent.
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
      setIcon(initial.icon || '🎁');
      setPriceStr(initial.price > 0 ? String(initial.price) : '');
      const lp = initial.limit_period;
      if (lp && lp !== 'unlimited') {
        setLimitPeriod(lp);
        setLimitCountStr(initial.limit_count ? String(initial.limit_count) : '');
      } else {
        setLimitPeriod('unlimited');
        setLimitCountStr('');
      }
    } else {
      setName('');
      setDescription('');
      setIcon('🎁');
      setPriceStr('');
      setLimitPeriod('unlimited');
      setLimitCountStr('');
    }
    setError(null);
  }, [visible, initial]);

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a reward name.');
      return;
    }
    const price = parseInt(priceStr || '0', 10);
    if (!Number.isFinite(price) || price <= 0) {
      setError('Please enter a positive point price.');
      return;
    }
    const draft: SetupRewardDraft = {
      name: trimmed,
      description: description.trim() || undefined,
      icon,
      price,
      requires_approval: true,
      requires_scheduling: false,
      limit_period: limitPeriod,
      limit_count:
        limitPeriod === 'unlimited' ? 0 : Math.max(0, parseInt(limitCountStr || '0', 10) || 0),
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

  return (
    <>
      <PortalSafeModal visible={visible} onRequestClose={onClose}>
        {/* Phase 3 hotfix 8 Item 5: SafeAreaView edges=['top'] keeps the
            "Customize" header (and the "Unlimited / Monthly Cap" toggle
            below it, which Bryson called out specifically) below the
            iPhone status bar. Same fix as SetupChoreEditor. */}
        <SafeAreaView style={styles.container} edges={['top']}>
          {/* KeyboardAvoidingView so the footer Save button stays above
              the keyboard when name/price/limitCount TextInputs are
              focused. Mirrors the SetupChoreEditor pattern in the
              sibling file. */}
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
                  placeholder="e.g. Movie night"
                  autoCapitalize="sentences"
                />
              </View>

              {/* QA-3 Item 7: optional multiline description, matching the
                  in-app reward editor's Description field. */}
              <View style={styles.fieldGroup}>
                <Text variant="caption" color={Colors.textSecondary}>
                  Description (optional)
                </Text>
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Add details kids will see"
                  autoCapitalize="sentences"
                  multiline
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text variant="caption" color={Colors.textSecondary}>
                  Cost (points)
                </Text>
                <TextInput
                  value={priceStr}
                  onChangeText={raw => setPriceStr(raw.replace(/\D/g, '').slice(0, 5))}
                  placeholder="50"
                  keyboardType="numeric"
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text variant="caption" color={Colors.textSecondary}>
                  Redemption limit
                </Text>
                <SegmentedToggle
                  options={LIMIT_OPTIONS}
                  value={limitPeriod}
                  onChange={setLimitPeriod}
                  size="sm"
                  fullWidth
                />
              </View>

              {limitPeriod !== 'unlimited' ? (
                <View style={styles.fieldGroup}>
                  <Text variant="caption" color={Colors.textSecondary}>
                    Times per {PERIOD_UNIT[limitPeriod]}
                  </Text>
                  <TextInput
                    value={limitCountStr}
                    onChangeText={raw => setLimitCountStr(raw.replace(/\D/g, '').slice(0, 3))}
                    placeholder="4"
                    keyboardType="numeric"
                  />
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
            {/* Phase 3 hotfix 10 Item 4: explicit Done bar when an iOS
                numeric keyboard is up. Replaces the
                KeyboardDoneAccessory + inputAccessoryViewID approach
                that silently failed across the RNModal native-window
                boundary. Architecture-independent — works because we
                listen to Keyboard events directly and render an in-tree
                Pressable, no native-context resolution involved. */}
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

          {/* QA-6 Issue 3: EmojiPicker + ConfirmDialog must be DESCENDANTS
              of the editor's PortalSafeModal — on iOS a sibling modal can't
              present over the open editor, so the icon picker never opened.
              (Same fix as SetupChoreEditor; broken on iOS everywhere.) */}
          <EmojiPicker
            visible={emojiPickerVisible}
            onClose={() => setEmojiPickerVisible(false)}
            onSelect={emoji => {
              setIcon(emoji);
              setEmojiPickerVisible(false);
            }}
            categories={REWARD_ICON_CATEGORIES}
            title="Choose a reward icon"
            selectedEmoji={icon}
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
  fieldGroup: {
    gap: Spacing.xs,
  },
  footer: {
    flexDirection: 'row',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  // Each footer button takes 50% of the row when both Save+Delete are
  // rendered; when only Save is rendered (new-reward mode), its flex:1
  // parent fills the whole row → effectively full-width still. (QA-1 #6)
  footerButton: {
    flex: 1,
  },
  // Phase 3 hotfix 10 Item 4 — Done bar shown above the keyboard
  // when an iOS numeric pad is up. Inline-rendered Pressable so it
  // works regardless of the modal/native-window architecture.
  keyboardDoneBar: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    backgroundColor: Colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    alignItems: 'flex-end',
  },
});
