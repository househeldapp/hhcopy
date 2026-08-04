/**
 * T-1 Phase B (Mobile P1) — authStore.
 *
 * The session orchestrator: login/register (load profiles + set authed, or
 * surface error + rethrow), logout (clear profile + state), and
 * checkStoredAuth (no token → unauth; token + me() ok → authed; me() fails →
 * unauth, not a crash). 0% covered. The auth *service* is mocked; the real
 * profileStore is asserted as the integration target.
 */
jest.mock('../../src/services/auth', () => {
  const actual = jest.requireActual('../../src/services/auth');
  return {
    __esModule: true,
    ...actual,
    login: jest.fn(),
    register: jest.fn(),
    logout: jest.fn(() => Promise.resolve()),
    me: jest.fn(),
  };
});

import * as SecureStore from 'expo-secure-store';
import * as Sentry from '@sentry/react-native';

import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';
import * as auth from '../../src/services/auth';
import { ACCESS_TOKEN_KEY } from '../../src/services/api';

const apiUser = {
  id: 'u1',
  email: 'p@example.com',
  household: {
    id: 'h1',
    name: 'Home',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    onboarding_completed_at: null,
    profiles: [
      {
        id: 'ap1',
        household: 'h1',
        name: 'Parent',
        avatar_url: '',
        avatar_color: '#fff',
        role: 'admin',
        date_of_birth: null,
        coppa_consent_given: false,
        coppa_consent_date: null,
        total_xp: 0,
        current_level: 1,
        points_balance: 0,
        allowance_amount: 0,
        notifications_enabled: true,
        has_seen_notification_prompt: false,
        has_pin_set: false,
        is_admin: true,
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
      },
    ],
  },
};

const getItem = SecureStore.getItemAsync as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({
    isAuthenticated: false,
    loading: true,
    user: null,
    error: null,
    hydrationStartedAt: null,
  });
  useProfileStore.setState({ profiles: [], activeProfile: null, household: null });
  getItem.mockResolvedValue(null);
});

describe('authStore — login', () => {
  it('on success sets authenticated, stores the user, and loads profiles', async () => {
    (auth.login as jest.Mock).mockResolvedValue({ access: 'a', refresh: 'r', user: apiUser });
    await useAuthStore.getState().login('p@example.com', 'pw');
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.user).toEqual(apiUser);
    expect(state.loading).toBe(false);
    expect(useProfileStore.getState().profiles).toHaveLength(1);
  });

  it('on failure records the error, stays unauthenticated, and rethrows', async () => {
    (auth.login as jest.Mock).mockRejectedValue(new Error('Invalid credentials'));
    await expect(useAuthStore.getState().login('p@example.com', 'bad')).rejects.toThrow(
      'Invalid credentials'
    );
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.user).toBeNull();
    expect(state.error).toBe('Invalid credentials');
  });
});

describe('authStore — register', () => {
  it('on success authenticates and loads profiles', async () => {
    (auth.register as jest.Mock).mockResolvedValue({ user: apiUser });
    await useAuthStore.getState().register({
      email: 'p@example.com',
      password: 'pw',
      householdName: 'Home',
      masterPin: '1234',
      adminProfileName: 'Parent',
    });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useProfileStore.getState().profiles).toHaveLength(1);
  });
});

describe('authStore — logout', () => {
  it('clears auth state and the active profile', async () => {
    useAuthStore.setState({ isAuthenticated: true, user: apiUser as never });
    useProfileStore.setState({ activeProfile: { id: 'x' } as never });
    await useAuthStore.getState().logout();
    expect(auth.logout).toHaveBeenCalled();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useProfileStore.getState().activeProfile).toBeNull();
  });
});

describe('authStore — checkStoredAuth', () => {
  it('with no stored token leaves the session unauthenticated', async () => {
    getItem.mockResolvedValue(null);
    await useAuthStore.getState().checkStoredAuth();
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.loading).toBe(false);
    expect(auth.me).not.toHaveBeenCalled();
  });

  it('with a stored token + me() success authenticates and loads profiles', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === ACCESS_TOKEN_KEY ? 'tok' : null)
    );
    (auth.me as jest.Mock).mockResolvedValue(apiUser);
    await useAuthStore.getState().checkStoredAuth();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useProfileStore.getState().profiles).toHaveLength(1);
  });

  it('with a stored token but me() failing falls back to unauthenticated (no crash)', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === ACCESS_TOKEN_KEY ? 'tok' : null)
    );
    (auth.me as jest.Mock).mockRejectedValue(new Error('500'));
    await useAuthStore.getState().checkStoredAuth();
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.loading).toBe(false);
  });

  it('does not escape a SecureStore read failure to the caller (fire-and-forget safe)', async () => {
    getItem.mockRejectedValue(new Error('keychain unavailable'));
    await expect(useAuthStore.getState().checkStoredAuth()).resolves.toBeUndefined();
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.loading).toBe(false);
  });
});

