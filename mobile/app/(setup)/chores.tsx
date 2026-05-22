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
 *      defaults; first tap of the editor lifetime shows the explainer
 *      popup (one-shot per install via SecureStore).
 *
 * Saving in the editor either pushes a new chore (preset-add path) or
 * patches the existing entry in place (re-edit path). Continue is
 * gated on having ≥1 chore added (Item 2g).
 */

import { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { Button, ConfirmDialog, EmojiIcon, PortalSafeModal, Text } from '../../src/components/ui';
import {
  SetupChoreEditor,
  type SetupChoreDraft,
} from '../../src/components/setup/SetupChoreEditor';
import { choreTemplates, type ChoreTemplate } from '../../src/mocks/choreTemplates';
import type { SetupChore } from '../../src/services/setup';
import { useSetupStore } from '../../src/stores';

const EXPLAINER_SEEN_KEY = 'hh_setup_chore_explainer_seen';

const isWeb = Platform.OS === 'web';

async function getExplainerSeen(): Promise<boolean> {
  if (isWeb) {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(EXPLAINER_SEEN_KEY) === '1';
  }
  return (await SecureStore.getItemAsync(EXPLAINER_SEEN_KEY)) === '1';
}

async function setExplainerSeen(): Promise<void> {
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.setItem(EXPLAINER_SEEN_KEY, '1');
    return;
  }
  await SecureStore.setItemAsync(EXPLAINER_SEEN_KEY, '1');
}

const ALL_TEMPLATES: { category: string; template: ChoreTemplate }[] = Object.entries(
  choreTemplates
).flatMap(([category, presets]) => presets.map(template => ({ category, template })));

function templateToDraft(template: ChoreTemplate): SetupChoreDraft {
  return {
    name: template.name,
    icon: template.icon,
    effort_level: template.suggestedEffort,
    reward_points: 5,
    requires_photo: false,
    requires_approval: true,
    schedule_type: template.defaultScheduleType ?? 'recurring',
    // Blank schedule by default per spec Item 2(e). User must pick
    // pattern + days in the editor before Save accepts.
    recurrence_pattern: template.defaultScheduleType === 'on_request' ? '' : 'weekly',
    recurrence_days: [],
    room: template.room,
    category: template.category,
  };
}

export default function SetupChores() {
  const router = useRouter();
  const chores = useSetupStore(s => s.chores);
  const patch = useSetupStore(s => s.patch);

  const [editorVisible, setEditorVisible] = useState(false);
  const [editorInitial, setEditorInitial] = useState<SetupChoreDraft | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [explainerVisible, setExplainerVisible] = useState(false);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);

  // Suggested = templates that aren't already in setupStore.chores
  // (matched by name).
  const suggested = useMemo(() => {
    const addedNames = new Set(chores.map(c => c.name));
    return ALL_TEMPLATES.filter(({ template }) => !addedNames.has(template.name));
  }, [chores]);

  const openEditorForExisting = useCallback(
    (idx: number) => {
      setEditorInitial(chores[idx]);
      setEditingIndex(idx);
      setEditorVisible(true);
    },
    [chores]
  );

  const openEditorForPreset = useCallback(async (template: ChoreTemplate) => {
    // First-time explainer check (Item 2f). One-shot per install.
    const seen = await getExplainerSeen();
    setEditorInitial(templateToDraft(template));
    setEditingIndex(null);
    if (!seen) {
      setExplainerVisible(true);
      // editor opens after explainer dismiss
      return;
    }
    setEditorVisible(true);
  }, []);

  const handleExplainerDismiss = useCallback(async () => {
    await setExplainerSeen();
    setExplainerVisible(false);
    // The user tapped a preset → we stashed the draft → now show the editor.
    if (editorInitial) setEditorVisible(true);
  }, [editorInitial]);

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

        <View style={styles.section}>
          <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
            Suggested
          </Text>
          <View style={styles.grid}>
            {suggested.map(({ template }) => (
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
        onSave={handleEditorSave}
        onDelete={handleEditorDelete}
        onClose={() => {
          setEditorVisible(false);
          setEditorInitial(null);
          setEditingIndex(null);
        }}
      />

      <PortalSafeModal visible={explainerVisible} onRequestClose={handleExplainerDismiss}>
        <View style={styles.explainerBody}>
          <Ionicons
            name="information-circle"
            size={40}
            color={Colors.primary}
            style={styles.explainerIcon}
          />
          <Text variant="h3" style={styles.explainerTitle}>
            Scheduled vs on-request
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.explainerCopy}>
            <Text weight="semiBold">Scheduled</Text> chores happen on the days you pick (e.g. Make
            Bed every weekday morning).{'\n\n'}
            <Text weight="semiBold">On-request</Text> chores only show up when someone needs them
            (e.g. Take Out Trash — done whenever the bin is full).
          </Text>
          <Button title="Got it" onPress={handleExplainerDismiss} fullWidth />
        </View>
      </PortalSafeModal>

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
  explainerBody: {
    padding: Spacing.md,
    gap: Spacing.sm,
    alignItems: 'center',
  },
  explainerIcon: {
    alignSelf: 'center',
  },
  explainerTitle: {
    textAlign: 'center',
  },
  explainerCopy: {
    textAlign: 'center',
    paddingHorizontal: Spacing.sm,
  },
});
