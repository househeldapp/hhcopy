import { useEffect } from 'react';
import { StyleSheet, ScrollView, View, ActivityIndicator } from 'react-native';
import { Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Spacing } from '../../../src/constants';
import { useProfileStore, useGamificationStore } from '../../../src/stores';
import { LeaderboardPodium } from '../../../src/components/gamification/LeaderboardPodium';
import { LeaderboardRow } from '../../../src/components/gamification/LeaderboardRow';
import { EmptyState, ScreenHero, SegmentedToggle, Text } from '../../../src/components/ui';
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

export default function Leaderboard() {
  const activeProfile = useProfileStore(s => s.activeProfile);
  const leaderboardSort = useGamificationStore(s => s.leaderboardSort);
  const setLeaderboardSort = useGamificationStore(s => s.setLeaderboardSort);
  const leaderboardPeriod = useGamificationStore(s => s.leaderboardPeriod);
  const setLeaderboardPeriod = useGamificationStore(s => s.setLeaderboardPeriod);
  const getSortedLeaderboard = useGamificationStore(s => s.getSortedLeaderboard);
  const load = useGamificationStore(s => s.load);
  const loading = useGamificationStore(s => s.loading);
  const loaded = useGamificationStore(s => s.loaded);
  const leaderboardLoading = useGamificationStore(s => s.leaderboardLoading);
  const loadError = useGamificationStore(s => s.error);

  // Gamification data was only fetched at app entry — navigating here before
  // that completed showed "No rankings" against a never-fetched store (D3,
  // recon Class 4). Kick off a load if none has completed.
  useEffect(() => {
    if (!loaded && !loading) {
      load();
    }
  }, [loaded, loading, load]);

  const sorted = getSortedLeaderboard();
  const metric = METRIC_MAP[leaderboardSort];

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScreenHero
        title="Leaderboard"
        subtitle="Family rankings"
        backFallback={'/(app)/profile' as Href}
      />

      {/* Sort toggle */}
      <View style={styles.toggleRow}>
        <SegmentedToggle
          options={SORT_OPTIONS}
          value={leaderboardSort}
          onChange={setLeaderboardSort}
          size="sm"
        />
      </View>

      {/* Period toggle */}
      <View style={styles.toggleRow}>
        <SegmentedToggle
          options={PERIOD_OPTIONS}
          value={leaderboardPeriod}
          onChange={setLeaderboardPeriod}
          size="sm"
        />
      </View>

      {/* The MyChores gate (D3): error → retry, in-flight first load →
          spinner, definitive empty text only when loaded-and-empty. */}
      {loadError && sorted.length === 0 ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Something went wrong"
          message={loadError}
          actionLabel="Try Again"
          onAction={load}
        />
      ) : /* A period switch refetches from the server, so show the spinner
             rather than leaving the previous period's XP on screen where it
             would read as the newly-selected period's. */
      (loading || leaderboardLoading || !loaded) && sorted.length === 0 ? (
        <View style={styles.loadingPlaceholder}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : sorted.length === 0 ? (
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
  loadingPlaceholder: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  toggleRow: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xs,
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
