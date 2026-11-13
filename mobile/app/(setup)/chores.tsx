/**
 * /(setup)/chores — preset-driven chore picker with tap-to-edit flow
 * (Phase 3 hotfix 7 Item 2).
 *
 * Two card grids in series:
 *   1. "Your chores" — the SetupChore entries already in setupStore
 *      (rendered with a delete chip + checkmark). Tap → re-open the
 *      editor with the stored customized values.
 *   2. "Suggested" — presets from choreTemplates that aren't already
 *      added by name. Tap → open the editor with template-derived
 *      defaults.
 *
 * Saving in the editor either pushes a new chore (preset-add path) or
 * patches the existing entry in place (re-edit path). Continue is
 * gated on having ≥1 chore added (Item 2g).
 *
 * QA-2 #10: the "Scheduled vs on-request" explainer popup previously
 * one-shot fired here on first preset tap; it's now triggered by an (i)
 * info icon inside the chore editors via ChoreSchedulingExplainer.
 */

import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Href, useRouter } from 'expo-router';

import { Colors, Spacing } from '../../src/constants';
import { Button, ConfirmDialog, ScreenFooter, Text } from '../../src/components/ui';
import {
  SetupChoreEditor,
  type SetupChoreDraft,
} from '../../src/components/setup/SetupChoreEditor';
import { choreTemplates, type ChoreTemplate } from '../../src/mocks/choreTemplates';
import type { SetupChore } from '../../src/services/setup';
import { useSetupStore } from '../../src/stores';
import { goBackOrReplace } from '../../src/utils/backNav';
import { SetupStepHeader } from '../../src/components/setup/SetupStepHeader';
import { PresetCardGrid } from '../../src/components/setup/PresetCardGrid';
import { SetupTitleArea } from '../../src/components/setup/SetupTitleArea';
import { useSetupContinue } from '../../src/hooks';

function templateToDraft(template: ChoreTemplate): SetupChoreDraft {
  const isOnRequest = template.defaultScheduleType === 'on_request';
  return {
    name: template.name,
    icon: template.icon,
    description: template.description,
    effort_level: template.suggestedEffort,
    // QA-3 Item 3: carry the template's suggested points through; the editor's
    // PointStepper lets the parent adjust. requires_approval follows points > 0
    // (mirrors the in-app editor), finalized in SetupChoreEditor.handleSave.
    reward_points: template.suggestedPoints,
    requires_photo: false,
    requires_approval: template.suggestedPoints > 0,
    schedule_type: isOnRequest ? 'on_request' : 'recurring',
    // Bryson catalog: the preset now carries its FULL default schedule, so the
    // editor opens pre-filled (no blank pick required). recurrenceDays use the
    // JS Sun=0 convention — see choreTemplates.ts.
    recurrence_pattern: isOnRequest ? '' : (template.recurrencePattern ?? 'weekly'),
    recurrence_days: template.recurrenceDays ?? [],
    monthly_days: template.monthlyDays ?? [],
    monthly_rules: template.monthlyRules ?? [],
    recurrence_interval: template.recurrenceInterval ?? 1,
    reminder_interval: isOnRequest ? (template.reminderInterval ?? 'weekly') : undefined,
    room: template.room,
    category: template.category,
  };
}

