import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import { Modal, Button } from '../ui';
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
          <Text style={styles.title}>Locked</Text>
          <Text style={styles.subtitle}>Requirements hidden — keep completing chores!</Text>
          <Button title="Close" onPress={onClose} variant="secondary" fullWidth />
        </View>
      </Modal>
    );
  }

  if (!badge)
    return (
      <Modal visible={false} onClose={onClose}>
        <View />
      </Modal>
    );

  const nextTier = BADGE_TIERS.find(t => t.tier === badge.tier + 1);
  const earnedDate = new Date(badge.awardedAt).toLocaleDateString();

  return (
    <Modal visible={visible} onClose={onClose}>
      <View style={styles.content}>
        <View style={[styles.badgeCircle, { backgroundColor: badge.tierColor }]}>
          <Ionicons name="shield-checkmark" size={32} color={Colors.white} />
        </View>
        <Text style={styles.title}>{badge.tierName}</Text>
        <Text style={styles.choreName}>{badge.choreName}</Text>
        <Text style={styles.subtitle}>Earned on {earnedDate}</Text>

        {nextTier && completionCount !== undefined && (
          <View style={styles.nextTierBox}>
            <Text style={styles.nextTierLabel}>
              Next: {nextTier.name} at {nextTier.threshold} completions
            </Text>
            <Text style={styles.nextTierSub}>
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
    padding: Spacing.md,
  },
  badgeCircle: {
    width: 72,
    height: 72,
    borderRadius: BorderRadius.circle,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  title: {
    ...Typography.h3,
    color: Colors.textPrimary,
  },
  choreName: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  subtitle: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
    marginTop: 4,
    marginBottom: Spacing.sm,
  },
  nextTierBox: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    width: '100%',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  nextTierLabel: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  nextTierSub: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
});
