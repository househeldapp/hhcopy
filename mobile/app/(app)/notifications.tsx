import React, { useMemo, useCallback, useState } from 'react';
import {
  View,
  Pressable,
  SectionList,
  LayoutAnimation,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useNotificationStore, useProfileStore } from '../../src/stores';
import {
  Button,
  Chip,
  EmptyState,
  ScreenHero,
  SegmentedToggle,
  Text,
  Toast,
} from '../../src/components/ui';
import { Colors, Spacing, BorderRadius } from '../../src/constants';
import { NotificationItem } from '../../src/components/notifications/NotificationItem';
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
      'chore_request_received',
      'chore_request_accepted',
      'chore_request_declined',
      'chore_request_assigned',
      'on_request_reminder',
      'chore_overdue',
    ],
  },
  {
    key: 'rewards',
    title: 'Reward Updates',
    icon: 'gift',
    types: ['reward_pending_approval', 'reward_approved', 'reward_denied', 'reward_due'],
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
    types: ['allowance_paid', 'allowance_declined'],
  },
  {
    key: 'other',
    title: 'Custom Alerts',
    icon: 'ellipsis-horizontal-circle',
    types: ['daily_overview', 'custom_alert', 'trial_ending'],
  },
];
// Types outside every group above (e.g. a future backend addition the client
// hasn't learned) still render in the By Time view — NotificationItem falls
// back to DEFAULT_ICON — they just don't get a By Type bucket until mapped.

// Backend persists data keys in snake_case (Notification.data passes JSON
// through unchanged — DRF does not transform JSONField contents). All
// reads here use snake_case to match.
function getNotificationRoute(notification: AppNotification): string | null {
  const data = notification.data as Record<string, unknown>;
  const choreInstanceId = data.chore_instance_id;
  const choreId = data.chore_id;
  // Back from chore detail retraces history (Tabs backBehavior="fullHistory")
  // — the old ?from=/(app)/notifications compensation is retired.
  switch (notification.type) {
    case 'chore_approved':
    case 'chore_rejected':
    case 'chore_assigned':
      return choreInstanceId ? `/(app)/chores/${choreInstanceId}` : '/(app)/chores';
    case 'chore_pending':
      return '/(admin)/approvals';
    case 'chore_request_received':
      return '/(admin)/requests';
    case 'chore_request_accepted':
    case 'chore_request_declined':
      return '/(app)/chores';
    case 'chore_request_assigned':
      return choreInstanceId ? `/(app)/chores/${choreInstanceId}` : '/(app)/chores';
    case 'on_request_reminder':
      return choreId ? `/(admin)/chores/${choreId}` : '/(admin)/chores';
    case 'badge_earned':
      return '/(app)/profile/badges';
    case 'level_up':
      return '/(app)/profile';
    case 'reward_pending_approval':
      // Lands on Approvals → Rewards tab. The tab-selector state lives on
      // the screen itself; default lands on Chores tab and the user
      // switches. A `?tab=rewards` deep-link param would be cleaner if
      // approvals/index.tsx grows to honor it.
      return '/(admin)/approvals';
    case 'reward_approved':
    case 'reward_denied':
      return '/(app)/rewards';
    case 'allowance_paid':
    case 'allowance_declined':
      return '/(admin)/allowance';
    case 'daily_overview':
      return '/(app)/';
    case 'custom_alert':
    default:
      // Null route is intentional: custom alerts and unknown future types
      // mark themselves read on tap but never navigate. handleNotificationPress
      // handles this — see the early `if (!route) return` guard.
      return null;
  }
}

