import React, { useCallback, useMemo, useState } from 'react';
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
import { useChoreStore, useProfileStore } from '../../src/stores';
import { choreTemplates, type ChoreTemplate } from '../../src/mocks/choreTemplates';
import { ageFrom } from '../../src/utils/age';
import type { Chore, ChoreAssignment } from '../../src/types';

// Each chore preset card carries its category alongside the SuggestionItem
// fields so we can pre-populate room/category on bulk-create without
// re-deriving from name.
interface ChoreSuggestionItem extends SuggestionItem {
  category: string;
  template: ChoreTemplate;
}

// Derive a stable id from category + name so preselected ids stay
// deterministic across reloads. The presets don't ship with ids of their own.
function presetId(category: string, name: string): string {
  return `${category}::${name}`;
}

// Flatten the categorized presets into a single list the grid can render.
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

// Locked-in pre-selection from the scope review: 5 universal chores spread
// across categories. Tidy Up Toys covers the Tidy Room intent (closest
// equivalent in the actual preset list).
const PRESELECTED_CHORE_NAMES: { category: string; name: string }[] = [
  { category: 'Bedroom', name: 'Make Bed' },
  { category: 'Bathroom', name: 'Brush Teeth' },
  { category: 'Kitchen', name: 'Take Out Trash' },
  { category: 'Bedroom', name: 'Tidy Up Toys' },
  { category: 'Kitchen', name: 'Wash Dishes' },
];

const PRESELECTED_IDS = PRESELECTED_CHORE_NAMES.map(({ category, name }) =>
  presetId(category, name)
);

// Chore presets ship with suggestedPoints: 0 — that's correct for the create-
// form's suggestion picker where the parent sets points before saving. For
// onboarding bulk-create we override to a sensible default so the new
// household has a working points/rewards/allowance economy from day one
// without a follow-up edit step. 5 maps to the "Easy" effort tier by the
// existing chore-create convention.
const ONBOARDING_CHORE_DEFAULT_POINTS = 5;

export default function OnboardingChoresScreen() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const createChore = useChoreStore(s => s.createChore);

  const [selectedIds, setSelectedIds] = useState<string[]>(PRESELECTED_IDS);
  const [submitting, setSubmitting] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'error'>('success');

  // Child profile IDs in this household — chores get auto-assigned to all of
  // them on bulk-create per the locked Q1 decision.
  const childProfileIds = useMemo(
    () =>
      profiles
        .filter(p => p.role === 'member' && p.dateOfBirth && ageFrom(p.dateOfBirth) < 18)
        .map(p => p.id),
    [profiles]
  );

  const handleContinue = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const itemsToCreate = ALL_CHORE_SUGGESTIONS.filter(s => selectedIds.includes(s.id));
      if (itemsToCreate.length === 0) {
        router.replace('/(onboarding)/rewards' as Href);
        return;
      }
      const results = await Promise.allSettled(
        itemsToCreate.map(item => {
          const assignments: ChoreAssignment[] = childProfileIds.map((profileId, index) => ({
            profileId,
            rotationOrder: index,
            timesAssigned: 0,
            lastAssigned: null,
          }));
          const chore: Chore = {
            id: `c-${Date.now()}-${item.id}`,
            name: item.template.name,
            icon: item.template.icon,
            description: '',
            effortLevel: item.template.suggestedEffort,
            rewardPoints: ONBOARDING_CHORE_DEFAULT_POINTS,
            defaultRequestPoints: 0,
            requiresPhoto: false,
            requiresApproval: ONBOARDING_CHORE_DEFAULT_POINTS > 0,
            scheduleType: 'recurring',
            recurrencePattern: 'weekly',
            recurrenceDays: [0, 1, 2, 3, 4, 5, 6],
            monthlyDays: [1],
            monthlyRules: [],
            recurrenceInterval: 1,
            completeByTime: '23:59',
            oneTimeDate: null,
            reminderInterval: 'weekly',
            room: item.template.room,
            category: item.template.category,
            isActive: true,
            checklist: [],
            assignments,
            createdAt: new Date().toISOString(),
          };
          return createChore(chore);
        })
      );
      const failedNames: string[] = [];
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        // createChore catches its own errors and returns null on failure, so
        // the promise will fulfill with null rather than reject.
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
      router.replace('/(onboarding)/rewards' as Href);
    } finally {
      setSubmitting(false);
    }
  }, [submitting, selectedIds, childProfileIds, createChore, router]);

  const handleSkip = useCallback(() => {
    router.replace('/(onboarding)/rewards' as Href);
  }, [router]);

  const handleCustom = useCallback(() => {
    router.push('/(admin)/chores/create?fromOnboarding=true' as Href);
  }, [router]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />

      <View style={styles.heroSection}>
        <View style={styles.stepDots}>
          <View style={[styles.dot, styles.dotActive]} />
          <View style={styles.dot} />
          <View style={styles.dot} />
        </View>
        <View style={styles.emojiCircle}>
          <Text style={styles.emojiText}>🧹</Text>
        </View>
        <Text variant="h2" style={styles.heroTitle}>
          Set up some chores
        </Text>
        <Text variant="body" style={styles.heroSubtitle}>
          Tap to add common ones, or create your own. You can edit anything later.
        </Text>
      </View>

      <View style={styles.content}>
        <View style={styles.gridArea}>
          <SuggestionGrid
            items={ALL_CHORE_SUGGESTIONS}
            preselectedIds={PRESELECTED_IDS}
            onSelectionChange={setSelectedIds}
          />
        </View>

        <View style={styles.footer}>
          <View style={styles.summary}>
            <Text variant="caption" color={Colors.textSecondary}>
              {selectedIds.length} chore{selectedIds.length === 1 ? '' : 's'} will be added
            </Text>
            <Text
              variant="caption"
              color={Colors.primary}
              style={styles.customLink}
              onPress={handleCustom}
            >
              + Custom chore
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
  emojiText: { fontSize: 40 },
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
