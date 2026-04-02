import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { Reward } from '../../mocks/rewards';
import { getRewardPrice } from '../../stores/rewardStore';
import { useProfileStore } from '../../stores';

interface Props {
  reward: Reward;
  pointsBalance: number;
  limitReached: boolean;
  onPress: () => void;
}

export function RewardCard({ reward, pointsBalance, limitReached, onPress }: Props) {
  const activeProfile = useProfileStore(s => s.activeProfile);
  const price = getRewardPrice(reward, activeProfile?.id ?? '');
  const canAfford = pointsBalance >= price;
  const deficit = price - pointsBalance;
  const dollarValue = (price / 10).toFixed(2);

  return (
    <Pressable
      style={[styles.container, !canAfford && !limitReached && styles.containerDimmed]}
      onPress={onPress}
    >
      <View style={styles.imageContainer}>
        {reward.icon ? (
          <Text style={styles.rewardIcon}>{reward.icon}</Text>
        ) : (
          <Ionicons name="gift" size={40} color={Colors.primary} />
        )}
        {reward.requiresScheduling && (
          <View style={styles.schedulingBadge}>
            <Ionicons name="calendar-outline" size={12} color={Colors.white} />
          </View>
        )}
      </View>

      <Text style={styles.name} numberOfLines={2}>
        {reward.name}
      </Text>

      <View style={styles.costRow}>
        <Ionicons name="cash" size={14} color={Colors.secondary} />
        <Text style={styles.cost}>
          {price} pts (${dollarValue})
        </Text>
      </View>

      {limitReached ? (
        <View style={styles.limitBadge}>
          <Text style={styles.limitText}>Limit reached</Text>
        </View>
      ) : !canAfford ? (
        <Text style={styles.deficitText}>Need {deficit} more pts</Text>
      ) : (
        <View style={styles.redeemButton}>
          <Text style={styles.redeemText}>Redeem</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.sm,
    width: '48%',
    alignItems: 'center',
    ...Shadows.md,
  },
  containerDimmed: {
    opacity: 0.6,
  },
  imageContainer: {
    width: 72,
    height: 72,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSecondary,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.xs,
    position: 'relative',
  },
  rewardIcon: {
    fontSize: 36,
  },
  schedulingBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.circle,
    width: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  name: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: 4,
  },
  costRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: Spacing.xs,
  },
  cost: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.bold,
    color: Colors.secondary,
  },
  deficitText: {
    ...Typography.caption,
    color: Colors.error,
  },
  limitBadge: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  limitText: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  redeemButton: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 16,
    paddingVertical: 6,
    minWidth: 80,
    alignItems: 'center',
  },
  redeemText: {
    ...Typography.caption,
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },
});
