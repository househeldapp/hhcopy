import { useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable, Alert } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useRewardStore } from '../../../src/stores';
import { EmptyState } from '../../../src/components/ui';
import { Reward } from '../../../src/mocks/rewards';

export default function ManageRewards() {
  const router = useRouter();
  const { rewards, loadMockData, toggleRewardActive, deleteReward } = useRewardStore();

  useEffect(() => {
    loadMockData();
  }, []);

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

      {rewards.length === 0 ? (
        <EmptyState
          icon="gift-outline"
          title="No rewards created yet"
          message="Tap + to create your first reward!"
        />
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {rewards.map(reward => (
            <Pressable
              key={reward.id}
              style={styles.rewardItem}
              onPress={() => router.push(`/(admin)/rewards/edit/${reward.id}` as Href)}
            >
              <View style={styles.rewardIcon}>
                <Ionicons name="gift" size={24} color={Colors.primary} />
              </View>
              <View style={styles.rewardInfo}>
                <Text style={styles.rewardName}>{reward.name}</Text>
                <Text style={styles.rewardMeta}>
                  {reward.pointCost} pts &middot;{' '}
                  {reward.limitCount === 0 ? 'Unlimited' : `${reward.limitCount}/${reward.limitPeriod}`}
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
                <Pressable
                  style={styles.actionButton}
                  onPress={() => handleDelete(reward)}
                >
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
