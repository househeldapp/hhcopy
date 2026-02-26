import { create } from 'zustand';
import { AppNotification } from '../types';
import { mockNotifications } from '../mocks';

interface NotificationState {
  notifications: AppNotification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllRead: () => void;
  loadMockData: () => void;
}

export const useNotificationStore = create<NotificationState>(set => ({
  notifications: [],
  unreadCount: 0,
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
}));
