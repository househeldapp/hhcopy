/**
 * /(setup)/rewards — preset-driven reward picker with tap-to-edit flow
 * (Phase 3 hotfix 7 Items 3 + 4).
 *
 * Same shape as the updated (setup)/chores.tsx: two card grids ("Your
 * rewards" + "Suggested"), tap to open SetupRewardEditor. Rewards
 * don't need the first-time explainer popup (chores already taught
 * the concept on the prior screen) but require a minimum 3 rewards
 * before Continue.
 */

import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { Button, ConfirmDialog, EmojiIcon, Text } from '../../src/components/ui';
import {
  SetupRewardEditor,
  type SetupRewardDraft,
} from '../../src/components/setup/SetupRewardEditor';
import { rewardTemplates, type RewardTemplate } from '../../src/constants/rewardTemplates';
import { type SetupReward } from '../../src/services/setup';
import { useSetupStore } from '../../src/stores';

function templateToDraft(template: RewardTemplate): SetupRewardDraft {
  return {
    name: template.name,
    icon: template.icon,
    description: template.description,
    price: template.suggestedPoints,
    requires_approval: template.requiresApproval,
    requires_scheduling: template.requiresScheduling,
    limit_type: template.limitType,
    limit_period: template.limitPeriod,
    limit_count: template.limitCount,
  };
}

