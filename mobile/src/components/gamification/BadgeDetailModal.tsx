import { View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius } from '../../constants';
import { Button, Chip, Modal, Text } from '../ui';
import { BadgeAward } from '../../mocks/gamification';
import { BADGE_TIERS } from '../../mocks/gamification';

interface Props {
  visible: boolean;
  badge: BadgeAward | null;
  isLocked: boolean;
  completionCount?: number;
  onClose: () => void;
}

export function BadgeDetailModal({ visible, badge, isLocked, completionCount, onClose }: Props) {
  if (isLocked) {
    return (
      <Modal visible={visible} onClose={onClose}>
        <View style={styles.content}>
          <View style={[styles.badgeCircle, { backgroundColor: Colors.surfaceSecondary }]}>
            <Ionicons name="lock-closed" size={32} color={Colors.textTertiary} />
          </View>
          <Text variant="h3">Locked</Text>
          <Text variant="bodySmall" color={Colors.textTertiary} style={styles.subtitleSpacing}>
            Requirements hidden — keep completing chores!
          </Text>
          <Button title="Close" onPress={onClose} variant="secondary" fullWidth />
        </View>
      </Modal>
    );
  }

  if (!badge) {
    return (
      <Modal visible={false} onClose={onClose}>
        <View />
      </Modal>
    );
  }

  const nextTier = BADGE_TIERS.find(t => t.tier === badge.tier + 1);
  const earnedDate = new Date(badge.awardedAt).toLocaleDateString();

  return (
    <Modal visible={visible} onClose={onClose}>
      <View style={styles.content}>
        <View style={[styles.badgeCircle, { backgroundColor: badge.tierColor }]}>
          <Ionicons name="shield-checkmark" size={32} color={Colors.white} />
        </View>
        <Text variant="h3">{badge.tierName}</Text>
        <Text variant="body" color={Colors.textSecondary}>
          {badge.choreName}
        </Text>
        <Chip variant="success" size="sm" label={`Earned ${earnedDate}`} />

        {nextTier && completionCount !== undefined && (
          <View style={styles.nextTierBox}>
            <Text variant="bodySmall" weight="semiBold">
              Next: {nextTier.name} at {nextTier.threshold} completions
            </Text>
            <Text variant="caption" color={Colors.textTertiary}>
              ({nextTier.threshold - completionCount} more to go)
            </Text>
          </View>
        )}

        <Button title="Close" onPress={onClose} variant="secondary" fullWidth />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: {
    alignItems: 'center',
    gap: Spacing.xs,
  },
  badgeCircle: {
    width: 72,
    height: 72,
    borderRadius: BorderRadius.circle,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  subtitleSpacing: {
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  nextTierBox: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    width: '100%',
    alignItems: 'center',
    marginVertical: Spacing.sm,
    gap: 4,
  },
});
