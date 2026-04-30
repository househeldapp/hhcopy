import { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, TextInput as RNTextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import {
  Chip,
  EmptyState,
  EmojiIcon,
  IconButton,
  TabHeader,
  Text,
} from '../../../src/components/ui';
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
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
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
            />
          )}
        </View>

        {/* Search */}
        <View style={styles.searchBar}>
          <Ionicons name="search-outline" size={20} color={Colors.textSecondary} />
          <RNTextInput
            style={styles.searchInput}
            placeholder="Search rewards..."
            placeholderTextColor={Colors.textTertiary}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <Pressable
              onPress={() => setSearchQuery('')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
            </Pressable>
          )}
        </View>

        {/* Sort chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScrollContent}
        >
          {SORT_OPTIONS.map(opt => (
            <Chip
              key={opt.value}
              label={opt.label}
              size="sm"
              variant={sortBy === opt.value ? 'primary' : 'subtle'}
              onPress={() => setSortBy(opt.value)}
            />
          ))}
        </ScrollView>

        {/* Filter chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScrollContent}
        >
          {FILTER_OPTIONS.map(opt => (
            <Chip
              key={opt.value}
              label={opt.label}
              size="sm"
              variant={filterBy === opt.value ? 'primary' : 'subtle'}
              onPress={() => setFilterBy(opt.value)}
            />
          ))}
        </ScrollView>

        {/* Reward rows */}
        {rewards.length === 0 ? (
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
                  <EmojiIcon
                    emoji={reward.icon || '🎁'}
                    size="sm"
                    containerBg={Colors.emojiTintNeutral}
                    containerRadius="md"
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
                      {reward.requiresScheduling && (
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

        {/* History link */}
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
      </ScrollView>
      <TutorialPopup tutorialId="reward_shop" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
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
    height: 44,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.full,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    color: Colors.textPrimary,
    fontSize: 14,
    lineHeight: 20,
  },

  // Chip row
  chipsScrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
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

  // History link
  historyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: Spacing.sm,
    minHeight: 44,
  },
});