export default function SetupChores() {
  const router = useRouter();
  const chores = useSetupStore(s => s.chores);
  const members = useSetupStore(s => s.members);
  const patch = useSetupStore(s => s.patch);

  const [editorVisible, setEditorVisible] = useState(false);
  const [editorInitial, setEditorInitial] = useState<SetupChoreDraft | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);
  // Bryson UR #12: assignment-mode seed for the editor when adding a preset
  // (flagged presets open in Rotate). Reset to 'same' on other open paths.
  const [editorRotationSeed, setEditorRotationSeed] = useState<'same' | 'rotate'>('same');

  // Suggestions grouped by Bryson's category titles. Each category renders as
  // its own titled section; categories whose presets are all already added are
  // skipped (no empty headers). Dedupe is by name (matches setupStore.chores).
  const suggestedByCategory = useMemo(() => {
    const addedNames = new Set(chores.map(c => c.name));
    return Object.entries(choreTemplates)
      .map(([category, templates]) => ({
        category,
        templates: templates.filter(t => !addedNames.has(t.name)),
      }))
      .filter(group => group.templates.length > 0);
  }, [chores]);

  // Suggestion lookup for PresetCardGrid's data-driven onAddSuggestion
  // (names are unique across the catalog — same key dedupe uses).
  const templateByName = useMemo(
    () =>
      new Map(
        Object.values(choreTemplates)
          .flat()
          .map(t => [t.name, t])
      ),
    []
  );

  const openEditorForExisting = useCallback(
    (idx: number) => {
      setEditorInitial(chores[idx]);
      setEditingIndex(idx);
      setEditorRotationSeed('same');
      setEditorVisible(true);
    },
    [chores]
  );

  // QA-2 #10: removed the one-shot first-preset-tap trigger that opened
  // a "Scheduled vs on-request" explainer over the setup list page. The
  // explainer is now user-triggered from inside the chore editors via
  // an (i) info icon next to the Schedule Type toggle — see
  // ChoreSchedulingExplainer. The getExplainerSeen / setExplainerSeen
  // storage helpers are retained but unused (dormant for rollback).
  const openEditorForPreset = useCallback((template: ChoreTemplate) => {
    setEditorInitial(templateToDraft(template));
    setEditingIndex(null);
    // Bryson UR #12: flagged presets open the editor in Rotate mode.
    setEditorRotationSeed(template.defaultAssignmentMode ?? 'same');
    setEditorVisible(true);
  }, []);

  // QA-3 Item 2: "Create your own" path. Opens the editor with a null
  // initial so SetupChoreEditor renders its blank "Add chore" form
  // (empty name, default icon/effort, recurring/weekly). Save lands on
  // the same new-chore push path as a preset add (editingIndex === null).
  const openEditorForBlank = useCallback(() => {
    setEditorInitial(null);
    setEditingIndex(null);
    setEditorRotationSeed('same');
    setEditorVisible(true);
  }, []);

  const handleEditorSave = useCallback(
    (draft: SetupChoreDraft) => {
      if (editingIndex !== null) {
        // Re-edit path.
        const next = chores.map((c, i) => (i === editingIndex ? draft : c)) as SetupChore[];
        patch({ chores: next });
      } else {
        patch({ chores: [...chores, draft] });
      }
      setEditorVisible(false);
      setEditorInitial(null);
      setEditingIndex(null);
    },
    [chores, editingIndex, patch]
  );

  const handleEditorDelete = useCallback(() => {
    if (editingIndex === null) return;
    const next = chores.filter((_, i) => i !== editingIndex);
    patch({ chores: next });
    setEditorVisible(false);
    setEditorInitial(null);
    setEditingIndex(null);
  }, [chores, editingIndex, patch]);

  const handleCardDelete = useCallback(() => {
    if (confirmDeleteIdx === null) return;
    const idx = confirmDeleteIdx;
    setConfirmDeleteIdx(null);
    const next = chores.filter((_, i) => i !== idx);
    patch({ chores: next });
  }, [chores, confirmDeleteIdx, patch]);

  const handleContinue = useSetupContinue('/(setup)/rewards' as Href);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <SetupStepHeader
        step={2}
        onBack={() => goBackOrReplace(router, '/(setup)/members' as Href)}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <SetupTitleArea
          title="Add chores"
          subtitle="Tap a suggestion to add and customize it. You can edit or remove anything later."
        />
        {/* PresetCardGrid renders sibling sections; this wrapper spaces them. */}
        <View style={styles.grid}>
          <PresetCardGrid
            addedTitle={`Your chores (${chores.length})`}
            addedItems={chores.map((chore, idx) => ({
              key: `${chore.name}-${idx}`,
              icon: chore.icon,
              label: chore.name,
            }))}
            onEditAdded={openEditorForExisting}
            onRemoveAdded={setConfirmDeleteIdx}
            createTitle="Add a chore"
            createAccessibilityLabel="Create your own chore"
            onCreateOwn={openEditorForBlank}
            suggestionSections={suggestedByCategory.map(({ category, templates }) => ({
              title: category,
              items: templates.map(t => ({ key: t.name, icon: t.icon, label: t.name })),
            }))}
            onAddSuggestion={item => {
              const template = templateByName.get(item.key);
              if (template) openEditorForPreset(template);
            }}
            fallbackIcon="📋"
          />
        </View>
      </ScrollView>

      <ScreenFooter style={styles.cta}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.summary}>
          {chores.length === 0
            ? 'Add at least 1 chore to continue'
            : `${chores.length} chore${chores.length === 1 ? '' : 's'} added`}
        </Text>
        <Button
          title="Continue"
          fullWidth
          onPress={handleContinue}
          disabled={chores.length === 0}
        />
      </ScreenFooter>

      <SetupChoreEditor
        visible={editorVisible}
        initial={editorInitial}
        canDelete={editingIndex !== null}
        members={members}
        initialRotationMode={editorRotationSeed}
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
        title="Remove this chore?"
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
