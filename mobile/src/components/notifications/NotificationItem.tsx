import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing } from '../../constants';
import { Text } from '../ui';
import type { AppNotification, NotificationType } from '../../types';

interface NotificationItemProps {
  notification: AppNotification;
  onPress?: () => void;
}

interface IconConfig {
  name: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
}

const ICON_MAP: Record<NotificationType, IconConfig> = {
  chore_approved: { name: 'checkmark-circle', color: Colors.success },
  chore_rejected: { name: 'close-circle', color: Colors.error },
  chore_assigned: { name: 'clipboard', color: Colors.primary },
  chore_pending: { name: 'time', color: Colors.warning },
  badge_earned: { name: 'ribbon', color: Colors.secondary },
  level_up: { name: 'arrow-up-circle', color: Colors.success },
  reward_pending_approval: { name: 'gift', color: Colors.warning },
  reward_approved: { name: 'gift', color: Colors.success },
  reward_denied: { name: 'gift', color: Colors.error },
  allowance_paid: { name: 'wallet', color: Colors.secondary },
  allowance_declined: { name: 'wallet', color: Colors.error },
  points_adjusted: { name: 'swap-vertical', color: Colors.secondary },
  daily_overview: { name: 'sunny', color: Colors.primary },
  chore_overdue: { name: 'alarm', color: Colors.warning },
  reward_due: { name: 'gift', color: Colors.warning },
  trial_ending: { name: 'card', color: Colors.warning },
  custom_alert: { name: 'megaphone', color: Colors.accent },
  chore_request_received: { name: 'hand-left', color: Colors.secondary },
  chore_request_accepted: { name: 'checkmark-done-circle', color: Colors.success },
  chore_request_declined: { name: 'close-circle', color: Colors.warning },
  chore_request_assigned: { name: 'paper-plane', color: Colors.primary },
  on_request_reminder: { name: 'alarm', color: Colors.warning },
};

// Crash-class guard: the notifications mapper casts the backend's type string
// into NotificationType, so a type added server-side before the client learns
// it WILL reach this renderer at runtime. Render must be total — an unknown
// type gets a neutral bell and its title/body still show, instead of an
// undefined lookup killing the whole screen (the "Missed Deadline" crash).
const DEFAULT_ICON: IconConfig = { name: 'notifications', color: Colors.textSecondary };

export const NotificationItem: React.FC<NotificationItemProps> = ({ notification, onPress }) => {
  const iconConfig = ICON_MAP[notification.type] ?? DEFAULT_ICON;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.container, pressed && onPress ? styles.pressed : undefined]}
      disabled={!onPress}
      accessibilityRole="button"
    >
      <View style={styles.dotContainer}>
        {!notification.isRead && <View style={styles.unreadDot} />}
      </View>

      <Ionicons name={iconConfig.name} size={24} color={iconConfig.color} style={styles.icon} />

      <View style={styles.content}>
        <Text variant="bodySmall" weight="semiBold" numberOfLines={1}>
          {notification.title}
        </Text>
        <Text
          variant="bodySmall"
          color={Colors.textSecondary}
          style={styles.bodySpacing}
          numberOfLines={2}
        >
          {notification.body}
        </Text>
      </View>

      <Text variant="caption" color={Colors.textTertiary} style={styles.timestamp}>
        {formatTimestamp(notification.createdAt)}
      </Text>
    </Pressable>
  );
};

function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return 'now';
  if (diffMins < 60) return `${diffMins}m`;
  if (diffHours < 24) return `${diffHours}h`;
  if (diffDays < 7) return `${diffDays}d`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  pressed: {
    opacity: 0.6,
  },
  dotContainer: {
    width: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  icon: {
    marginLeft: Spacing.xs,
  },
  content: {
    flex: 1,
    marginLeft: Spacing.sm,
    marginRight: Spacing.xs,
  },
  bodySpacing: {
    marginTop: 2,
  },
  timestamp: {
    textAlign: 'right',
    minWidth: 28,
  },
});