export default function SetupRewards() {
  const router = useRouter();
  const rewards = useSetupStore(s => s.rewards);
  const members = useSetupStore(s => s.members);
  const weeklyResetDay = useSetupStore(s => s.weeklyResetDay);
  const monthlyResetDay = useSetupStore(s => s.monthlyResetDay);
  const patch = useSetupStore(s => s.patch);

  const [editorVisible, setEditorVisible] = useState(false);
  const [editorInitial, setEditorInitial] = useState<SetupRewardDraft | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);

  // Suggestions grouped by Bryson's category titles — same pattern as
  // (setup)/chores.tsx. Each category renders as its own titled section;
  // categories whose presets are all already added are skipped (no empty
  // headers). Dedupe is by name (matches setupStore.rewards).
  const suggestedByCategory = useMemo(() => {
    const addedNames = new Set(rewards.map(r => r.name));
    return Object.entries(rewardTemplates)
      .map(([category, templates]) => ({
        category,
        templates: templates.filter(t => !addedNames.has(t.name)),
      }))
      .filter(group => group.templates.length > 0);
  }, [rewards]);

  const openEditorForExisting = useCallback(
    (idx: number) => {
      setEditorInitial(rewards[idx]);
      setEditingIndex(idx);
      setEditorVisible(true);
    },
    [rewards]
  );

  const openEditorForPreset = useCallback((template: RewardTemplate) => {
    setEditorInitial(templateToDraft(template));
    setEditingIndex(null);
    setEditorVisible(true);
  }, []);

  // Bryson UR #14: "Create your own" path — mirrors (setup)/chores.tsx
  // openEditorForBlank. Null initial renders the editor's blank "Add
  // reward" form; save lands on the same new-reward push path.
  const openEditorForBlank = useCallback(() => {
    setEditorInitial(null);
    setEditingIndex(null);
    setEditorVisible(true);
  }, []);

  const handleEditorSave = useCallback(
    (draft: SetupRewardDraft) => {
      if (editingIndex !== null) {
        const next = rewards.map((r, i) => (i === editingIndex ? draft : r)) as SetupReward[];
        patch({ rewards: next });
      } else {
        patch({ rewards: [...rewards, draft] });
      }
      setEditorVisible(false);
      setEditorInitial(null);
      setEditingIndex(null);
    },
    [rewards, editingIndex, patch]
  );

  const handleEditorDelete = useCallback(() => {
    if (editingIndex === null) return;
    const next = rewards.filter((_, i) => i !== editingIndex);
    patch({ rewards: next });
    setEditorVisible(false);
    setEditorInitial(null);
    setEditingIndex(null);
  }, [rewards, editingIndex, patch]);

  const handleCardDelete = useCallback(() => {
    if (confirmDeleteIdx === null) return;
    const idx = confirmDeleteIdx;
    setConfirmDeleteIdx(null);
    const next = rewards.filter((_, i) => i !== idx);
    patch({ rewards: next });
  }, [rewards, confirmDeleteIdx, patch]);

  const handleContinue = useCallback(() => {
    router.push('/(setup)/allowance' as Href);
  }, [router]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text variant="caption" color={Colors.textSecondary}>
          Step 3 of 5
        </Text>
      </View>

      <View style={styles.titleArea}>
        <Text variant="h2">Add rewards</Text>
        <Text variant="body" color={Colors.textSecondary}>
          Kids redeem these with the points they earn. Tap a suggestion to add and customize.
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {rewards.length > 0 ? (
          <View style={styles.section}>
            <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
              Your rewards ({rewards.length})
            </Text>
            <View style={styles.grid}>
              {rewards.map((reward, idx) => (
                <Pressable
                  key={`${reward.name}-${idx}`}
                  style={styles.addedCard}
                  onPress={() => openEditorForExisting(idx)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${reward.name}`}
                >
                  <View style={styles.checkmark}>
                    <Ionicons name="checkmark" size={12} color={Colors.surface} />
                  </View>
                  <EmojiIcon
                    emoji={reward.icon || '🎁'}
                    size="md"
                    containerBg={Colors.emojiTintNeutral}
                    containerRadius="md"
                  />
                  <Text
                    variant="caption"
                    weight="semiBold"
                    numberOfLines={2}
                    style={styles.cardLabel}
                  >
                    {reward.name}
                  </Text>
                  <Text variant="caption" color={Colors.textSecondary}>
                    {reward.price} pts
                  </Text>
                  <Pressable
                    onPress={e => {
                      e.stopPropagation();
                      setConfirmDeleteIdx(idx);
                    }}
                    style={styles.deleteChip}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${reward.name}`}
                  >
                    <Ionicons name="close" size={12} color={Colors.error} />
                  </Pressable>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {/* Bryson UR #14: blank-slate entry — mirrors the chores screen's
            "Create your own" card. Dashed outline + primary "+" so it reads
            as "create", its own row above the category sections. */}
        <View style={styles.section}>
          <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
            Add a reward
          </Text>
          <View style={styles.grid}>
            <Pressable
              style={styles.createCard}
              onPress={openEditorForBlank}
              accessibilityRole="button"
              accessibilityLabel="Create your own reward"
            >
              <Ionicons name="add" size={28} color={Colors.primary} />
              <Text
                variant="caption"
                weight="semiBold"
                color={Colors.primary}
                numberOfLines={2}
                style={styles.cardLabel}
              >
                Create your own
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Suggestions grouped by category — one titled section per category. */}
        {suggestedByCategory.map(({ category, templates }) => (
          <View key={category} style={styles.section}>
            <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
              {category}
            </Text>
            <View style={styles.grid}>
              {templates.map(template => (
                <Pressable
                  key={template.name}
                  style={styles.presetCard}
                  onPress={() => openEditorForPreset(template)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${template.name}`}
                >
                  <EmojiIcon
                    emoji={template.icon || '🎁'}
                    size="md"
                    containerBg={Colors.emojiTintNeutral}
                    containerRadius="md"
                  />
                  <Text variant="caption" numberOfLines={2} style={styles.cardLabel}>
                    {template.name}
                  </Text>
                  <Text variant="caption" color={Colors.textSecondary}>
                    {template.suggestedPoints} pts
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.cta}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.summary}>
          {rewards.length < 3
            ? `Add at least 3 rewards to continue (${rewards.length}/3 added)`
            : `${rewards.length} rewards added`}
        </Text>
        <Button title="Continue" fullWidth onPress={handleContinue} disabled={rewards.length < 3} />
      </View>

      {/* R2 (Q5): no custom reward image during setup — there's no anonymous
          session credential to authorize a pre-account upload, and reward
          images aren't child PII or consent-critical. Rewards are created at
          commit without a custom image; users add images in the in-app editor
          after onboarding. Omitting onUploadImage hides the editor's image
          picker. */}
      <SetupRewardEditor
        visible={editorVisible}
        initial={editorInitial}
        canDelete={editingIndex !== null}
        members={members}
        weeklyResetDay={weeklyResetDay}
        monthlyResetDay={monthlyResetDay}
        onChangeWeeklyResetDay={day => patch({ weeklyResetDay: day })}
        onChangeMonthlyResetDay={day => patch({ monthlyResetDay: day })}
        onSave={handleEditorSave}
        onDelete={handleEditorDelete}
        onClose={() => {
          setEditorVisible(false);
          setEditorInitial(null);
          setEditingIndex(null);
        }}
      />

      <ConfirmDialog
        visible={confirmDeleteIdx !== null}
        title="Remove this reward?"
        message="You can add it back from the suggestions below."
        confirmLabel="Remove"
        destructive
        onConfirm={handleCardDelete}
        onCancel={() => setConfirmDeleteIdx(null)}
      />
    </SafeAreaView>
  );
}

const CARD_MIN_WIDTH = 96;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  header: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleArea: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  section: {
    gap: Spacing.xs,
  },
  sectionLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  // Phase 3 hotfix 8 Item 6: flex-fill cards instead of fixed-width
  // — see (setup)/chores.tsx for the rationale. Same minWidth so cards
  // don't collapse under tall reward names.
  presetCard: {
    flexBasis: '30%',
    flexGrow: 1,
    minWidth: CARD_MIN_WIDTH,
    minHeight: CARD_MIN_WIDTH,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.xs,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 4,
  },
  addedCard: {
    flexBasis: '30%',
    flexGrow: 1,
    minWidth: CARD_MIN_WIDTH,
    minHeight: CARD_MIN_WIDTH,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.xs,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 4,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  // Bryson UR #14: "Create your own" card — same dashed treatment as the
  // chores screen so the two flows read identically.
  createCard: {
    flexBasis: '30%',
    flexGrow: 1,
    minWidth: CARD_MIN_WIDTH,
    minHeight: CARD_MIN_WIDTH,
    backgroundColor: Colors.background,
    borderRadius: BorderRadius.md,
    padding: Spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderStyle: 'dashed',
  },
  cardLabel: {
    textAlign: 'center',
  },
  checkmark: {
    position: 'absolute',
    top: 4,
    left: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteChip: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cta: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
    gap: Spacing.xs,
  },
  summary: {
    textAlign: 'center',
  },
});
