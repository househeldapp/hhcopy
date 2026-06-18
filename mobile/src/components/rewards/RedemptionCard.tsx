import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { Redemption, RedemptionStatus } from '../../mocks/rewards';
import { formatScheduledDateTime, formatScheduledIso } from '../../utils/formatScheduledDateTime';

const STATUS_CONFIG: Record<RedemptionStatus, { label: string; color: string; bg: string }> = {
  pending: { label: 'Pending', color: Colors.warning, bg: Colors.warningLight },
  approved: { label: 'Approved', color: Colors.success, bg: Colors.successLight },
  denied: { label: 'Denied', color: Colors.error, bg: Colors.errorLight },
  fulfilled: { label: 'Fulfilled', color: Colors.primary, bg: Colors.infoLight },
};

interface Props {
  redemption: Redemption;
  // Admin delivery-history: whose delivery this is (kid history omits it).
  profileName?: string;
}

export function RedemptionCard({ redemption, profileName }: Props) {
  const config = STATUS_CONFIG[redemption.status];
  const date = new Date(redemption.createdAt).toLocaleDateString();

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <View style={styles.iconContainer}>
          <Ionicons name="gift" size={24} color={Colors.primary} />
        </View>
        <View style={styles.info}>
          <Text style={styles.name}>{redemption.rewardName}</Text>
          {profileName ? <Text style={styles.meta}>For {profileName}</Text> : null}
          <Text style={styles.meta}>
            {redemption.pointsSpent} pts &middot; {date}
          </Text>
          {redemption.scheduledDate && (
            <Text style={styles.meta}>
              Scheduled:{' '}
              {formatScheduledDateTime(
                redemption.scheduledDate,
                redemption.scheduledTime ?? undefined
              )}
            </Text>
          )}
          {redemption.deliveredAt && (
            <Text style={styles.meta}>Delivered: {formatScheduledIso(redemption.deliveredAt)}</Text>
          )}
          {redemption.status === 'denied' && redemption.denialReason !== '' && (
            <Text style={styles.denialReason}>{redemption.denialReason}</Text>
          )}
        </View>
        <View style={[styles.statusBadge, { backgroundColor: config.bg }]}>
          <Text style={[styles.statusText, { color: config.color }]}>{config.label}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    ...Shadows.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: Spacing.xs,
  },
  info: {
    flex: 1,
  },
  name: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  meta: {
    ...Typography.caption,
    color: Colors.textTertiary,
    marginTop: 2,
  },
  denialReason: {
    ...Typography.caption,
    color: Colors.error,
    marginTop: 4,
    fontStyle: 'italic',
  },
  statusBadge: {
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginLeft: 8,
  },
  statusText: {
    ...Typography.caption,
    fontFamily: Typography.fontFamily.semiBold,
  },
});
