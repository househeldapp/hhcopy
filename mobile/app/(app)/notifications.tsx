import React, { useMemo } from 'react';
import {
  View,
  Text,
  Pressable,
  SectionList,
  LayoutAnimation,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNotificationStore } from '../../src/stores';
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { NotificationItem } from '../../src/components/notifications/NotificationItem';
import { EmptyState } from '../../src/components/ui/EmptyState';
import { TutorialPopup } from '../../src/components/tutorial/TutorialPopup';
import type { AppNotification, NotificationType } from '../../src/types';

type ViewMode = 'time' | 'type';

// --- By Time grouping ---
function groupNotificationsByTime(notifications: AppNotification[]) {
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

// --- By Type grouping ---
interface TypeGroup {
  key: string;
  title: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  types: NotificationType[];
}

const TYPE_GROUPS: TypeGroup[] = [
  {
    key: 'chores',
    title: 'Chore Updates',
    icon: 'checkmark-done',
    types: [
      'chore_approved',
      'chore_rejected',
      'chore_assigned',
      'chore_pending',
      'chore_requested',
    ],
  },
  {
    key: 'rewards',
    title: 'Reward Updates',
    icon: 'gift',
    types: ['reward_approved', 'reward_denied'],
  },
  {
    key: 'achievements',
    title: 'Badges & Levels',
    icon: 'ribbon',
    types: ['badge_earned', 'level_up'],
  },
  {
    key: 'allowance',
    title: 'Allowance',
    icon: 'wallet',
    types: ['allowance_paid'],
  },
  {
    key: 'other',
    title: 'Custom Alerts',
    icon: 'ellipsis-horizontal-circle',
    types: ['daily_overview', 'custom_alert'],
  },
];

export default function Notifications() {
  const notifications = useNotificationStore(s => s.notifications);
  const unreadCount = useNotificationStore(s => s.unreadCount);
  const markAsRead = useNotificationStore(s => s.markAsRead);
  const markAllRead = useNotificationStore(s => s.markAllRead);
  const viewMode = useNotificationStore(s => s.viewMode);
  const setViewMode = useNotificationStore(s => s.setViewMode);
  const collapsedGroups = useNotificationStore(s => s.collapsedGroups);
  const toggleGroupCollapsed = useNotificationStore(s => s.toggleGroupCollapsed);

  const sections = useMemo(() => groupNotificationsByTime(notifications), [notifications]);

  const typeGroups = useMemo(() => {
    return TYPE_GROUPS.map(group => {
      const items = notifications.filter(n => group.types.includes(n.type));
      const unread = items.filter(n => !n.isRead).length;
      return { ...group, items, unread, count: items.length };
    }).filter(g => g.count > 0);
  }, [notifications]);

  const handleToggleGroup = (key: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    toggleGroupCollapsed(key);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Notifications</Text>
        {unreadCount > 0 && (
          <Pressable onPress={markAllRead}>
            <Text style={styles.markAllRead}>Mark All Read</Text>
          </Pressable>
        )}
      </View>

      {/* View mode toggle */}
      <View style={styles.segmentedControl}>
        {(['time', 'type'] as ViewMode[]).map(mode => {
          const isActive = viewMode === mode;
          return (
            <Pressable
              key={mode}
              style={[styles.segment, isActive && styles.segmentActive]}
              onPress={() => setViewMode(mode)}
            >
              <Text style={[styles.segmentText, isActive && styles.segmentTextActive]}>
                {mode === 'time' ? 'By Time' : 'By Type'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Content */}
      {notifications.length === 0 ? (
        <EmptyState
          icon="notifications-off"
          title="All Caught Up!"
          message="No notifications right now"
        />
      ) : viewMode === 'time' ? (
        <SectionList
          sections={sections}
          keyExtractor={item => item.id}
          renderSectionHeader={({ section: { title } }) => (
            <Text style={styles.sectionHeader}>{title}</Text>
          )}
          renderItem={({ item }) => (
            <NotificationItem notification={item} onPress={() => markAsRead(item.id)} />
          )}
        />
      ) : (
        <SectionList
          sections={typeGroups.map(g => ({
            key: g.key,
            title: g.title,
            icon: g.icon,
            count: g.count,
            unread: g.unread,
            data: collapsedGroups[g.key] === true ? g.items : [],
          }))}
          keyExtractor={item => item.id}
          renderSectionHeader={({ section }) => {
            const s = section as typeof section & {
              icon: string;
              count: number;
              unread: number;
              key: string;
            };
            const isExpanded = collapsedGroups[s.key] === true;
            return (
              <Pressable style={styles.typeGroupHeader} onPress={() => handleToggleGroup(s.key)}>
                <Ionicons
                  name={s.icon as React.ComponentProps<typeof Ionicons>['name']}
                  size={20}
                  color={Colors.primary}
                />
                <Text style={styles.typeGroupTitle}>{s.title}</Text>
                <Text style={styles.typeGroupCount}>{s.count}</Text>
                {s.unread > 0 && (
                  <View style={styles.unreadBadge}>
                    <Text style={styles.unreadBadgeText}>{s.unread}</Text>
                  </View>
                )}
                <Ionicons
                  name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                  size={18}
                  color={Colors.textTertiary}
                />
              </Pressable>
            );
          }}
          renderItem={({ item }) => (
            <NotificationItem notification={item} onPress={() => markAsRead(item.id)} />
          )}
          stickySectionHeadersEnabled={false}
        />
      )}

      <TutorialPopup tutorialId="notification_center" />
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
  segmentedControl: {
    flexDirection: 'row',
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: BorderRadius.full,
    minHeight: 44,
  },
  segmentActive: {
    backgroundColor: Colors.primary,
  },
  segmentText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily.semiBold,
  },
  segmentTextActive: {
    color: Colors.white,
  },
  sectionHeader: {
    ...Typography.h4,
    color: Colors.textSecondary,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    backgroundColor: Colors.surfaceSecondary,
  },
  typeGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.surfaceSecondary,
    gap: Spacing.xs,
    minHeight: 44,
  },
  typeGroupTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
  },
  typeGroupCount: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  unreadBadge: {
    backgroundColor: Colors.primary,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  unreadBadgeText: {
    color: Colors.white,
    fontSize: 11,
    fontFamily: Typography.fontFamily.bold,
  },
});
