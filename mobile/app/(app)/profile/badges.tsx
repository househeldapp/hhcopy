import { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import {
  useProfileStore,
  useGamificationStore,
  useChoreStore,
  BADGE_TIERS,
} from '../../../src/stores';
import { BadgeIcon } from '../../../src/components/gamification/BadgeIcon';
import { BadgeDetailModal } from '../../../src/components/gamification/BadgeDetailModal';
import { EmojiIcon, EmptyState, ScreenHero, Text } from '../../../src/components/ui';
import { TutorialPopup } from '../../../src/components/tutorial/TutorialPopup';
import { BadgeAward, ChoreProgress } from '../../../src/mocks/gamification';

export default function BadgeCollection() {
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { getBadgesForProfile, getProgressForProfile, load, loadProfile, loading, loaded, error } =
    useGamificationStore();
  const chores = useChoreStore(s => s.chores);

  // Gamification data was only fetched at app entry — navigating here before
  // that completed showed "No badges yet" against a never-fetched store (D3,
  // recon Class 4). Kick off a load if none has completed.
  useEffect(() => {
    if (!loaded && !loading) {
      load();
    }
  }, [loaded, loading, load]);

  // Perf #5: the entry-point load only covers the profile that was active at
  // the time. Lazily backfill this screen's profile if it isn't loaded yet
  // (e.g. opened right after a profile switch); no-op when already covered.
  useEffect(() => {
    if (activeProfile?.id) {
      void loadProfile(activeProfile.id);
    }
  }, [activeProfile?.id, loadProfile]);

  const badges = getBadgesForProfile(activeProfile?.id ?? '');
  const progress = getProgressForProfile(activeProfile?.id ?? '');

  const [selectedBadge, setSelectedBadge] = useState<BadgeAward | null>(null);
  const [isLockedModal, setIsLockedModal] = useState(false);
  const [selectedChoreProgress, setSelectedChoreProgress] = useState<ChoreProgress | null>(null);
  const [lockedTier, setLockedTier] = useState<number | null>(null);

  const handleBadgeTap = (choreProg: ChoreProgress, tier: number) => {
    const badge = badges.find(b => b.choreId === choreProg.choreId && b.tier === tier);
    if (badge) {
      setSelectedBadge(badge);
      setSelectedChoreProgress(choreProg);
      setIsLockedModal(false);
    } else {
      setSelectedBadge(null);
      setSelectedChoreProgress(choreProg);
      setLockedTier(tier);
      setIsLockedModal(true);
    }
  };

  const nextTierForChore = (choreProg: ChoreProgress) =>
    BADGE_TIERS.find(t => t.threshold > choreProg.completionCount);

  // The MyChores gate (D3): failed load → error + retry; in-flight first
  // load → spinner; the definitive empty text only when loaded-and-empty.
  if (error && progress.length === 0) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <ScreenHero title="Badges" backFallback={'/(app)/profile' as Href} />
        <EmptyState
          icon="cloud-offline-outline"
          title="Something went wrong"
          message={error}
          actionLabel="Try Again"
          onAction={load}
        />
      </SafeAreaView>
    );
  }

  if ((loading || !loaded) && progress.length === 0) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <ScreenHero title="Badges" backFallback={'/(app)/profile' as Href} />
        <View style={styles.loadingPlaceholder}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (progress.length === 0) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <ScreenHero title="Badges" backFallback={'/(app)/profile' as Href} />
        <EmptyState
          icon="ribbon-outline"
          title="No badges yet"
          message="Complete chores to start earning badges! Your first badge is just one completion away."
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScreenHero
        title="Badges"
        subtitle={`${badges.length} earned`}
        backFallback={'/(app)/profile' as Href}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {progress.map(choreProg => {
          const nextTier = nextTierForChore(choreProg);
          const choreBadges = badges.filter(b => b.choreId === choreProg.choreId);
          const chore = chores.find(c => c.id === choreProg.choreId);

          return (
            <View key={choreProg.choreId} style={styles.choreSection}>
              <View style={styles.choreHeader}>
                {chore?.icon ? (
                  <EmojiIcon emoji={chore.icon} size="sm" />
                ) : (
                  <Ionicons name="trophy-outline" size={20} color={Colors.textSecondary} />
                )}
                <Text variant="body" weight="semiBold" style={styles.choreName}>
                  {choreProg.choreName}
                </Text>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.badgeRow}
              >
                {BADGE_TIERS.map(tier => {
                  const isUnlocked = choreBadges.some(b => b.tier === tier.tier);
                  return (
                    <BadgeIcon
                      key={tier.tier}
                      tierName={tier.name}
                      tierColor={tier.color}
                      isUnlocked={isUnlocked}
                      onPress={() => handleBadgeTap(choreProg, tier.tier)}
                    />
                  );
                })}
              </ScrollView>

              {nextTier && (
                <View style={styles.progressSection}>
                  <View style={styles.progressBar}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.min(100, Math.round((choreProg.completionCount / nextTier.threshold) * 100))}%`,
                          backgroundColor: nextTier.color,
                        },
                      ]}
                    />
                  </View>
                  <Text variant="caption" color={Colors.textTertiary}>
                    {choreProg.completionCount}/{nextTier.threshold} completions to {nextTier.name}
                  </Text>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      <BadgeDetailModal
        visible={selectedBadge !== null || isLockedModal}
        badge={selectedBadge}
        isLocked={isLockedModal}
        completionCount={selectedChoreProgress?.completionCount}
        lockedTier={lockedTier ?? undefined}
        onClose={() => {
          setSelectedBadge(null);
          setIsLockedModal(false);
        }}
      />
      <TutorialPopup tutorialId="badge_collection" />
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
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.sm,
  },
  choreSection: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  choreHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  choreName: {
    flex: 1,
    minWidth: 0,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  progressSection: {
    gap: 4,
  },
  progressBar: {
    height: 6,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: BorderRadius.sm,
  },
});
