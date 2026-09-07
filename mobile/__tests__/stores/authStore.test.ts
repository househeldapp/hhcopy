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

jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  getMySubscription: jest.fn(() => Promise.resolve({ isEntitled: true })),
}));

// ★ Assert on the telemetry choke-point, not on an SDK. @sentry/react-native
// is no longer a dependency (removed from the binary for the 3.1.1/1.3
// resubmission — see src/services/telemetry.ts), so the old
// jest.mock('@sentry/react-native') would throw. telemetry.ts has always been
// the only permitted import site, so this is the correct assertion level: it
// pins the breadcrumb CONTRACT the store emits, independent of any provider.
// The mock itself lives in jest.setup.ts — one source, app-wide.
import * as SecureStore from 'expo-secure-store';
import * as Telemetry from '../../src/services/telemetry';

import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';
import { useEntitlementStore } from '../../src/stores/entitlementStore';
import * as auth from '../../src/services/auth';
import * as subscriptions from '../../src/services/subscriptions';
import { ACCESS_TOKEN_KEY } from '../../src/services/api';

const getMySubscription = subscriptions.getMySubscription as jest.Mock;

/** Let the fire-and-forget seed's promise chain settle. */
const flush = () => new Promise(resolve => setImmediate(resolve));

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
    hydrationOffline: false,
  });
  useProfileStore.setState({ profiles: [], activeProfile: null, household: null });
  useEntitlementStore.setState({ isEntitled: null, lapsedDetail: null });
  getItem.mockResolvedValue(null);
  getMySubscription.mockResolvedValue({ isEntitled: true });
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

/**
 * ERROR_MESSAGE_SWEEP item 5 — the demo-household report.
 *
 * Symptom: the lapsed banner ("Subscribe to continue") showed while every
 * admin action still worked, and tapping it produced an already-subscribed
 * error. Diagnosis: the SERVER was right throughout — the demo household is
 * seeded ACTIVE, so approvals correctly succeed and checkout correctly 409s.
 * The client was wrong. `entitlementStore` is a module singleton that only a
 * 402 could set and only three subscription screens could clear, and
 * `logout` never touched it — so a 402 from one household outlived the
 * account switch and slandered the next one.
 */