export default function Notifications() {
  const router = useRouter();
  const notifications = useNotificationStore(s => s.notifications);
  const unreadCount = useNotificationStore(s => s.unreadCount);
  const markAsRead = useNotificationStore(s => s.markAsRead);
  const markAllRead = useNotificationStore(s => s.markAllRead);
  const loaded = useNotificationStore(s => s.loaded);
  const loadError = useNotificationStore(s => s.error);
  const viewMode = useNotificationStore(s => s.viewMode);
  const setViewMode = useNotificationStore(s => s.setViewMode);
  const collapsedGroups = useNotificationStore(s => s.collapsedGroups);
  const toggleGroupCollapsed = useNotificationStore(s => s.toggleGroupCollapsed);
  const activeProfile = useProfileStore(s => s.activeProfile);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  // QA-9 #4: reload on every focus (not just mount) so the bell badge's
  // unread count is fresh when returning to this screen — mirrors Home.
  useFocusEffect(
    useCallback(() => {
      if (activeProfile?.id) {
        useNotificationStore.getState().loadFromApi(activeProfile.id);
      }
    }, [activeProfile?.id])
  );

  const handleNotificationPress = useCallback(
    (notification: AppNotification) => {
      markAsRead(notification.id);
      const route = getNotificationRoute(notification);
      if (!route) return;
      if (route.startsWith('/(admin)') && activeProfile?.role !== 'admin') {
        setToastMessage('Switch to a parent profile to view this');
        setToastVisible(true);
        return;
      }
      router.push(route as Href);
    },
    [markAsRead, activeProfile?.role, router]
  );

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
      <ScreenHero
        title="Notifications"
        trailing={
          unreadCount > 0 ? (
            <Button
              title="Mark all read"
              variant="ghost"
              onPress={() => markAllRead(activeProfile?.id)}
            />
          ) : null
        }
      />

      {/* View mode toggle */}
      <View style={styles.chipRow}>
        <SegmentedToggle<ViewMode>
          options={[
            { value: 'time', label: 'By Time' },
            { value: 'type', label: 'By Type' },
          ]}
          value={viewMode}
          onChange={setViewMode}
          size="sm"
          // Without this, the size="sm" track shrinks to its intrinsic
          // content width and the "By Time" label clips to "By Ti…"
          // inside the narrower-than-content cells.
          fullWidth
        />
      </View>

      {/* Content — the MyChores gate (D3): a definitive empty state only
          renders once the first load has actually completed; a failed load
          shows an error with retry instead of a cheerful empty. Spinner is
          never-loaded only — focus refetches revalidate silently behind the
          cached list (stale-while-revalidate). */}
      {loadError && notifications.length === 0 ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Something went wrong"
          message={loadError}
          actionLabel="Try Again"
          onAction={() => {
            if (activeProfile?.id) {
              useNotificationStore.getState().loadFromApi(activeProfile.id);
            }
          }}
        />
      ) : !loaded && notifications.length === 0 ? (
        <View style={styles.loadingPlaceholder}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : notifications.length === 0 ? (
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
            <View style={styles.sectionHeaderWrap}>
              <Text variant="h4" color={Colors.textSecondary}>
                {title}
              </Text>
            </View>
          )}
          renderItem={({ item }) => (
            <NotificationItem notification={item} onPress={() => handleNotificationPress(item)} />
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
              <Pressable
                style={styles.typeGroupHeader}
                onPress={() => handleToggleGroup(s.key)}
                accessibilityRole="button"
                accessibilityState={{ expanded: isExpanded }}
              >
                <Ionicons
                  name={s.icon as React.ComponentProps<typeof Ionicons>['name']}
                  size={20}
                  color={Colors.primary}
                />
                <Text variant="h4" style={styles.typeGroupTitle}>
                  {s.title}
                </Text>
                <Text variant="caption" color={Colors.textSecondary}>
                  {s.count}
                </Text>
                {s.unread > 0 && <Chip variant="primary" size="sm" label={String(s.unread)} />}
                <Ionicons
                  name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                  size={18}
                  color={Colors.textTertiary}
                />
              </Pressable>
            );
          }}
          renderItem={({ item }) => (
            <NotificationItem notification={item} onPress={() => handleNotificationPress(item)} />
          )}
          stickySectionHeadersEnabled={false}
        />
      )}

      <TutorialPopup tutorialId="notification_center" />
      <Toast
        message={toastMessage}
        type="info"
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingPlaceholder: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  chipRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  sectionHeaderWrap: {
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
    borderRadius: BorderRadius.sm,
  },
  typeGroupTitle: {
    flex: 1,
  },
});
