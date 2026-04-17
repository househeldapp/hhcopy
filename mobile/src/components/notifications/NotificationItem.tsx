import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../../constants';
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
  reward_approved: { name: 'gift', color: Colors.success },
  reward_denied: { name: 'gift', color: Colors.error },
  allowance_paid: { name: 'wallet', color: Colors.secondary },
  daily_overview: { name: 'sunny', color: Colors.primary },
  custom_alert: { name: 'megaphone', color: Colors.accent },
  chore_request_received: { name: 'hand-left', color: Colors.secondary },
  chore_request_accepted: { name: 'checkmark-done-circle', color: Colors.success },
  chore_request_declined: { name: 'close-circle', color: Colors.warning },
  chore_request_assigned: { name: 'paper-plane', color: Colors.primary },
};

export const NotificationItem: React.FC<NotificationItemProps> = ({ notification, onPress }) => {
  const iconConfig = ICON_MAP[notification.type];

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.container, pressed && onPress ? styles.pressed : undefined]}
      disabled={!onPress}
    >
      {/* Unread dot */}
      <View style={styles.dotContainer}>
        {!notification.isRead && <View style={styles.unreadDot} />}
      </View>

      {/* Type icon */}
      <Ionicons name={iconConfig.name} size={24} color={iconConfig.color} style={styles.icon} />

      {/* Title + Body */}
      <View style={styles.content}>
        <Text style={styles.title} numberOfLines={1}>
          {notification.title}
        </Text>
        <Text style={styles.body} numberOfLines={2}>
          {notification.body}
        </Text>
      </View>

      {/* Timestamp */}
      <Text style={styles.timestamp}>{formatTimestamp(notification.createdAt)}</Text>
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
  title: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  body: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  timestamp: {
    ...Typography.caption,
    color: Colors.textTertiary,
    textAlign: 'right',
    minWidth: 28,
  },
});
