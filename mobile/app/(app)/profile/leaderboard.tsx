import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { format, startOfWeek, endOfWeek } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { useProfileStore, useGamificationStore } from '../../../src/stores';
import { LeaderboardPodium } from '../../../src/components/gamification/LeaderboardPodium';
import { LeaderboardRow } from '../../../src/components/gamification/LeaderboardRow';
import { TutorialPopup } from '../../../src/components/tutorial/TutorialPopup';

type PeriodOption = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'allTime';
const PERIOD_OPTIONS: { value: PeriodOption; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'allTime', label: 'All Time' },
];

type SortOption = 'xp' | 'level' | 'completions';

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: 'xp', label: 'By XP' },
  { value: 'level', label: 'By Level' },
  { value: 'completions', label: 'By Completions' },
];

const METRIC_MAP: Record<
  SortOption,
  { key: 'totalXp' | 'currentLevel' | 'totalCompletions'; label: string }
> = {
  xp: { key: 'totalXp', label: 'XP' },
  level: { key: 'currentLevel', label: 'Lvl' },
  completions: { key: 'totalCompletions', label: '' },
};

function getPeriodDateLabel(period: PeriodOption): string {
  const now = new Date();
  switch (period) {
    case 'daily':
      return 'Today';
    case 'weekly': {
      const start = startOfWeek(now, { weekStartsOn: 1 });
      const end = endOfWeek(now, { weekStartsOn: 1 });
      return `${format(start, 'MMM d')} - ${format(end, 'MMM d')}`;
    }
    case 'monthly':
      return format(now, 'MMMM yyyy');
    case 'yearly':
      return format(now, 'yyyy');
    case 'allTime':
      return 'All Time';
  }
}

export default function Leaderboard() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const {
    leaderboardSort,
    setLeaderboardSort,
    getSortedLeaderboard,
    leaderboardPeriod,
    setLeaderboardPeriod,
  } = useGamificationStore();

  const sorted = getSortedLeaderboard();
  const metric = METRIC_MAP[leaderboardSort];
  const periodDateLabel = getPeriodDateLabel(leaderboardPeriod);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable
          onPress={() => router.navigate('/(app)/profile' as Href)}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>🏆 Family Leaderboard</Text>
        <View style={{ width: 44 }} />
      </View>

      <View style={styles.sortRow}>
        {SORT_OPTIONS.map(opt => (
          <Pressable
            key={opt.value}
            style={[styles.sortPill, leaderboardSort === opt.value && styles.sortPillActive]}
            onPress={() => setLeaderboardSort(opt.value)}
          >
            <Text
              style={[
                styles.sortPillText,
                leaderboardSort === opt.value && styles.sortPillTextActive,
              ]}
            >
              {opt.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.periodRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.periodScrollContent}
        >
          {PERIOD_OPTIONS.map(opt => (
            <Pressable
              key={opt.value}
              style={[
                styles.periodPill,
                leaderboardPeriod === opt.value && styles.periodPillActive,
              ]}
              onPress={() => setLeaderboardPeriod(opt.value)}
            >
              <Text
                style={[
                  styles.periodPillText,
                  leaderboardPeriod === opt.value && styles.periodPillTextActive,
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      <Text style={styles.periodDateLabel}>{periodDateLabel}</Text>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <LeaderboardPodium
          entries={sorted.slice(0, 3)}
          metricKey={metric.key}
          metricLabel={metric.label}
        />

        <Text style={styles.rankingsTitle}>Full Rankings</Text>
        {sorted.map((entry, idx) => (
          <LeaderboardRow
            key={entry.profileId}
            entry={entry}
            rank={idx + 1}
            metricKey={metric.key}
            metricLabel={metric.label}
            isActive={entry.profileId === activeProfile?.id}
          />
        ))}
      </ScrollView>
      <TutorialPopup tutorialId="leaderboard" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  sortRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
  },
  sortPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: 44,
    justifyContent: 'center',
  },
  sortPillActive: {
    backgroundColor: Colors.primary,
  },
  sortPillText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  sortPillTextActive: {
    color: Colors.white,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  rankingsTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  periodRow: { paddingHorizontal: Spacing.md, marginBottom: Spacing.sm },
  periodScrollContent: { gap: 8 },
  periodPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: 44,
    justifyContent: 'center',
  },
  periodPillActive: { backgroundColor: Colors.primary },
  periodPillText: { ...Typography.bodySmall, color: Colors.textSecondary },
  periodPillTextActive: { color: Colors.white },
  periodDateLabel: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
});
