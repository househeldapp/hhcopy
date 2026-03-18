import { create } from 'zustand';
import { AppNotification } from '../types';
import { mockNotifications } from '../mocks';

interface NotificationState {
  notifications: AppNotification[];
  unreadCount: number;
  viewMode: 'time' | 'type';
  collapsedGroups: Record<string, boolean>;
  markAsRead: (id: string) => void;
  markAllRead: () => void;
  loadMockData: () => void;
  addNotification: (notification: AppNotification) => void;
  setViewMode: (mode: 'time' | 'type') => void;
  toggleGroupCollapsed: (group: string) => void;
}

export const useNotificationStore = create<NotificationState>(set => ({
  notifications: [],
  unreadCount: 0,
  viewMode: 'time',
  collapsedGroups: {},
  markAsRead: id =>
    set(state => {
      const notifications = state.notifications.map(n =>
        n.id === id ? { ...n, isRead: true } : n
      );
      return { notifications, unreadCount: notifications.filter(n => !n.isRead).length };
    }),
  markAllRead: () =>
    set(state => ({
      notifications: state.notifications.map(n => ({ ...n, isRead: true })),
      unreadCount: 0,
    })),
  loadMockData: () => {
    const notifications = mockNotifications as AppNotification[];
    set({ notifications, unreadCount: notifications.filter(n => !n.isRead).length });
  },
  addNotification: (notification) =>
    set(state => {
      const notifications = [notification, ...state.notifications];
      return { notifications, unreadCount: notifications.filter(n => !n.isRead).length };
    }),
  setViewMode: (mode) => set({ viewMode: mode }),
  toggleGroupCollapsed: (group) =>
    set(state => ({
      collapsedGroups: {
        ...state.collapsedGroups,
        [group]: !state.collapsedGroups[group],
      },
    })),
}));
