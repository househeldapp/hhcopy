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
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { Button, ConfirmDialog, EmojiIcon, Text } from '../../src/components/ui';
import {
  SetupChoreEditor,
  type SetupChoreDraft,
} from '../../src/components/setup/SetupChoreEditor';
import { choreTemplates, type ChoreTemplate } from '../../src/mocks/choreTemplates';
import type { SetupChore } from '../../src/services/setup';
import { useSetupStore } from '../../src/stores';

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

  const handleContinue = useCallback(() => {
    router.push('/(setup)/rewards' as Href);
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
          Step 2 of 5
        </Text>
      </View>

      <View style={styles.titleArea}>
        <Text variant="h2">Add chores</Text>
        <Text variant="body" color={Colors.textSecondary}>
          Tap a suggestion to add and customize it. You can edit or remove anything later.
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {chores.length > 0 ? (
          <View style={styles.section}>
            <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
              Your chores ({chores.length})
            </Text>
            <View style={styles.grid}>
              {chores.map((chore, idx) => (
                <Pressable
                  key={`${chore.name}-${idx}`}
                  style={styles.addedCard}
                  onPress={() => openEditorForExisting(idx)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${chore.name}`}
                >
                  <View style={styles.checkmark}>
                    <Ionicons name="checkmark" size={12} color={Colors.surface} />
                  </View>
                  <EmojiIcon
                    emoji={chore.icon || '📋'}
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
                    {chore.name}
                  </Text>
                  <Pressable
                    onPress={e => {
                      e.stopPropagation();
                      setConfirmDeleteIdx(idx);
                    }}
                    style={styles.deleteChip}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${chore.name}`}
                  >
                    <Ionicons name="close" size={12} color={Colors.error} />
                  </Pressable>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {/* QA-3 Item 2: blank-slate entry — its own row above the category
            sections. Dashed outline + primary "+" so it reads as "create". */}
        <View style={styles.section}>
          <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
            Add a chore
          </Text>
          <View style={styles.grid}>
            <Pressable
              style={styles.createCard}
              onPress={openEditorForBlank}
              accessibilityRole="button"
              accessibilityLabel="Create your own chore"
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
                    emoji={template.icon || '📋'}
                    size="md"
                    containerBg={Colors.emojiTintNeutral}
                    containerRadius="md"
                  />
                  <Text variant="caption" numberOfLines={2} style={styles.cardLabel}>
                    {template.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.cta}>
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
      </View>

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
        // Bryson UR #13: from the blank editor, drop back to this screen's
        // suggestions grid so the user can grab a preset instead.
        onStartFromSuggestion={() => {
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
  // Phase 3 hotfix 8 Item 6: flexBasis + flexGrow so cards fill the
  // row width instead of leaving a ~31px dead strip on the right.
  // 3 per row on iPhone (343pt usable); min width keeps tablets from
  // stretching cards too wide.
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
    gap: 6,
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
    gap: 6,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  // QA-3 Item 2: "Create your own" card. Dashed outline + centered
  // content distinguishes it from the solid-surface preset cards. Same
  // flex sizing so it slots into the grid as a normal cell.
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
