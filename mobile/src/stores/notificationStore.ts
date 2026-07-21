import { create } from 'zustand';
import { captureException } from '../services/telemetry';
import { AppNotification } from '../types';
import * as notificationsApi from '../services/notifications';

const SYNC_TAGS = { area: 'background-sync', store: 'notificationStore' } as const;

interface NotificationState {
  notifications: AppNotification[];
  unreadCount: number;
  viewMode: 'time' | 'type';
  collapsedGroups: Record<string, boolean>;
  loading: boolean;
  // D3 (recon Class 4): first-successful-load marker + load-failure state,
  // so screens can distinguish fetching / loaded-empty / failed.
  loaded: boolean;
  error: string | null;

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
  loaded: false,
  error: null,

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
      captureException(err, { level: 'warning', tags: SYNC_TAGS });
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
      captureException(err, { level: 'warning', tags: SYNC_TAGS });
    }
  },

  loadFromApi: async profileId => {
    set({ loading: true, error: null });
    try {
      const notifications = await notificationsApi.listNotifications(profileId);
      set({
        notifications,
        unreadCount: notifications.filter(n => !n.isRead).length,
        loading: false,
        loaded: true,
      });
    } catch (err) {
      captureException(err, { level: 'warning', tags: SYNC_TAGS });
      set({ loading: false, error: "Couldn't load notifications." });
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
