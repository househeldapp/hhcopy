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
 *
 * QA-3 Item 4: a text-only "Start over" button appears here for
 * returning visitors who already have an in-progress session (uuid set
 * from setupStore.hydrate on /welcome → /intro). A new visitor's uuid
 * is still null until they tap Continue, so the button stays hidden for
 * them. Confirm → setupStore.discard() wipes the backend session +
 * secure-store UUID + in-memory state, then routes back to /welcome.
 */

import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { Button, ConfirmDialog, Text } from '../../src/components/ui';
import { useSetupStore } from '../../src/stores';
import { goBackOrReplace } from '../../src/utils/backNav';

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
    body: 'A non-refundable $1 today confirms parental consent, not a subscription payment. Your 7-day trial costs nothing more, then $7.99/month.',
  },
];

export default function SetupIntro() {
  const router = useRouter();
  const loading = useSetupStore(s => s.loading);
  // R2: setup state is buffered locally (no server session). "Start over" shows
  // only when a local draft exists — a fresh visitor has an empty store.
  const hasDraft = useSetupStore(s => s.householdName.trim().length > 0 || s.members.length > 0);
  const discard = useSetupStore(s => s.discard);
  const [confirmVisible, setConfirmVisible] = useState(false);

  const handleContinue = () => {
    // R2: no server session to mint — setup is buffered locally as the user goes.
    router.push('/(setup)/members' as Href);
  };

  const handleStartOver = async () => {
    setConfirmVisible(false);
    await discard();
    // Local draft + state are wiped; bounce to the top of the flow. replace()
    // (not push) so Back can't return to this now-empty intro.
    router.replace('/(setup)/welcome' as Href);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => goBackOrReplace(router, '/(setup)/welcome' as Href)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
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
                <Text variant="bodySmall" color={Colors.textSecondary} style={styles.stepBodyText}>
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
        {hasDraft ? (
          <Button
            title="Start over"
            variant="ghost"
            fullWidth
            disabled={loading}
            onPress={() => setConfirmVisible(true)}
          />
        ) : null}
      </View>

      <ConfirmDialog
        visible={confirmVisible}
        title="Start over?"
        message="This will delete all your saved progress and start fresh. Continue?"
        confirmLabel="Start over"
        cancelLabel="Keep my progress"
        destructive
        onConfirm={handleStartOver}
        onCancel={() => setConfirmVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  // Bound the scroll area between the header and the fixed CTA. Without
  // flex:1 the ScrollView sizes to its content, so on shorter devices (or
  // larger text settings) the last items — allowance + trial — overflow
  // off-screen and become unreachable rather than scrollable. (Bryson QA2
  // C1 #1: "allowance item truncated" — it was clipped, not ellipsized.)
  scroll: { flex: 1 },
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
    flexShrink: 1,
    gap: Spacing.xxs,
  },
  // Bryson UR #10: the allowance step's description clipped at "if you" on
  // device instead of wrapping — pin the text to the column width so it
  // always wraps to multiple lines.
  stepBodyText: {
    width: '100%',
    flexShrink: 1,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
});
