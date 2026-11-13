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
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Href, useRouter } from 'expo-router';

import { Colors, Spacing } from '../../src/constants';
import { Button, ConfirmDialog, ScreenFooter, Text } from '../../src/components/ui';
import {
  SetupRewardEditor,
  type SetupRewardDraft,
} from '../../src/components/setup/SetupRewardEditor';
import { rewardTemplates, type RewardTemplate } from '../../src/constants/rewardTemplates';
import { type SetupReward } from '../../src/services/setup';
import { useSetupStore } from '../../src/stores';
import { SetupStepHeader } from '../../src/components/setup/SetupStepHeader';
import { goBackOrReplace } from '../../src/utils/backNav';
import { PresetCardGrid } from '../../src/components/setup/PresetCardGrid';
import { SetupTitleArea } from '../../src/components/setup/SetupTitleArea';
import { useSetupContinue } from '../../src/hooks';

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

  // Suggestion lookup for PresetCardGrid's data-driven onAddSuggestion
  // (names are unique across the catalog — same key dedupe uses).
  const templateByName = useMemo(
    () =>
      new Map(
        Object.values(rewardTemplates)
          .flat()
          .map(t => [t.name, t])
      ),
    []
  );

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

  const handleContinue = useSetupContinue('/(setup)/allowance' as Href);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <SetupStepHeader step={3} onBack={() => goBackOrReplace(router, '/(setup)/chores' as Href)} />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <SetupTitleArea
          title="Add rewards"
          subtitle="Kids redeem these with the points they earn. Tap a suggestion to add and customize."
        />
        {/* PresetCardGrid renders sibling sections; this wrapper spaces them. */}
        <View style={styles.grid}>
          <PresetCardGrid
            addedTitle={`Your rewards (${rewards.length})`}
            addedItems={rewards.map((reward, idx) => ({
              key: `${reward.name}-${idx}`,
              icon: reward.icon,
              label: reward.name,
              caption: `${reward.price} pts`,
            }))}
            onEditAdded={openEditorForExisting}
            onRemoveAdded={setConfirmDeleteIdx}
            createTitle="Add a reward"
            createAccessibilityLabel="Create your own reward"
            onCreateOwn={openEditorForBlank}
            suggestionSections={suggestedByCategory.map(({ category, templates }) => ({
              title: category,
              items: templates.map(t => ({
                key: t.name,
                icon: t.icon,
                label: t.name,
                caption: `${t.suggestedPoints} pts`,
              })),
            }))}
            onAddSuggestion={item => {
              const template = templateByName.get(item.key);
              if (template) openEditorForPreset(template);
            }}
            fallbackIcon="🎁"
          />
        </View>
      </ScrollView>

      <ScreenFooter style={styles.cta}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.summary}>
          {rewards.length < 3
            ? `Add at least 3 rewards to continue (${rewards.length}/3 added)`
            : `${rewards.length} rewards added`}
        </Text>
        <Button title="Continue" fullWidth onPress={handleContinue} disabled={rewards.length < 3} />
      </ScreenFooter>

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

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  grid: {
    gap: Spacing.md,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    // paddingBottom owned by ScreenFooter (keyboard-aware inset)
    gap: Spacing.xs,
  },
  summary: {
    textAlign: 'center',
  },
});
