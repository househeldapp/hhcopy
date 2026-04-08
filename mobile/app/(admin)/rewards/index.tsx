import { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  Pressable,
  Alert,
  TextInput as RNTextInput,
} from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useRewardStore } from '../../../src/stores';
import { getRewardPrice } from '../../../src/stores/rewardStore';
import { EmptyState } from '../../../src/components/ui';
import { Reward } from '../../../src/mocks/rewards';

export default function ManageRewards() {
  const router = useRouter();
  const { rewards, loadMockData, toggleRewardActive, deleteReward } = useRewardStore();

  useEffect(() => {
    loadMockData();
  }, []);

  const [searchQuery, setSearchQuery] = useState('');
  const filteredRewards = useMemo(() => {
    if (!searchQuery.trim()) return rewards;
    const q = searchQuery.toLowerCase();
    return rewards.filter(r => r.name.toLowerCase().includes(q));
  }, [rewards, searchQuery]);

  const handleDelete = (reward: Reward) => {
    Alert.alert('Delete Reward', `Delete "${reward.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteReward(reward.id) },
    ]);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Manage Rewards</Text>
        <Pressable
          onPress={() => router.push('/(admin)/rewards/create' as Href)}
          style={styles.addButton}
        >
          <Ionicons name="add" size={24} color={Colors.primary} />
        </Pressable>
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

      {filteredRewards.length === 0 ? (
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
              style={styles.rewardItem}
              onPress={() => router.push(`/(admin)/rewards/edit/${reward.id}` as Href)}
            >
              <View style={styles.rewardIcon}>
                {reward.icon ? (
                  <Text style={{ fontSize: 24 }}>{reward.icon}</Text>
                ) : (
                  <Ionicons name="gift" size={24} color={Colors.primary} />
                )}
              </View>
              <View style={styles.rewardInfo}>
                <Text style={styles.rewardName}>{reward.name}</Text>
                <Text style={styles.rewardMeta}>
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
                  onPress={() => toggleRewardActive(reward.id)}
                >
                  <Ionicons
                    name={reward.isActive ? 'pause' : 'play'}
                    size={18}
                    color={Colors.textSecondary}
                  />
                </Pressable>
                <Pressable style={styles.actionButton} onPress={() => handleDelete(reward)}>
                  <Ionicons name="trash-outline" size={18} color={Colors.error} />
                </Pressable>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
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
  addButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'flex-end',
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
  list: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  rewardItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
  },
  rewardIcon: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: Spacing.xs,
  },
  rewardInfo: {
    flex: 1,
  },
  rewardName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  rewardMeta: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  actionButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
