import React, { useCallback, useState } from 'react';
import { View, StyleSheet, StatusBar, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import { Colors, Spacing, BorderRadius } from '../../src/constants';
import { Button, Text, Toast } from '../../src/components/ui';
import { CheckmarkAnimation } from '../../src/components/subscription/CheckmarkAnimation';
import {
  SuggestionGrid,
  type SuggestionItem,
} from '../../src/components/onboarding/SuggestionGrid';
import { useRewardStore, useProfileStore } from '../../src/stores';
import { rewardTemplates, type RewardTemplate } from '../../src/constants/rewardTemplates';
import { ageFrom } from '../../src/utils/age';
import type { Reward } from '../../src/services/rewards';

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

// Locked-in pre-selection: 3 universals across categories. Phase A confirmed
// these names exist in the preset list verbatim.
const PRESELECTED_REWARD_NAMES: { category: string; name: string }[] = [
  { category: 'Entertainment', name: 'Extra Screen Time (30m)' },
  { category: 'Privileges', name: 'Stay Up Late (30m)' },
  { category: 'Treats & Food', name: 'Pick Dinner' },
];

const PRESELECTED_IDS = PRESELECTED_REWARD_NAMES.map(({ category, name }) =>
  presetId(category, name)
);

export default function OnboardingRewardsScreen() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const createReward = useRewardStore(s => s.createReward);

  const [selectedIds, setSelectedIds] = useState<string[]>(PRESELECTED_IDS);
  const [submitting, setSubmitting] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'error'>('success');

  // Rewards are assignable to specific child profiles. For onboarding-bulk-
  // create we assign to all child profiles by default; parent edits later
  // from admin if a specific reward shouldn't apply to a specific kid.
  const childProfileIds = profiles
    .filter(p => p.role === 'member' && p.dateOfBirth && ageFrom(p.dateOfBirth) < 18)
    .map(p => p.id);

  const handleContinue = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const itemsToCreate = ALL_REWARD_SUGGESTIONS.filter(s => selectedIds.includes(s.id));
      if (itemsToCreate.length === 0) {
        router.replace('/(onboarding)/allowance' as Href);
        return;
      }
      const results = await Promise.allSettled(
        itemsToCreate.map(item => {
          const reward: Omit<Reward, 'id' | 'createdAt'> = {
            name: item.template.name,
            icon: item.template.icon,
            description: '',
            assignedUsers: childProfileIds,
            userPricing: Object.fromEntries(
              childProfileIds.map(id => [id, item.template.suggestedPoints])
            ),
            imageUrl: null,
            limitType: 'per_user',
            limitPeriod: item.template.maxRedemptionsPerMonth === null ? 'unlimited' : 'monthly',
            limitCount: item.template.maxRedemptionsPerMonth ?? 0,
            requiresScheduling: false,
            requiresApproval: false,
            isActive: true,
          };
          return createReward(reward);
        })
      );
      const failedNames: string[] = [];
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (r.status === 'rejected' || (r.status === 'fulfilled' && r.value === null)) {
          failedNames.push(itemsToCreate[i].template.name);
        }
      }
      if (failedNames.length > 0) {
        setToastType('error');
        setToastMessage(
          `Added ${itemsToCreate.length - failedNames.length}; failed: ${failedNames.join(', ')}. Add them later from admin.`
        );
        setToastVisible(true);
      }
      router.replace('/(onboarding)/allowance' as Href);
    } finally {
      setSubmitting(false);
    }
  }, [submitting, selectedIds, childProfileIds, createReward, router]);

  const handleSkip = useCallback(() => {
    router.replace('/(onboarding)/allowance' as Href);
  }, [router]);

  const handleCustom = useCallback(() => {
    router.push('/(admin)/rewards/create?fromOnboarding=true' as Href);
  }, [router]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />

      <View style={styles.heroSection}>
        <View style={styles.stepDots}>
          <View style={[styles.dot, styles.dotActive]} />
          <View style={[styles.dot, styles.dotActive]} />
          <View style={styles.dot} />
        </View>
        <View style={styles.emojiCircle}>
          <Text style={styles.emojiText}>⭐</Text>
        </View>
        <Text variant="h2" style={styles.heroTitle}>
          Add some rewards
        </Text>
        <Text variant="body" style={styles.heroSubtitle}>
          Things kids can earn with their points.
        </Text>
      </View>

      <View style={styles.content}>
        <View style={styles.gridArea}>
          <SuggestionGrid
            items={ALL_REWARD_SUGGESTIONS}
            preselectedIds={PRESELECTED_IDS}
            onSelectionChange={setSelectedIds}
            renderCardMeta={item => (
              <Text variant="caption" color={Colors.textTertiary}>
                {item.template.suggestedPoints} pts
              </Text>
            )}
          />
        </View>

        <View style={styles.footer}>
          <View style={styles.summary}>
            <Text variant="caption" color={Colors.textSecondary}>
              {selectedIds.length} reward{selectedIds.length === 1 ? '' : 's'} will be added
            </Text>
            <Text
              variant="caption"
              color={Colors.primary}
              style={styles.customLink}
              onPress={handleCustom}
            >
              + Custom reward
            </Text>
          </View>
          <Button
            title={submitting ? 'Adding…' : 'Continue'}
            onPress={() => {
              setShowCheck(true);
              setTimeout(() => handleContinue(), 600);
            }}
            variant="primary"
            disabled={submitting}
            fullWidth
          />
          <Text
            variant="bodySmall"
            color={Colors.textTertiary}
            style={styles.skipLink}
            onPress={handleSkip}
          >
            Skip for now
          </Text>
        </View>
      </View>

      {showCheck && (
        <View style={styles.checkOverlay} pointerEvents="none">
          <CheckmarkAnimation />
        </View>
      )}

      <Toast
        message={toastMessage}
        type={toastType}
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  heroSection: {
    backgroundColor: Colors.primaryLight + '22',
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xl,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    marginBottom: Spacing.md,
  } as ViewStyle,
  stepDots: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: Spacing.lg,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.border,
  },
  dotActive: {
    backgroundColor: Colors.primary,
    width: 24,
  },
  emojiCircle: {
    width: 80,
    height: 80,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  } as ViewStyle,
  emojiText: { fontSize: 40, lineHeight: 48 },
  heroTitle: {
    textAlign: 'center',
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  heroSubtitle: {
    textAlign: 'center',
    color: Colors.textSecondary,
    paddingHorizontal: Spacing.sm,
  },
  content: { flex: 1, paddingHorizontal: Spacing.md },
  gridArea: { flex: 1 },
  footer: {
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
    backgroundColor: Colors.background,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    gap: Spacing.sm,
  } as ViewStyle,
  summary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
  },
  customLink: { textDecorationLine: 'underline' },
  skipLink: { textAlign: 'center', textDecorationLine: 'underline', paddingVertical: Spacing.xs },
  checkOverlay: {
    position: 'absolute',
    bottom: 80,
    left: 0,
    right: 0,
    alignItems: 'center',
  } as ViewStyle,
});
