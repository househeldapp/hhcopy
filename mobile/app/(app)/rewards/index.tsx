import { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import {
  Chip,
  EmptyState,
  IconButton,
  SearchBar,
  SegmentedToggle,
  TabHeader,
  Text,
} from '../../../src/components/ui';
import { RewardVisual } from '../../../src/components/rewards/RewardVisual';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { getRewardPrice } from '../../../src/stores/rewardStore';
import { TutorialPopup } from '../../../src/components/tutorial/TutorialPopup';

type SortBy = 'lowest' | 'highest' | 'newest';
type FilterBy = 'all' | 'available' | 'unavailable';

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'lowest', label: 'Lowest Cost' },
  { value: 'highest', label: 'Highest Cost' },
  { value: 'newest', label: 'Newest' },
];

const FILTER_OPTIONS: { value: FilterBy; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'available', label: 'Available' },
  { value: 'unavailable', label: 'Unavailable' },
];

export default function RewardShop() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const sortBy = useRewardStore(s => s.sortBy);
  const filterBy = useRewardStore(s => s.filterBy);
  const setSortBy = useRewardStore(s => s.setSortBy);
  const setFilterBy = useRewardStore(s => s.setFilterBy);
  const getSortedFilteredRewards = useRewardStore(s => s.getSortedFilteredRewards);
  const checkLimit = useRewardStore(s => s.checkLimit);
  const load = useRewardStore(s => s.load);
  const loading = useRewardStore(s => s.loading);
  const loaded = useRewardStore(s => s.loaded);
  const loadError = useRewardStore(s => s.error);

  useEffect(() => {
    load();
  }, [load]);

  const [searchQuery, setSearchQuery] = useState('');

  const pointsBalance = activeProfile?.pointsBalance ?? 0;
  const allRewards = getSortedFilteredRewards(pointsBalance);
  const rewards = useMemo(() => {
    if (!searchQuery.trim()) return allRewards;
    const q = searchQuery.toLowerCase();
    return allRewards.filter(r => r.name.toLowerCase().includes(q));
  }, [allRewards, searchQuery]);

  const isAdmin = activeProfile?.role === 'admin';
  const greetingName = activeProfile?.name ?? '';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Fixed header — greeting, search, and filters never scroll off;
          only the reward list below scrolls (Bryson QA). */}
      <View style={styles.header}>
        <TabHeader />

        {/* Hero */}
        <View style={styles.hero}>
          <View style={styles.heroText}>
            <Text variant="h2">Rewards</Text>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              {greetingName}
              {greetingName ? ' · ' : ''}
              {pointsBalance} pts available
            </Text>
          </View>
          {isAdmin && (
            <IconButton
              icon="settings-outline"
              size={40}
              color={Colors.textSecondary}
              onPress={() => router.push('/(admin)/rewards' as Href)}
              accessibilityLabel="Manage rewards"
            />
          )}
        </View>

        {/* Search — rewards' pre-swap visual treatment passed through
            (icon + styles), so rendering matches the inline input 1:1. */}
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search rewards..."
          containerStyle={styles.searchBar}
          inputStyle={styles.searchInput}
          iconName="search-outline"
          iconSize={20}
          iconColor={Colors.textSecondary}
          returnKeyType="done"
          autoCapitalize="none"
          autoCorrect={false}
        />

        {/* Sort + filter toggles */}
        <View style={styles.filters}>
          <SegmentedToggle options={SORT_OPTIONS} value={sortBy} onChange={setSortBy} size="sm" />
          <SegmentedToggle
            options={FILTER_OPTIONS}
            value={filterBy}
            onChange={setFilterBy}
            size="sm"
          />
        </View>
      </View>

      {/* Reward list — the only scrolling region */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {loadError && allRewards.length === 0 ? (
          // The MyChores gate (D3): failed load → error + retry, in-flight
          // first load → spinner; the definitive empty text only renders
          // once a load has actually completed.
          <EmptyState
            icon="cloud-offline-outline"
            title="Something went wrong"
            message={loadError}
            actionLabel="Try Again"
            onAction={load}
          />
        ) : (loading || !loaded) && allRewards.length === 0 ? (
          <View style={styles.loadingPlaceholder}>
            <ActivityIndicator size="large" color={Colors.primary} />
          </View>
        ) : rewards.length === 0 ? (
          <EmptyState
            icon={searchQuery ? 'search-outline' : 'gift-outline'}
            title={searchQuery ? 'No rewards found' : 'No rewards yet!'}
            message={
              searchQuery ? `No rewards match "${searchQuery}"` : 'Ask your parents to create some.'
            }
          />
        ) : (
          <View style={styles.rewardList}>
            {rewards.map(reward => {
              const price = getRewardPrice(reward, activeProfile?.id ?? '');
              const canAfford = pointsBalance >= price;
              const deficit = price - pointsBalance;
              const limitCheck = checkLimit(reward.id, activeProfile?.id ?? '');
              const limitReached = !limitCheck.allowed;
              const dim = !canAfford && !limitReached;

              // Subtitle: prefer description; fall back to "Need X more pts" when locked.
              const subtitle = limitReached
                ? limitCheck.message || 'Limit reached'
                : !canAfford
                  ? `Need ${deficit} more pts`
                  : reward.description;

              return (
                <Pressable
                  key={reward.id}
                  onPress={() => router.push(`/(app)/rewards/${reward.id}` as Href)}
                  style={({ pressed }) => [
                    styles.rewardRow,
                    dim && styles.rewardRowDim,
                    pressed && styles.rewardRowPressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={reward.name}
                >
                  <RewardVisual
                    imageUrl={reward.imageUrl}
                    icon={reward.icon}
                    size={36}
                    containerBg={Colors.emojiTintNeutral}
                  />
                  <View style={styles.rewardInfo}>
                    <View style={styles.rewardNameRow}>
                      <Text
                        variant="body"
                        weight="semiBold"
                        numberOfLines={1}
                        style={styles.rewardName}
                      >
                        {reward.name}
                      </Text>
                      {reward.requiresApproval && reward.requiresScheduling && (
                        <Chip
                          variant="subtle"
                          size="sm"
                          leading={
                            <Ionicons
                              name="calendar-outline"
                              size={12}
                              color={Colors.textSecondary}
                            />
                          }
                          label="Scheduled"
                        />
                      )}
                    </View>
                    {subtitle ? (
                      <Text
                        variant="bodySmall"
                        color={!canAfford || limitReached ? Colors.error : Colors.textSecondary}
                        numberOfLines={1}
                      >
                        {subtitle}
                      </Text>
                    ) : null}
                  </View>
                  {limitReached ? (
                    <Chip variant="subtle" size="sm" label="Limit reached" />
                  ) : (
                    <Chip variant="warning" size="sm" label={`${price} pts`} />
                  )}
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Sticky footer — always-visible history link; the tab bar below it
          carries the bottom safe-area inset. */}
      <View style={styles.footer}>
        <Pressable
          style={styles.historyLink}
          onPress={() => router.push('/(app)/rewards/history' as Href)}
          accessibilityRole="button"
          accessibilityLabel="View redemption history"
        >
          <Text variant="button" color={Colors.primary}>
            View Redemption History
          </Text>
          <Ionicons name="arrow-forward" size={16} color={Colors.primary} />
        </Pressable>
      </View>
      <TutorialPopup tutorialId="reward_shop" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingPlaceholder: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safe: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    backgroundColor: Colors.background,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    gap: Spacing.smPlus,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.lg,
    gap: Spacing.smPlus,
  },

  // Hero
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroText: {
    flexShrink: 1,
  },

  // Search
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    // minHeight: grows with large text instead of clipping the placeholder.
    minHeight: 44,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.full,
  },
  searchInput: {
    flex: 1,
    alignSelf: 'stretch',
    color: Colors.textPrimary,
    fontSize: 14,
    lineHeight: 20,
  },

  filters: {
    gap: Spacing.smPlus,
    paddingBottom: Spacing.xs,
  },

  // Reward rows
  rewardList: {
    gap: Spacing.xs,
  },
  rewardRow: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  rewardRowDim: {
    opacity: 0.55,
  },
  rewardRowPressed: {
    opacity: 0.8,
  },
  rewardInfo: {
    flex: 1,
    minWidth: 0,
  },
  rewardNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  rewardName: {
    flexShrink: 1,
  },

  // Sticky footer — opaque with a hairline divider so the list visibly
  // scrolls beneath it.
  footer: {
    backgroundColor: Colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    paddingHorizontal: Spacing.md,
  },
  historyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.sm,
    minHeight: 44,
  },
});
