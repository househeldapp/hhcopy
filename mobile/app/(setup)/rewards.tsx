/**
 * /(setup)/rewards — preset-driven reward picker.
 *
 * Same shape as /(setup)/chores: SuggestionGrid over the preset templates,
 * default selections, selected items serialised to SetupReward[] and
 * pushed through setupStore.patch().
 *
 * Rewards inherit the template's suggestedPoints as the price. Parents
 * can adjust individual prices from /(admin)/rewards after signup.
 */

import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { Colors, Spacing } from '../../src/constants';
import { rewardTemplates, type RewardTemplate } from '../../src/constants/rewardTemplates';
import { Button, Text } from '../../src/components/ui';
import {
  SuggestionGrid,
  type SuggestionItem,
} from '../../src/components/onboarding/SuggestionGrid';
import type { SetupReward } from '../../src/services/setup';
import { useSetupStore } from '../../src/stores';

interface RewardSuggestionItem extends SuggestionItem {
  category: string;
  template: RewardTemplate;
}

function presetId(category: string, name: string): string {
  return `${category}::${name}`;
}

const ALL_REWARD_SUGGESTIONS: RewardSuggestionItem[] = Object.entries(rewardTemplates).flatMap(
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
  { category: 'Entertainment', name: 'Movie Night' },
  { category: 'Treats & Food', name: 'Ice Cream Trip' },
  { category: 'Privileges', name: 'Stay Up Late (30m)' },
  { category: 'Money', name: '$5 Cash' },
];

const PRESELECTED_IDS = PRESELECTED_NAMES.map(({ category, name }) => presetId(category, name));

export default function SetupRewards() {
  const router = useRouter();
  const existingRewards = useSetupStore(s => s.rewards);
  const patch = useSetupStore(s => s.patch);

  const initialIds = useMemo(() => {
    if (existingRewards.length === 0) return PRESELECTED_IDS;
    return ALL_REWARD_SUGGESTIONS.filter(s =>
      existingRewards.some(r => r.name === s.template.name)
    ).map(s => s.id);
  }, [existingRewards]);

  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);

  const handleContinue = useCallback(() => {
    const next: SetupReward[] = ALL_REWARD_SUGGESTIONS.filter(s => selectedIds.includes(s.id)).map(
      item => ({
        name: item.template.name,
        icon: item.template.icon,
        price: item.template.suggestedPoints,
        requires_approval: true,
        requires_scheduling: false,
        limit_period: item.template.maxRedemptionsPerMonth == null ? 'unlimited' : 'monthly',
        limit_count: item.template.maxRedemptionsPerMonth ?? 0,
      })
    );
    patch({ rewards: next });
    router.push('/(setup)/allowance' as Href);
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
          Step 3 of 5
        </Text>
      </View>

      <View style={styles.titleArea}>
        <Text variant="h2">Pick a few rewards</Text>
        <Text variant="body" color={Colors.textSecondary}>
          What can kids redeem with the points they earn? You can tune prices and add more later.
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.gridArea} showsVerticalScrollIndicator={false}>
        <SuggestionGrid
          items={ALL_REWARD_SUGGESTIONS}
          preselectedIds={initialIds}
          onSelectionChange={setSelectedIds}
        />
      </ScrollView>

      <View style={styles.cta}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.summary}>
          {selectedIds.length} reward{selectedIds.length === 1 ? '' : 's'} selected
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
