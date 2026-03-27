import { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  Pressable,
  TextInput as RNTextInput,
} from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { TutorialPopup } from '../../../src/components/tutorial/TutorialPopup';
import { PointsBalanceBar } from '../../../src/components/rewards/PointsBalanceBar';
import { RewardCard } from '../../../src/components/rewards/RewardCard';
import { EmptyState } from '../../../src/components/ui';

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
  const {
    sortBy,
    filterBy,
    setSortBy,
    setFilterBy,
    getSortedFilteredRewards,
    checkLimit,
    loadMockData,
  } = useRewardStore();

  useEffect(() => {
    loadMockData();
  }, []);

  const [searchQuery, setSearchQuery] = useState('');

  const pointsBalance = activeProfile?.pointsBalance ?? 0;
  const allRewards = getSortedFilteredRewards(pointsBalance);
  const rewards = useMemo(() => {
    if (!searchQuery.trim()) return allRewards;
    const q = searchQuery.toLowerCase();
    return allRewards.filter(r => r.name.toLowerCase().includes(q));
  }, [allRewards, searchQuery]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.topRow}>
        <View style={styles.topRowBalance}>
          <PointsBalanceBar points={pointsBalance} />
        </View>
        {activeProfile?.role === 'admin' && (
          <Pressable
            style={styles.manageButton}
            onPress={() => router.push('/(admin)/rewards' as Href)}
            accessibilityLabel="Manage rewards"
          >
            <Ionicons name="settings-outline" size={20} color={Colors.textSecondary} />
          </Pressable>
        )}
      </View>

      <View style={styles.searchContainer}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={Colors.textTertiary} />
          <RNTextInput
            style={styles.searchInput}
            placeholder="Search rewards..."
            placeholderTextColor={Colors.textTertiary}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.controls}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pills}>
          {SORT_OPTIONS.map(opt => (
            <Pressable
              key={opt.value}
              style={[styles.pill, sortBy === opt.value && styles.pillActive]}
              onPress={() => setSortBy(opt.value)}
            >
              <Text style={[styles.pillText, sortBy === opt.value && styles.pillTextActive]}>
                {opt.label}
              </Text>
            </Pressable>
          ))}
          <View style={styles.divider} />
          {FILTER_OPTIONS.map(opt => (
            <Pressable
              key={opt.value}
              style={[styles.pill, filterBy === opt.value && styles.pillActive]}
              onPress={() => setFilterBy(opt.value)}
            >
              <Text style={[styles.pillText, filterBy === opt.value && styles.pillTextActive]}>
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {rewards.length === 0 ? (
        <EmptyState
          icon={searchQuery ? 'search-outline' : 'gift-outline'}
          title={searchQuery ? 'No rewards found' : 'No rewards yet!'}
          message={
            searchQuery ? `No rewards match "${searchQuery}"` : 'Ask your parents to create some.'
          }
        />
      ) : (
        <ScrollView contentContainerStyle={styles.grid}>
          {rewards.map(reward => {
            const limitCheck = checkLimit(reward.id, activeProfile?.id ?? '');
            return (
              <RewardCard
                key={reward.id}
                reward={reward}
                pointsBalance={pointsBalance}
                limitReached={!limitCheck.allowed}
                onPress={() => router.push(`/(app)/rewards/${reward.id}` as Href)}
              />
            );
          })}
        </ScrollView>
      )}

      <Pressable
        style={styles.historyLink}
        onPress={() => router.push('/(app)/rewards/history' as Href)}
      >
        <Text style={styles.historyText}>View Redemption History</Text>
        <Ionicons name="arrow-forward" size={16} color={Colors.primary} />
      </Pressable>
      <TutorialPopup tutorialId="reward_shop" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  topRowBalance: {
    flex: 1,
  },
  manageButton: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 44,
    minWidth: 44,
  },
  searchContainer: {
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.full,
    height: 44,
    paddingHorizontal: Spacing.sm,
    gap: Spacing.xs,
  },
  searchInput: {
    flex: 1,
    ...Typography.body,
    color: Colors.textPrimary,
    height: '100%',
  },
  controls: {
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
  },
  pills: {
    flexDirection: 'row',
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    marginRight: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  pillActive: {
    backgroundColor: Colors.primary,
  },
  pillText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  pillTextActive: {
    color: Colors.white,
  },
  divider: {
    width: 1,
    backgroundColor: Colors.border,
    marginRight: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
    paddingBottom: 80,
  },
  historyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.sm,
    gap: 4,
    minHeight: 44,
  },
  historyText: {
    ...Typography.body,
    color: Colors.primary,
    fontFamily: Typography.fontFamily.semiBold,
  },
});
