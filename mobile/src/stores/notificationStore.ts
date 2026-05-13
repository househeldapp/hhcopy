import { create } from 'zustand';
import * as Sentry from '@sentry/react-native';
import { AppNotification } from '../types';
import * as notificationsApi from '../services/notifications';

const SYNC_TAGS = { area: 'background-sync', store: 'notificationStore' } as const;

interface NotificationState {
  notifications: AppNotification[];
  unreadCount: number;
  viewMode: 'time' | 'type';
  collapsedGroups: Record<string, boolean>;
  loading: boolean;

  markAsRead: (id: string) => Promise<void>;
  markAllRead: (profileId?: string) => Promise<void>;
  loadFromApi: (profileId: string) => Promise<void>;
  addNotification: (notification: AppNotification) => void;
  setViewMode: (mode: 'time' | 'type') => void;
  toggleGroupCollapsed: (group: string) => void;
}

export const useNotificationStore = create<NotificationState>(set => ({
  notifications: [],
  unreadCount: 0,
  viewMode: 'time',
  collapsedGroups: {},
  loading: false,

  markAsRead: async id => {
    // Optimistic update
    set(state => {
      const notifications = state.notifications.map(n =>
        n.id === id ? { ...n, isRead: true } : n
      );
      return { notifications, unreadCount: notifications.filter(n => !n.isRead).length };
    });
    try {
      await notificationsApi.markRead(id);
    } catch (err) {
      Sentry.captureException(err, { level: 'warning', tags: SYNC_TAGS });
    }
  },

  markAllRead: async profileId => {
    set(state => ({
      notifications: state.notifications.map(n => ({ ...n, isRead: true })),
      unreadCount: 0,
    }));
    try {
      await notificationsApi.markAllRead(profileId);
    } catch (err) {
      Sentry.captureException(err, { level: 'warning', tags: SYNC_TAGS });
    }
  },

  loadFromApi: async profileId => {
    set({ loading: true });
    try {
      const notifications = await notificationsApi.listNotifications(profileId);
      set({
        notifications,
        unreadCount: notifications.filter(n => !n.isRead).length,
        loading: false,
      });
    } catch (err) {
      Sentry.captureException(err, { level: 'warning', tags: SYNC_TAGS });
      set({ loading: false });
    }
  },

  addNotification: notification =>
    set(state => {
      const notifications = [notification, ...state.notifications];
      return { notifications, unreadCount: notifications.filter(n => !n.isRead).length };
    }),

  setViewMode: mode => set({ viewMode: mode }),

  toggleGroupCollapsed: group =>
    set(state => ({
      collapsedGroups: {
        ...state.collapsedGroups,
        [group]: !state.collapsedGroups[group],
      },
    })),
}));

// Expose current state accessor for imperative uses
export const getNotificationStoreState = () => useNotificationStore.getState();
