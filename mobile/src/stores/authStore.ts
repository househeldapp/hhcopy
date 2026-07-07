import { create } from 'zustand';
import { captureException } from '../services/telemetry';
import * as auth from '../services/auth';
import { getAccessToken } from '../services/api';
import type { ApiUser } from '../services/auth';
import { useProfileStore } from './profileStore';

interface AuthState {
  isAuthenticated: boolean;
  loading: boolean;
  user: ApiUser | null;
  error: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    email: string;
    password: string;
    householdName: string;
    masterPin: string;
    adminProfileName: string;
    adminDateOfBirth?: string;
    adminAvatarColor?: string;
    adminPin?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  checkStoredAuth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>(set => ({
  isAuthenticated: false,
  loading: true,
  user: null,
  error: null,

  login: async (email, password) => {
    set({ loading: true, error: null });
    try {
      const resp = await auth.login(email, password);
      useProfileStore.getState().loadFromApiUser(resp.user);
      set({ isAuthenticated: true, user: resp.user, loading: false });
      void auth.reportTimezone();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login failed';
      set({ error: message, loading: false, isAuthenticated: false, user: null });
      throw err;
    }
  },

  register: async payload => {
    set({ loading: true, error: null });
    try {
      const resp = await auth.register(payload);
      useProfileStore.getState().loadFromApiUser(resp.user);
      set({ isAuthenticated: true, user: resp.user, loading: false });
      void auth.reportTimezone();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Registration failed';
      set({ error: message, loading: false, isAuthenticated: false, user: null });
      throw err;
    }
  },

  logout: async () => {
    await auth.logout();
    useProfileStore.getState().clearActiveProfile();
    set({ isAuthenticated: false, user: null, error: null });
  },

  checkStoredAuth: async () => {
    set({ loading: true });
    const token = await getAccessToken();
    if (!token) {
      set({ isAuthenticated: false, loading: false, user: null });
      return;
    }
    try {
      const user = await auth.me();
      useProfileStore.getState().loadFromApiUser(user);
      set({ isAuthenticated: true, user, loading: false });
      void auth.reportTimezone();
    } catch (err) {
      captureException(err, {
        level: 'warning',
        tags: { area: 'background-sync', store: 'authStore' },
      });
      set({ isAuthenticated: false, loading: false, user: null });
    }
  },
}));
