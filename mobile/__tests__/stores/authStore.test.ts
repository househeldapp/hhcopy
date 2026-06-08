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
  useAuthStore.setState({ isAuthenticated: false, loading: true, user: null, error: null });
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
});