// PERF-COLDSTART: the root layout and `/` both hydrate on mount and land in
// the same commit on a cold start, which cost TWO concurrent /auth/me calls.
// Coalescing is opt-in precisely because post-mutation refreshes must not get
// it — see the staleness test below.
describe('authStore — checkStoredAuth coalescing', () => {
  beforeEach(() => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === ACCESS_TOKEN_KEY ? 'tok' : null)
    );
  });

  it('collapses concurrent coalesce:true callers into ONE /auth/me', async () => {
    (auth.me as jest.Mock).mockResolvedValue(apiUser);

    await Promise.all([
      useAuthStore.getState().checkStoredAuth({ coalesce: true }),
      useAuthStore.getState().checkStoredAuth({ coalesce: true }),
    ]);

    expect(auth.me).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('still fetches for a coalesce:true call made AFTER the first settled', async () => {
    (auth.me as jest.Mock).mockResolvedValue(apiUser);

    await useAuthStore.getState().checkStoredAuth({ coalesce: true });
    await useAuthStore.getState().checkStoredAuth({ coalesce: true });

    expect(auth.me).toHaveBeenCalledTimes(2);
  });

  it('never coalesces a plain call onto an in-flight one (symmetric-refresh invariant)', async () => {
    // refreshProfilesFromServer() runs right after a points-moving mutation and
    // MUST see post-mutation data. If it piggybacked on a hydration that
    // started BEFORE the mutation it would read stale balances — the exact bug
    // the symmetric-refresh fix closed. So: one in-flight coalescing call, one
    // plain call alongside it, and the plain one must issue its own request.
    let releaseFirst: (u: unknown) => void = () => {};
    (auth.me as jest.Mock).mockImplementationOnce(
      () => new Promise(resolve => (releaseFirst = resolve))
    );
    (auth.me as jest.Mock).mockResolvedValue(apiUser);

    const hydrating = useAuthStore.getState().checkStoredAuth({ coalesce: true });
    const postMutation = useAuthStore.getState().checkStoredAuth();

    await postMutation;
    expect(auth.me).toHaveBeenCalledTimes(2);

    releaseFirst(apiUser);
    await hydrating;
  });

  it('stamps hydrationStartedAt so the launch screen times the WORK, not its own mount', async () => {
    (auth.me as jest.Mock).mockResolvedValue(apiUser);
    const before = Date.now();

    await useAuthStore.getState().checkStoredAuth({ coalesce: true });

    const stamped = useAuthStore.getState().hydrationStartedAt;
    expect(stamped).not.toBeNull();
    expect(stamped as number).toBeGreaterThanOrEqual(before);
  });

  it('brackets the hydration with start/finish breadcrumbs carrying the duration', async () => {
    (auth.me as jest.Mock).mockResolvedValue(apiUser);

    await useAuthStore.getState().checkStoredAuth({ coalesce: true });

    const messages = (Sentry.addBreadcrumb as jest.Mock).mock.calls.map(
      c => (c[0] as { message?: string }).message
    );
    expect(messages).toContain('session hydration started');
    expect(messages).toContain('session hydration finished');
    const finished = (Sentry.addBreadcrumb as jest.Mock).mock.calls.find(
      c => (c[0] as { message?: string }).message === 'session hydration finished'
    );
    expect((finished?.[0] as { data?: { outcome?: string } }).data?.outcome).toBe('authenticated');
    expect(
      (finished?.[0] as { data?: { duration_ms?: number } }).data?.duration_ms
    ).toBeGreaterThanOrEqual(0);
  });

  it('releases the in-flight slot after a failed hydration so the next call retries', async () => {
    (auth.me as jest.Mock).mockRejectedValueOnce(new Error('network'));
    await useAuthStore.getState().checkStoredAuth({ coalesce: true });
    expect(useAuthStore.getState().isAuthenticated).toBe(false);

    (auth.me as jest.Mock).mockResolvedValue(apiUser);
    await useAuthStore.getState().checkStoredAuth({ coalesce: true });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(auth.me).toHaveBeenCalledTimes(2);
  });
});
