import React, { useMemo } from 'react';
import { View, Text, Pressable, SectionList, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNotificationStore } from '../../src/stores';
import { Colors, Typography, Spacing } from '../../src/constants';
import { NotificationItem } from '../../src/components/notifications/NotificationItem';
import { EmptyState } from '../../src/components/ui/EmptyState';
import type { AppNotification } from '../../src/types';

function groupNotifications(notifications: AppNotification[]) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  const todayStr = today.toISOString().split('T')[0];
  const yesterdayStr = yesterday.toISOString().split('T')[0];

  const groups: { title: string; data: AppNotification[] }[] = [];
  const todayItems: AppNotification[] = [];
  const yesterdayItems: AppNotification[] = [];
  const earlierItems: AppNotification[] = [];

  for (const n of notifications) {
    const dateStr = n.createdAt.split('T')[0];
    if (dateStr === todayStr) todayItems.push(n);
    else if (dateStr === yesterdayStr) yesterdayItems.push(n);
    else earlierItems.push(n);
  }

  if (todayItems.length > 0) groups.push({ title: 'Today', data: todayItems });
  if (yesterdayItems.length > 0) groups.push({ title: 'Yesterday', data: yesterdayItems });
  if (earlierItems.length > 0) groups.push({ title: 'Earlier', data: earlierItems });

  return groups;
}

export default function Notifications() {
  const notifications = useNotificationStore((s) => s.notifications);
  const unreadCount = useNotificationStore((s) => s.unreadCount);
  const markAsRead = useNotificationStore((s) => s.markAsRead);
  const markAllRead = useNotificationStore((s) => s.markAllRead);

  const sections = useMemo(() => groupNotifications(notifications), [notifications]);

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Notifications</Text>
        {unreadCount > 0 && (
          <Pressable onPress={markAllRead}>
            <Text style={styles.markAllRead}>Mark All Read</Text>
          </Pressable>
        )}
      </View>

      {/* Content */}
      {notifications.length === 0 ? (
        <EmptyState
          icon="notifications-off"
          title="All Caught Up!"
          message="No notifications right now"
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          renderSectionHeader={({ section: { title } }) => (
            <Text style={styles.sectionHeader}>{title}</Text>
          )}
          renderItem={({ item }) => (
            <NotificationItem
              notification={item}
              onPress={() => markAsRead(item.id)}
            />
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },
  markAllRead: {
    ...Typography.bodySmall,
    color: Colors.primary,
  },
  sectionHeader: {
    ...Typography.h4,
    color: Colors.textSecondary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    backgroundColor: Colors.surfaceSecondary,
  },
});
