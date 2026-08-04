import { create } from 'zustand';
import { captureException } from '../services/telemetry';
import * as auth from '../services/auth';
import { ensureFreshAccessToken } from '../services/api';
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
  /**
   * Hydrate the session from stored tokens (/auth/me → profiles).
   *
   * `coalesce: true` piggybacks on an already-in-flight hydration instead of
   * firing a second /auth/me. It is ONLY for mount-time hydration (the root
   * layout and `/` both hydrate on cold start). Post-action refreshes MUST
   * omit it — see refreshProfilesFromServer: those need data from AFTER their
   * mutation, and joining a call that started BEFORE it would silently
   * resurrect the stale-balance bug the symmetric-refresh fix closed.
   */
  checkStoredAuth: (opts?: { coalesce?: boolean }) => Promise<void>;
}

// Set while a coalescing hydration is in flight; concurrent coalescing callers
// await this instead of issuing their own /auth/me. Module scope is correct —
// one store instance per app.
let inFlightHydration: Promise<void> | null = null;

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

  checkStoredAuth: async opts => {
    // The whole body is failure-tolerant (never rejects), which is what makes
    // the shared promise below safe to hand to multiple awaiting callers.
    const hydrate = async (): Promise<void> => {
      set({ loading: true });
      try {
        // ensureFreshAccessToken rotates an already-expired token BEFORE the
        // /auth/me call, so the common "launched after 15+ min idle" path is
        // refresh → me instead of me → 401 → refresh → me. A null here means
        // there is no usable credential at all, so skip /auth/me entirely
        // rather than send a request we know will 401.
        const token = await ensureFreshAccessToken();
        if (!token) {
          set({ isAuthenticated: false, loading: false, user: null });
          return;
        }
        const user = await auth.me();
        useProfileStore.getState().loadFromApiUser(user);
        set({ isAuthenticated: true, user, loading: false });
        void auth.reportTimezone();
      } catch (err) {
        // Also covers a SecureStore read failure, which previously escaped to
        // the (fire-and-forget) caller as an unhandled rejection. Failing
        // closed to unauthenticated is the safe direction: the stored tokens
        // are untouched, so the next launch reconciles.
        captureException(err, {
          level: 'warning',
          tags: { area: 'background-sync', store: 'authStore' },
        });
        set({ isAuthenticated: false, loading: false, user: null });
      }
    };

    if (!opts?.coalesce) return hydrate();
    if (inFlightHydration) return inFlightHydration;
    const run = hydrate();
    inFlightHydration = run;
    try {
      await run;
    } finally {
      inFlightHydration = null;
    }
  },
}));
