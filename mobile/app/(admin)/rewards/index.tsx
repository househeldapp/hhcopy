import { useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useRewardStore } from '../../../src/stores';
import { getRewardPrice } from '../../../src/stores/rewardStore';
import { ConfirmDialog, EmptyState, ScreenHero, SearchBar, Text } from '../../../src/components/ui';
import { RewardVisual } from '../../../src/components/rewards/RewardVisual';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import { Reward } from '../../../src/mocks/rewards';

export default function ManageRewards() {
  const router = useRouter();
  const { rewards, load, toggleRewardActive, deleteReward } = useRewardStore();
  const loading = useRewardStore(s => s.loading);
  const loaded = useRewardStore(s => s.loaded);
  const loadError = useRewardStore(s => s.error);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<Reward | null>(null);
  const filteredRewards = useMemo(() => {
    if (!searchQuery.trim()) return rewards;
    const q = searchQuery.toLowerCase();
    return rewards.filter(r => r.name.toLowerCase().includes(q));
  }, [rewards, searchQuery]);

  const handleDelete = (reward: Reward) => setPendingDelete(reward);

  const handleDeleteConfirm = () => {
    if (pendingDelete) deleteReward(pendingDelete.id);
    setPendingDelete(null);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title="Manage Rewards"
        onBack={() => router.back()}
        trailing={
          <>
            <Pressable
              onPress={() => router.push('/(admin)/rewards/create' as Href)}
              style={styles.addButton}
              accessibilityRole="button"
              accessibilityLabel="Create reward"
            >
              <Ionicons name="add" size={24} color={Colors.primary} />
            </Pressable>
          </>
        }
      />

      <View style={styles.searchContainer}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search rewards..."
          containerStyle={styles.searchBar}
          inputStyle={styles.searchInput}
          returnKeyType="done"
        />
      </View>

      {/* The MyChores gate (D3): error → retry, in-flight first load →
          spinner, the definitive empty text only when loaded-and-empty. */}
      {loadError && rewards.length === 0 ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Something went wrong"
          message={loadError}
          actionLabel="Try Again"
          onAction={load}
        />
      ) : (loading || !loaded) && rewards.length === 0 ? (
        <View style={styles.loadingPlaceholder}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : filteredRewards.length === 0 ? (
        <EmptyState
          icon={searchQuery ? 'search-outline' : 'gift-outline'}
          title={searchQuery ? 'No rewards found' : 'No rewards created yet'}
          message={
            searchQuery ? `No rewards match "${searchQuery}"` : 'Tap + to create your first reward!'
          }
        />
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {filteredRewards.map(reward => (
            <Pressable
              key={reward.id}
              style={({ pressed }) => [styles.rewardItem, pressed && styles.itemPressed]}
              onPress={() => router.push(`/(admin)/rewards/edit/${reward.id}` as Href)}
              accessibilityRole="button"
            >
              <RewardVisual
                imageUrl={reward.imageUrl}
                icon={reward.icon}
                size={36}
                containerBg={Colors.surfaceSecondary}
              />
              <View style={styles.rewardInfo}>
                <Text variant="body" weight="semiBold" numberOfLines={1}>
                  {reward.name}
                </Text>
                <Text variant="caption" color={Colors.textTertiary}>
                  {reward.assignedUsers.length > 0
                    ? 'Varies by user'
                    : `${getRewardPrice(reward, '__all__')} pts`}{' '}
                  &middot;{' '}
                  {reward.limitCount === 0
                    ? 'Unlimited'
                    : `${reward.limitCount}/${reward.limitPeriod}`}
                </Text>
              </View>
              <View style={styles.actions}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: reward.isActive ? Colors.success : Colors.textTertiary },
                  ]}
                />
                <Pressable
                  style={styles.actionButton}
                  onPress={() =>
                    // Sweep S-33: surface a failed pause instead of swallowing it.
                    toggleRewardActive(reward.id).catch(err =>
                      apiErrorAlert(
                        err,
                        reward.isActive ? 'Could not pause reward' : 'Could not activate reward'
                      )
                    )
                  }
                  accessibilityRole="button"
                  accessibilityLabel={reward.isActive ? 'Pause reward' : 'Activate reward'}
                >
                  <Ionicons
                    name={reward.isActive ? 'pause' : 'play'}
                    size={18}
                    color={Colors.textSecondary}
                  />
                </Pressable>
                <Pressable
                  style={styles.actionButton}
                  onPress={() => handleDelete(reward)}
                  accessibilityRole="button"
                  accessibilityLabel="Delete reward"
                >
                  <Ionicons name="trash-outline" size={18} color={Colors.error} />
                </Pressable>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <ConfirmDialog
        visible={pendingDelete !== null}
        title="Delete Reward"
        message={pendingDelete ? `Delete "${pendingDelete.name}"?` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={handleDeleteConfirm}
        onCancel={() => setPendingDelete(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingPlaceholder: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  addButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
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
    // minHeight: grows with large text instead of clipping the placeholder.
    minHeight: 44,
    paddingHorizontal: Spacing.sm,
    gap: Spacing.xs,
  },
  searchInput: {
    flex: 1,
    // RN TextInput literal — matches the body text style (14/20)
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textPrimary,
    alignSelf: 'stretch',
  },
  list: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
    gap: Spacing.xs,
  },
  rewardItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    gap: Spacing.sm,
    ...Shadows.sm,
  },
  itemPressed: {
    opacity: 0.85,
  },
  rewardInfo: {
    flex: 1,
    minWidth: 0,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: BorderRadius.circle,
  },
  actionButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
