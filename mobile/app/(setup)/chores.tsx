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

const PRESELECTED_NAMES = [
  { category: 'Bedroom', name: 'Make Bed' },
  { category: 'Bathroom', name: 'Brush Teeth' },
  { category: 'Kitchen', name: 'Take Out Trash' },
  { category: 'Bedroom', name: 'Tidy Up Toys' },
  { category: 'Kitchen', name: 'Wash Dishes' },
];

const PRESELECTED_IDS = PRESELECTED_NAMES.map(({ category, name }) => presetId(category, name));

const DEFAULT_REWARD_POINTS = 5;

export default function SetupChores() {
  const router = useRouter();
  const existingChores = useSetupStore(s => s.chores);
  const patch = useSetupStore(s => s.patch);

  // If the user is returning from review.tsx, hydrate the selection
  // from the persisted state so they don't see "nothing checked".
  const initialIds = useMemo(() => {
    if (existingChores.length === 0) return PRESELECTED_IDS;
    return ALL_CHORE_SUGGESTIONS.filter(s =>
      existingChores.some(c => c.name === s.template.name)
    ).map(s => s.id);
  }, [existingChores]);

  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);

  const handleContinue = useCallback(() => {
    const next: SetupChore[] = ALL_CHORE_SUGGESTIONS.filter(s => selectedIds.includes(s.id)).map(
      item => ({
        name: item.template.name,
        icon: item.template.icon,
        effort_level: item.template.suggestedEffort,
        reward_points: DEFAULT_REWARD_POINTS,
        requires_photo: false,
        requires_approval: true,
        schedule_type: 'recurring',
        recurrence_pattern: 'weekly',
        recurrence_days: [0, 1, 2, 3, 4, 5, 6],
        room: item.template.room,
        category: item.template.category,
      })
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
