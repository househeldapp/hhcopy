/**
 * /(setup)/intro — preview of what setup involves before the visitor
 * commits to walking through each screen.
 *
 * Lazily mints the anonymous session on Continue: this is the first
 * screen that writes anything, so it owns the "create a session now"
 * call. Subsequent screens just patch() into the existing UUID.
 *
 * Back button returns to /(setup)/welcome — the visitor can change
 * their mind without leaving setup orphaned.
 */

import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { Button, Text } from '../../src/components/ui';
import { useSetupStore } from '../../src/stores';

interface IntroStep {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
}

const STEPS: IntroStep[] = [
  {
    icon: 'people-outline',
    title: 'Family members',
    body: 'Add a profile for each parent and kid. You can change them later.',
  },
  {
    icon: 'checkmark-done-outline',
    title: 'Chores',
    body: 'Start from suggestions or build your own — set the points for each.',
  },
  {
    icon: 'gift-outline',
    title: 'Rewards',
    body: 'Pick the prizes kids can redeem with the points they earn.',
  },
  {
    icon: 'cash-outline',
    title: 'Allowance',
    body: 'Optional. Set a weekly amount per kid if you want automatic payouts.',
  },
  {
    icon: 'card-outline',
    title: 'Start your trial',
    body: '$1 today for the first week, then $7.99/month. Cancel anytime.',
  },
];

export default function SetupIntro() {
  const router = useRouter();
  const ensureSession = useSetupStore(s => s.ensureSession);
  const loading = useSetupStore(s => s.loading);

  const handleContinue = async () => {
    try {
      await ensureSession();
      router.push('/(setup)/members' as Href);
    } catch {
      // ensureSession sets state.error on failure; show inline below if needed.
      // Soft no-op here — user can retry. Error UI is in the store state.
    }
  };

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
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text variant="h2" style={styles.headline}>
          Here&apos;s what setup looks like
        </Text>
        <Text variant="body" color={Colors.textSecondary} style={styles.subhead}>
          Five quick steps. We save your progress as you go — close the app any time and resume
          right where you left off.
        </Text>

        <View style={styles.steps}>
          {STEPS.map((step, idx) => (
            <View key={step.title} style={styles.stepRow}>
              <View style={styles.stepIconWrap}>
                <Ionicons name={step.icon} size={24} color={Colors.primary} />
              </View>
              <View style={styles.stepBody}>
                <Text variant="body" weight="semiBold">
                  {idx + 1}. {step.title}
                </Text>
                <Text variant="bodySmall" color={Colors.textSecondary}>
                  {step.body}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={styles.cta}>
        <Button
          title={loading ? 'Starting…' : 'Continue'}
          fullWidth
          disabled={loading}
          onPress={handleContinue}
        />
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
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  headline: {
    marginTop: Spacing.sm,
  },
  subhead: {
    marginBottom: Spacing.sm,
  },
  steps: {
    gap: Spacing.smPlus,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    padding: Spacing.smPlus,
    borderRadius: BorderRadius.lg,
  },
  stepIconWrap: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.navBarActiveBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBody: {
    flex: 1,
    gap: Spacing.xxs,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
});
