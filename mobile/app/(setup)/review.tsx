/**
 * /(setup)/review — read-only summary of everything set up so far.
 *
 * Last screen before /(setup)/account collects email + password +
 * dual COPPA consent. Each section has an Edit link that jumps back
 * to the originating setup screen so the visitor can fix typos
 * without losing the rest of their progress.
 */

import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Href, useRouter } from 'expo-router';

import { BorderRadius, Colors, Spacing } from '../../src/constants';
import { Avatar, Button, ScreenFooter, Text } from '../../src/components/ui';
import { useSetupStore } from '../../src/stores';
import { goBackOrReplace } from '../../src/utils/backNav';
import { SetupStepHeader } from '../../src/components/setup/SetupStepHeader';

export default function SetupReview() {
  const router = useRouter();
  const householdName = useSetupStore(s => s.householdName);
  const members = useSetupStore(s => s.members);
  const chores = useSetupStore(s => s.chores);
  const rewards = useSetupStore(s => s.rewards);
  const allowance = useSetupStore(s => s.allowance);

  const allowanceEnabled = (allowance.period ?? 'disabled') !== 'disabled';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Step-chain back (FINAL_POLISH §3): real history pops (fresh flow /
          Edit-from-review); the resume path has none, so fall back by
          REPLACING with the predecessor step — see goBackOrReplace. */}
      <SetupStepHeader
        step={5}
        onBack={() => goBackOrReplace(router, '/(setup)/allowance' as Href)}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="h2">Review your setup</Text>
        <Text variant="body" color={Colors.textSecondary}>
          Everything below saves on signup. You can change any of it later from the admin tab.
        </Text>

        {/* Household */}
        <Section
          title="Household"
          onEdit={() => router.push('/(setup)/members?from=review' as Href)}
          body={
            <Text variant="body" weight="semiBold">
              {householdName || '— not set —'}
            </Text>
          }
        />

        {/* Members */}
        <Section
          title={`Family (${members.length})`}
          onEdit={() => router.push('/(setup)/members?from=review' as Href)}
          body={
            members.length === 0 ? (
              <Text variant="caption" color={Colors.textTertiary}>
                No members yet.
              </Text>
            ) : (
              <View style={styles.memberList}>
                {members.map((m, i) => (
                  <View key={`${m.name}-${i}`} style={styles.memberRow}>
                    <Avatar name={m.name} size="sm" backgroundColor={m.avatar_color ?? undefined} />
                    <Text variant="body">{m.name}</Text>
                    <Text variant="caption" color={Colors.textSecondary} style={styles.memberRole}>
                      {m.role === 'admin' ? 'Parent' : 'Kid'}
                    </Text>
                  </View>
                ))}
              </View>
            )
          }
        />

        {/* Chores */}
        <Section
          title={`Chores (${chores.length})`}
          onEdit={() => router.push('/(setup)/chores?from=review' as Href)}
          body={
            chores.length === 0 ? (
              <Text variant="caption" color={Colors.textTertiary}>
                No chores selected — you can add them later.
              </Text>
            ) : (
              <Text variant="body">{chores.map(c => c.name).join(', ')}</Text>
            )
          }
        />

        {/* Rewards */}
        <Section
          title={`Rewards (${rewards.length})`}
          onEdit={() => router.push('/(setup)/rewards?from=review' as Href)}
          body={
            rewards.length === 0 ? (
              <Text variant="caption" color={Colors.textTertiary}>
                No rewards selected — you can add them later.
              </Text>
            ) : (
              <Text variant="body">{rewards.map(r => r.name).join(', ')}</Text>
            )
          }
        />

        {/* Allowance */}
        <Section
          title="Allowance"
          onEdit={() => router.push('/(setup)/allowance?from=review' as Href)}
          body={
            !allowanceEnabled ? (
              <Text variant="caption" color={Colors.textTertiary}>
                Disabled — you can turn this on later.
              </Text>
            ) : (
              <Text variant="body">
                {allowance.period} · {Object.keys(allowance.per_user_amounts ?? {}).length} kid
                {Object.keys(allowance.per_user_amounts ?? {}).length === 1 ? '' : 's'}
              </Text>
            )
          }
        />
      </ScrollView>

      <ScreenFooter style={styles.cta}>
        <Button
          title="Continue to signup"
          fullWidth
          onPress={() => router.push('/(setup)/account' as Href)}
        />
      </ScreenFooter>
    </SafeAreaView>
  );
}

interface SectionProps {
  title: string;
  body: React.ReactNode;
  onEdit: () => void;
}

function Section({ title, body, onEdit }: SectionProps) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text variant="caption" color={Colors.textSecondary} style={styles.sectionTitle}>
          {title}
        </Text>
        <Pressable onPress={onEdit} hitSlop={8} accessibilityRole="button">
          <Text variant="caption" color={Colors.primary}>
            Edit
          </Text>
        </Pressable>
      </View>
      <View style={styles.sectionBody}>{body}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  section: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sectionBody: {
    gap: Spacing.xs,
  },
  memberList: {
    gap: Spacing.xs,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  memberRole: {
    marginLeft: 'auto',
  },
  cta: {
    paddingHorizontal: Spacing.md,
    // paddingBottom owned by ScreenFooter (keyboard-aware inset)
  },
});