describe('authStore — entitlement flag across an account switch', () => {
  it('an account switch clears a lapsed flag inherited from the previous household', async () => {
    // Household A is genuinely lapsed: a 402 fired and set the flag.
    useEntitlementStore.getState().setLapsed('Trial ended');
    expect(useEntitlementStore.getState().isEntitled).toBe(false);

    // Switch accounts: sign out of A, sign in to B (entitled).
    useAuthStore.setState({ isAuthenticated: true, user: apiUser as never });
    await useAuthStore.getState().logout();

    // ★ The moment that used to be wrong. Before the fix the flag was still
    // false here, so household B saw the banner the instant it rendered an
    // admin screen — before any request had been made on its behalf.
    expect(useEntitlementStore.getState().isEntitled).toBeNull();
    expect(useEntitlementStore.getState().lapsedDetail).toBeNull();

    (auth.login as jest.Mock).mockResolvedValue({ access: 'a', refresh: 'r', user: apiUser });
    getMySubscription.mockResolvedValue({ isEntitled: true });
    await useAuthStore.getState().login('b@example.com', 'pw');
    await flush();

    expect(useEntitlementStore.getState().isEntitled).toBe(true);
  });

  it('logout resets to unknown, not to entitled', async () => {
    // Resetting to `true` would be worse than the bug: a genuinely lapsed
    // household would be silently granted the entitled look until its first
    // 402. null renders nothing, which is the honest state after a logout.
    useEntitlementStore.getState().markEntitled();
    await useAuthStore.getState().logout();
    expect(useEntitlementStore.getState().isEntitled).toBeNull();
  });

  it('seeds the flag at launch from /subscriptions/me/ — a lapsed household learns before it acts', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === ACCESS_TOKEN_KEY ? 'tok' : null)
    );
    (auth.me as jest.Mock).mockResolvedValue(apiUser);
    getMySubscription.mockResolvedValue({ isEntitled: false });

    await useAuthStore.getState().checkStoredAuth();
    await flush();

    expect(getMySubscription).toHaveBeenCalled();
    expect(useEntitlementStore.getState().isEntitled).toBe(false);
  });

  it('★ the seed never blocks first paint: hydration resolves with the fetch still pending', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === ACCESS_TOKEN_KEY ? 'tok' : null)
    );
    (auth.me as jest.Mock).mockResolvedValue(apiUser);
    // A seed that never settles. If anything awaited it, this test would hang.
    let settled = false;
    getMySubscription.mockImplementation(() => new Promise(() => {}));

    await useAuthStore.getState().checkStoredAuth();
    settled = true;

    // The launch gate is released and the routing decision on `/` is made,
    // while the seed is still in flight.
    expect(settled).toBe(true);
    expect(useAuthStore.getState().loading).toBe(false);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    // Untouched: the seed must never move the fields `/` gates on.
    expect(useAuthStore.getState().hydrationOffline).toBe(false);
    expect(useEntitlementStore.getState().isEntitled).toBeNull();
  });

  it('a failed seed invents nothing — no banner from a network blip', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === ACCESS_TOKEN_KEY ? 'tok' : null)
    );
    (auth.me as jest.Mock).mockResolvedValue(apiUser);
    getMySubscription.mockRejectedValue(new Error('Network Error'));

    await expect(useAuthStore.getState().checkStoredAuth()).resolves.toBeUndefined();
    await flush();

    expect(useEntitlementStore.getState().isEntitled).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('register does NOT seed — a brand-new household has no subscription yet', async () => {
    // Seeding here would set isEntitled:false for the whole signup flow and
    // prime the banner to appear the moment the user reaches admin after
    // paying but before the webhook lands.
    (auth.register as jest.Mock).mockResolvedValue({ user: apiUser });
    await useAuthStore.getState().register({
      email: 'p@example.com',
      password: 'pw',
      householdName: 'Home',
      masterPin: '1234',
      adminProfileName: 'Parent',
    });
    await flush();

    expect(getMySubscription).not.toHaveBeenCalled();
    expect(useEntitlementStore.getState().isEntitled).toBeNull();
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

    const messages = (Telemetry.addBreadcrumb as jest.Mock).mock.calls.map(
      c => (c[0] as { message?: string }).message
    );
    expect(messages).toContain('session hydration started');
    expect(messages).toContain('session hydration finished');
    const finished = (Telemetry.addBreadcrumb as jest.Mock).mock.calls.find(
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

// OFFLINE HOLD. hydrate() used to have ONE failure bucket, so "no server
// answered" and "the server said no" both became unauthenticated → `/` routed a
// logged-in user to the welcome screen ("Get Started", which opens a fresh
// signup draft). The split below is the fix: TRANSIENT (an axios error with no
// response) + a stored credential = we HAVE a session we couldn't confirm →
// hold. Everything else keeps the previous behavior exactly.
//
// The token must survive every one of these paths — that is D1, and it is what
// makes the hold recoverable at all.
describe('authStore — checkStoredAuth offline hold', () => {
  const deleteItem = SecureStore.deleteItemAsync as jest.Mock;
  const storedToken = () =>
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === ACCESS_TOKEN_KEY ? 'tok' : null)
    );
  /** An axios error with NO response — airplane mode, DNS failure, timeout. */
  const networkError = () => ({ isAxiosError: true, message: 'Network Error' });

  it('holds (does NOT route to welcome) when the network fails and a token is stored', async () => {
    storedToken();
    (auth.me as jest.Mock).mockRejectedValue(networkError());

    await useAuthStore.getState().checkStoredAuth();

    const state = useAuthStore.getState();
    expect(state.hydrationOffline).toBe(true);
    expect(state.loading).toBe(false);
    // Not authenticated (we never confirmed), but not routed out either — the
    // flag is what `/` holds on.
    expect(state.isAuthenticated).toBe(false);
    // D1: the session is kept, not discarded.
    expect(deleteItem).not.toHaveBeenCalled();
  });

  it('does not report an offline launch to Sentry (a tunnel is not an error)', async () => {
    storedToken();
    (auth.me as jest.Mock).mockRejectedValue(networkError());

    await useAuthStore.getState().checkStoredAuth();

    expect(Telemetry.captureException).not.toHaveBeenCalled();
    const messages = (Telemetry.addBreadcrumb as jest.Mock).mock.calls.map(
      c => (c[0] as { message?: string }).message
    );
    expect(messages).toContain('session hydration offline — stored session held, not discarded');
    const finished = (Telemetry.addBreadcrumb as jest.Mock).mock.calls.find(
      c => (c[0] as { message?: string }).message === 'session hydration finished'
    );
    expect((finished?.[0] as { data?: { outcome?: string } }).data?.outcome).toBe('offline');
  });

  it('does NOT hold when the network fails with no token stored (welcome, unchanged)', async () => {
    getItem.mockResolvedValue(null);
    (auth.me as jest.Mock).mockRejectedValue(networkError());

    await useAuthStore.getState().checkStoredAuth();

    const state = useAuthStore.getState();
    expect(state.hydrationOffline).toBe(false);
    expect(state.isAuthenticated).toBe(false);
    expect(state.loading).toBe(false);
    // No credential → no request was even attempted.
    expect(auth.me).not.toHaveBeenCalled();
  });

  it('does NOT hold on a definitive 401 — the server answered (D1 intact)', async () => {
    storedToken();
    (auth.me as jest.Mock).mockRejectedValue({ isAxiosError: true, response: { status: 401 } });

    await useAuthStore.getState().checkStoredAuth();

    const state = useAuthStore.getState();
    expect(state.hydrationOffline).toBe(false);
    expect(state.isAuthenticated).toBe(false);
  });

  it('does NOT hold on a 5xx — our backend participated, so it is not "offline"', async () => {
    storedToken();
    (auth.me as jest.Mock).mockRejectedValue({ isAxiosError: true, response: { status: 503 } });

    await useAuthStore.getState().checkStoredAuth();

    expect(useAuthStore.getState().hydrationOffline).toBe(false);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('does NOT hold on a non-axios failure (a Keychain read is not a network verdict)', async () => {
    storedToken();
    (auth.me as jest.Mock).mockRejectedValue(new Error('500'));

    await useAuthStore.getState().checkStoredAuth();

    expect(useAuthStore.getState().hydrationOffline).toBe(false);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('clears the hold when a later attempt succeeds (recovery routes in normally)', async () => {
    storedToken();
    (auth.me as jest.Mock).mockRejectedValueOnce(networkError());
    await useAuthStore.getState().checkStoredAuth();
    expect(useAuthStore.getState().hydrationOffline).toBe(true);

    (auth.me as jest.Mock).mockResolvedValue(apiUser);
    await useAuthStore.getState().checkStoredAuth();

    const state = useAuthStore.getState();
    expect(state.hydrationOffline).toBe(false);
    expect(state.isAuthenticated).toBe(true);
    expect(useProfileStore.getState().household?.id).toBe('h1');
  });

  it('clears the hold when a later attempt gets a definitive verdict', async () => {
    storedToken();
    (auth.me as jest.Mock).mockRejectedValueOnce(networkError());
    await useAuthStore.getState().checkStoredAuth();
    expect(useAuthStore.getState().hydrationOffline).toBe(true);

    (auth.me as jest.Mock).mockRejectedValue({ isAxiosError: true, response: { status: 401 } });
    await useAuthStore.getState().checkStoredAuth();

    expect(useAuthStore.getState().hydrationOffline).toBe(false);
  });

  it('dismissOfflineHold releases the hold without clearing tokens', async () => {
    storedToken();
    (auth.me as jest.Mock).mockRejectedValue(networkError());
    await useAuthStore.getState().checkStoredAuth();
    expect(useAuthStore.getState().hydrationOffline).toBe(true);

    useAuthStore.getState().dismissOfflineHold();

    expect(useAuthStore.getState().hydrationOffline).toBe(false);
    // Walking out of the hold is not a logout.
    expect(deleteItem).not.toHaveBeenCalled();
  });
});
