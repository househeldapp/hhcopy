import { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable } from 'react-native';
import { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useProfileStore, useGamificationStore, useChoreStore } from '../../../src/stores';
import { Chip, EmojiIcon, EmptyState, ScreenHero, Text } from '../../../src/components/ui';

export default function StreakTracking() {
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { getStreaksForProfile, loadProfile } = useGamificationStore();
  const chores = useChoreStore(s => s.chores);

  // Perf #5: the entry-point load only covers the profile that was active at
  // the time. Lazily backfill this screen's profile if it isn't loaded yet
  // (e.g. opened right after a profile switch); no-op when already covered.
  useEffect(() => {
    if (activeProfile?.id) {
      void loadProfile(activeProfile.id);
    }
  }, [activeProfile?.id, loadProfile]);

  const choreIconFor = (choreId: string, fallback: string): string => {
    const chore = chores.find(c => c.id === choreId);
    return chore?.icon ?? fallback;
  };
  const [showRules, setShowRules] = useState(false);

  const streaks = getStreaksForProfile(activeProfile?.id ?? '');
  const activeStreaks = streaks
    .filter(s => s.currentStreak > 0)
    .sort((a, b) => b.currentStreak - a.currentStreak);
  const inactiveStreaks = streaks.filter(s => s.currentStreak === 0);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScreenHero
        title="Streaks"
        subtitle={activeProfile ? `${activeProfile.name}'s chore streaks` : undefined}
        backFallback={'/(app)/profile' as Href}
      />

      {streaks.length === 0 ? (
        <EmptyState
          icon="flame-outline"
          title="No streaks yet"
          message="Complete chores to start building streaks!"
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {activeStreaks.length > 0 && (
            <View style={styles.section}>
              <Text variant="h4" style={styles.sectionTitle}>
                Active Streaks
              </Text>
              <View style={styles.list}>
                {activeStreaks.map(s => (
                  <View key={s.choreId} style={styles.row}>
                    <EmojiIcon
                      emoji={choreIconFor(s.choreId, '🔥')}
                      size="sm"
                      containerBg={Colors.streakChipBg}
                      containerRadius="md"
                    />
                    <View style={styles.info}>
                      <Text variant="body" weight="semiBold" numberOfLines={1}>
                        {s.choreName}
                      </Text>
                      <Text variant="bodySmall" color={Colors.textSecondary}>
                        Longest: {s.longestStreak} day{s.longestStreak === 1 ? '' : 's'}
                      </Text>
                    </View>
                    <Chip variant="warning" size="sm" label={`${s.currentStreak} 🔥`} />
                  </View>
                ))}
              </View>
            </View>
          )}

          {inactiveStreaks.length > 0 && (
            <View style={styles.section}>
              <Text variant="h4" style={styles.sectionTitle}>
                No Active Streak
              </Text>
              <View style={styles.list}>
                {inactiveStreaks.map(s => (
                  <View key={s.choreId} style={[styles.row, styles.rowInactive]}>
                    <EmojiIcon
                      emoji={choreIconFor(s.choreId, '🕓')}
                      size="sm"
                      containerBg={Colors.surfaceSecondary}
                      containerRadius="md"
                    />
                    <View style={styles.info}>
                      <Text variant="body" weight="semiBold" numberOfLines={1}>
                        {s.choreName}
                      </Text>
                      <Text variant="bodySmall" color={Colors.textTertiary}>
                        Complete this chore to start a streak
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          )}

          <Pressable
            style={styles.rulesToggle}
            onPress={() => setShowRules(!showRules)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showRules }}
          >
            <Ionicons
              name={showRules ? 'chevron-up' : 'chevron-down'}
              size={20}
              color={Colors.textSecondary}
            />
            <Text variant="body" color={Colors.textSecondary}>
              How streaks work
            </Text>
          </Pressable>

          {showRules && (
            <View style={styles.rulesBox}>
              <Text variant="bodySmall" color={Colors.textSecondary}>
                Complete your assigned chore on time = +1 day
              </Text>
              <Text variant="bodySmall" color={Colors.textSecondary}>
                Miss a chore or get rejected = streak resets to 0
              </Text>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  section: {
    gap: Spacing.xs,
  },
  sectionTitle: {
    // spacing handled by parent gap
  },
  list: {
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    ...Shadows.sm,
  },
  rowInactive: {
    opacity: 0.7,
  },
  info: {
    flex: 1,
    minWidth: 0,
  },
  rulesToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.sm,
    minHeight: 44,
  },
  rulesBox: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    gap: 4,
  },
});
