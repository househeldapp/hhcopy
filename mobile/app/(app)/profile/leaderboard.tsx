import { StyleSheet, ScrollView } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { format, startOfWeek, endOfWeek } from 'date-fns';

import { Colors, Spacing } from '../../../src/constants';
import { useProfileStore, useGamificationStore } from '../../../src/stores';
import { LeaderboardPodium } from '../../../src/components/gamification/LeaderboardPodium';
import { LeaderboardRow } from '../../../src/components/gamification/LeaderboardRow';
import { Chip, ScreenHero, Text } from '../../../src/components/ui';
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
  const leaderboardSort = useGamificationStore(s => s.leaderboardSort);
  const setLeaderboardSort = useGamificationStore(s => s.setLeaderboardSort);
  const leaderboardPeriod = useGamificationStore(s => s.leaderboardPeriod);
  const setLeaderboardPeriod = useGamificationStore(s => s.setLeaderboardPeriod);
  const getSortedLeaderboard = useGamificationStore(s => s.getSortedLeaderboard);

  const sorted = getSortedLeaderboard();
  const metric = METRIC_MAP[leaderboardSort];
  const periodDateLabel = getPeriodDateLabel(leaderboardPeriod);

  const goBack = () => router.navigate('/(app)/profile' as Href);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScreenHero title="Leaderboard" subtitle="Family rankings" onBack={goBack} />

      {/* Sort chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        {SORT_OPTIONS.map(opt => (
          <Chip
            key={opt.value}
            label={opt.label}
            size="sm"
            variant={leaderboardSort === opt.value ? 'primary' : 'subtle'}
            onPress={() => setLeaderboardSort(opt.value)}
          />
        ))}
      </ScrollView>

      {/* Period chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        {PERIOD_OPTIONS.map(opt => (
          <Chip
            key={opt.value}
            label={opt.label}
            size="sm"
            variant={leaderboardPeriod === opt.value ? 'primary' : 'subtle'}
            onPress={() => setLeaderboardPeriod(opt.value)}
          />
        ))}
      </ScrollView>

      <Text variant="bodySmall" color={Colors.textSecondary} style={styles.periodLabel}>
        {periodDateLabel}
      </Text>

      {sorted.length === 0 ? (
        <Text variant="body" color={Colors.textTertiary} style={styles.emptyText}>
          No rankings for this period yet.
        </Text>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <LeaderboardPodium
            entries={sorted.slice(0, 3)}
            metricKey={metric.key}
            metricLabel={metric.label}
          />

          <Text variant="h4" style={styles.rankingsTitle}>
            Full Rankings
          </Text>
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
      )}
      <TutorialPopup tutorialId="leaderboard" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  chipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xs,
  },
  periodLabel: {
    textAlign: 'center',
    paddingBottom: Spacing.sm,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.sm,
  },
  rankingsTitle: {
    // no extra margin; scrollContent gap handles spacing
  },
  emptyText: {
    textAlign: 'center',
    paddingTop: Spacing.lg,
    paddingHorizontal: Spacing.md,
  },
});
