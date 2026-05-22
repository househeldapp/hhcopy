/**
 * /(setup)/chores — preset-driven chore picker.
 *
 * Mirrors /(onboarding)/chores.tsx's UX (categorised presets, SuggestionGrid,
 * default selections) but writes to setupStore instead of the live
 * useChoreStore — there's no Household yet, so no createChore() to call.
 * The selected presets get serialised into SetupChore[] on Continue and
 * synced to the backend via patch().
 *
 * Default reward_points = 5 per the existing onboarding default, which
 * keeps the new household's points/rewards/allowance economy working out
 * of the box. Parents can edit points per chore from /(admin)/chores
 * after signup completes.
 */

import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { Colors, Spacing } from '../../src/constants';
import { Button, Text } from '../../src/components/ui';
import {
  SuggestionGrid,
  type SuggestionItem,
} from '../../src/components/onboarding/SuggestionGrid';
import { choreTemplates, type ChoreTemplate } from '../../src/mocks/choreTemplates';
import type { SetupChore } from '../../src/services/setup';
import { useSetupStore } from '../../src/stores';

interface ChoreSuggestionItem extends SuggestionItem {
  category: string;
  template: ChoreTemplate;
}

function presetId(category: string, name: string): string {
  return `${category}::${name}`;
}

const ALL_CHORE_SUGGESTIONS: ChoreSuggestionItem[] = Object.entries(choreTemplates).flatMap(
  ([category, presets]) =>
    presets.map(template => ({
      id: presetId(category, template.name),
      name: template.name,
      icon: template.icon,
      category,
      template,
    }))
);

const DEFAULT_REWARD_POINTS = 5;

export default function SetupChores() {
  const router = useRouter();
  const existingChores = useSetupStore(s => s.chores);
  const patch = useSetupStore(s => s.patch);

  // Phase 2 quick-wins: setup starts with zero chores selected — Bryson
  // wants the parent to deliberately opt-in to each preset rather than
  // start from a defaulted-on list and have to deselect what they don't
  // want. Returning from review.tsx still re-hydrates the user's prior
  // selection.
  const initialIds = useMemo(() => {
    if (existingChores.length === 0) return [];
    return ALL_CHORE_SUGGESTIONS.filter(s =>
      existingChores.some(c => c.name === s.template.name)
    ).map(s => s.id);
  }, [existingChores]);

  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);

  const handleContinue = useCallback(() => {
    const next: SetupChore[] = ALL_CHORE_SUGGESTIONS.filter(s => selectedIds.includes(s.id)).map(
      item => {
        // Phase 3 hotfix 6 (Item 9): on-request presets seed with
        // schedule_type='on_request' and no recurrence pattern. Recurring
        // presets keep the previous "every day weekly" default so they're
        // usable immediately from setup — the per-chore recurrence picker
        // (with custom-empty validation, Items 2+3) is admin-only and
        // doesn't run during setup.
        const isOnRequest = item.template.defaultScheduleType === 'on_request';
        return {
          name: item.template.name,
          icon: item.template.icon,
          effort_level: item.template.suggestedEffort,
          reward_points: DEFAULT_REWARD_POINTS,
          requires_photo: false,
          requires_approval: true,
          schedule_type: isOnRequest ? 'on_request' : 'recurring',
          recurrence_pattern: isOnRequest ? '' : 'weekly',
          recurrence_days: isOnRequest ? [] : [0, 1, 2, 3, 4, 5, 6],
          room: item.template.room,
          category: item.template.category,
        };
      }
    );
    patch({ chores: next });
    router.push('/(setup)/rewards' as Href);
  }, [selectedIds, patch, router]);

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
        <Text variant="h2">Pick chores to start with</Text>
        <Text variant="body" color={Colors.textSecondary}>
          Tap to toggle. You can add custom ones and tune points anytime after signup.
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.gridArea} showsVerticalScrollIndicator={false}>
        <SuggestionGrid
          items={ALL_CHORE_SUGGESTIONS}
          preselectedIds={initialIds}
          onSelectionChange={setSelectedIds}
        />
      </ScrollView>

      <View style={styles.cta}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.summary}>
          {selectedIds.length} chore{selectedIds.length === 1 ? '' : 's'} selected
        </Text>
        <Button title="Continue" fullWidth onPress={handleContinue} />
      </View>
    </SafeAreaView>
  );
}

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
  gridArea: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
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
