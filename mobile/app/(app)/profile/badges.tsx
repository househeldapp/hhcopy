import { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { useProfileStore, useGamificationStore, BADGE_TIERS } from '../../../src/stores';
import { BadgeIcon } from '../../../src/components/gamification/BadgeIcon';
import { BadgeDetailModal } from '../../../src/components/gamification/BadgeDetailModal';
import { EmptyState } from '../../../src/components/ui';
import { TutorialPopup } from '../../../src/components/tutorial/TutorialPopup';
import { BadgeAward, ChoreProgress } from '../../../src/mocks/gamification';

export default function BadgeCollection() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { getBadgesForProfile, getProgressForProfile } = useGamificationStore();

  const badges = getBadgesForProfile(activeProfile?.id ?? '');
  const progress = getProgressForProfile(activeProfile?.id ?? '');

  const [selectedBadge, setSelectedBadge] = useState<BadgeAward | null>(null);
  const [isLockedModal, setIsLockedModal] = useState(false);
  const [selectedChoreProgress, setSelectedChoreProgress] = useState<ChoreProgress | null>(null);

  const handleBadgeTap = (choreProg: ChoreProgress, tier: number) => {
    const badge = badges.find(b => b.choreId === choreProg.choreId && b.tier === tier);
    if (badge) {
      setSelectedBadge(badge);
      setSelectedChoreProgress(choreProg);
      setIsLockedModal(false);
    } else {
      setSelectedBadge(null);
      setSelectedChoreProgress(choreProg);
      setIsLockedModal(true);
    }
  };

  const nextTierForChore = (choreProg: ChoreProgress) => {
    return BADGE_TIERS.find(t => t.threshold > choreProg.completionCount);
  };

  if (progress.length === 0) {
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
          <Text style={styles.headerTitle}>Badge Collection</Text>
          <View style={{ width: 44 }} />
        </View>
        <EmptyState
          icon="ribbon-outline"
          title="No badges yet"
          message="Complete chores to start earning badges! Your first badge is just one completion away."
        />
      </SafeAreaView>
    );
  }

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
        <Text style={styles.headerTitle}>Badge Collection</Text>
        <Text style={styles.headerCount}>{badges.length} earned</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {progress.map(choreProg => {
          const nextTier = nextTierForChore(choreProg);
          const choreBadges = badges.filter(b => b.choreId === choreProg.choreId);

          return (
            <View key={choreProg.choreId} style={styles.choreSection}>
              <Text style={styles.choreName}>{choreProg.choreName}</Text>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.badgeRow}>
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
                  <Text style={styles.progressText}>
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
  headerCount: {
    ...Typography.caption,
    color: Colors.textTertiary,
    width: 44,
    textAlign: 'right',
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  choreSection: {
    marginBottom: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
  },
  choreName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    marginBottom: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    marginBottom: 8,
    gap: 4,
  },
  progressSection: {
    marginTop: 4,
  },
  progressBar: {
    height: 6,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    overflow: 'hidden',
    marginBottom: 4,
  },
  progressFill: {
    height: '100%',
    borderRadius: BorderRadius.sm,
  },
  progressText: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
});
