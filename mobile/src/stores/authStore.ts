import { create } from 'zustand';
import { addBreadcrumb, captureException } from '../services/telemetry';
import * as auth from '../services/auth';
import { ensureFreshAccessToken, isTransientNetworkError } from '../services/api';
import { setActingProfile } from '../services/actingProfile';
import * as subscriptions from '../services/subscriptions';
import type { ApiUser } from '../services/auth';
import { useProfileStore } from './profileStore';
import { useEntitlementStore } from './entitlementStore';

interface AuthState {
  isAuthenticated: boolean;
  loading: boolean;
  user: ApiUser | null;
  error: string | null;
  /**
   * Epoch ms when the current hydration began, so a launch screen can time its
   * progressive disclosure against the WORK rather than against its own mount.
   * `/` mounts up to a font-gate later than hydration starts, so a mount-based
   * timer measured the wrong window and fired its notice early.
   */
  hydrationStartedAt: number | null;
  /**
   * True when the last hydration failed with NO server participating (offline /
   * timeout) while a stored credential existed — i.e. there IS a session, we
   * just couldn't confirm it. `/` holds a "no connection" frame in this state
   * instead of routing a logged-in user to the welcome screen ("Get Started"),
   * which starts a fresh signup draft on top of a perfectly good session.
   *
   * Only set when BOTH conditions hold. A definitive failure (any HTTP status,
   * including a real 401) and a launch with no stored token keep the previous
   * behavior exactly: unauthenticated → welcome.
   */
  hydrationOffline: boolean;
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
  /**
   * Abandon the offline hold — the escape CTA on `/`. Clearing the flag lets
   * `/` fall through to its existing welcome redirect, so the held screen can
   * never be a force-quit-only trap (same family as the forced-PIN modal trap).
   * Tokens are deliberately NOT cleared: walking out of the hold is not a
   * logout, and a later online launch should still sign the user straight in.
   */
  dismissOfflineHold: () => void;
}

// Set while a coalescing hydration is in flight; concurrent coalescing callers
// await this instead of issuing their own /auth/me. Module scope is correct —
// one store instance per app.
let inFlightHydration: Promise<void> | null = null;

/**
 * Seed the lapsed-banner flag from `/subscriptions/me/`.
 *
 * SubscriptionLapsedBanner's docstring has always claimed the flag is seeded
 * by "the subscriptionStore.load() pass on launch" — that pass was never
 * built, so before this the flag could only ever be set by a 402, i.e. AFTER
 * the user had already tried something and been refused. A lapsed household
 * now learns at launch instead of via a failed action.
 *
 * ★ Must never block or delay first paint. Three properties enforce that,
 * and all three are load-bearing:
 *   1. Every call site `void`s it — nothing awaits it, ever.
 *   2. Call sites sit AFTER the `set({ loading: false })` that releases the
 *      launch gate, so the routing decision on `/` is already made.
 *   3. It touches only `isEntitled`. It never writes `loading`,
 *      `isAuthenticated` or `hydrationOffline` — the three fields `/` and the
 *      root layout actually gate on.
 *
 * Failure is silent by design: a network blip must not invent a lapse and
 * throw up a banner. The flag simply stays as it was (null on a cold start,
 * which renders nothing). Only a definitive server answer moves it.
 */
async function seedEntitlement(): Promise<void> {
  try {
    const sub = await subscriptions.getMySubscription();
    if (sub.isEntitled) useEntitlementStore.getState().markEntitled();
    else useEntitlementStore.getState().setLapsed();
  } catch {
    // Intentionally swallowed — see the docstring. Not reported: an offline
    // launch is expected, and this is a nicety, not a gate.
  }
}

export const useAuthStore = create<AuthState>(set => ({
  isAuthenticated: false,
  loading: true,
  user: null,
  error: null,
  hydrationStartedAt: null,
  hydrationOffline: false,

  login: async (email, password) => {
    set({ loading: true, error: null });
    try {
      const resp = await auth.login(email, password);
      useProfileStore.getState().loadFromApiUser(resp.user);
      set({ isAuthenticated: true, user: resp.user, loading: false });
      void auth.reportTimezone();
      // Signing IN is the other half of the account-switch fix: logout resets
      // the flag to unknown, this re-establishes it for the household we just
      // entered. Fire-and-forget, after the set — see seedEntitlement.
      void seedEntitlement();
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
    setActingProfile(null);
    // ★ The entitlement flag is a module singleton that nothing else cleared,
    // so a 402 from the household we are leaving would otherwise follow us
    // into the next one and render the lapsed banner over a perfectly
    // entitled account. Reset to unknown, not to entitled — after a logout we
    // genuinely do not know, and unknown renders nothing.
    useEntitlementStore.getState().reset();
    set({ isAuthenticated: false, user: null, error: null });
  },

  checkStoredAuth: async opts => {
    // The whole body is failure-tolerant (never rejects), which is what makes
    // the shared promise below safe to hand to multiple awaiting callers.
    const hydrate = async (): Promise<void> => {
      const startedAt = Date.now();
      // Breadcrumbs bracket the whole hydration so a slow launch shows up as a
      // measured span in Sentry instead of being inferred. The refresh itself
      // already drops its own 'auth' breadcrumbs between these two, so the
      // trail distinguishes "slow rotation" from "slow /auth/me".
      addBreadcrumb({ category: 'auth', message: 'session hydration started', level: 'info' });
      // hydrationOffline is deliberately NOT cleared here: while the hold is up,
      // the recovery retries re-enter this function, and clearing on entry would
      // flash the held frame back to the launch loader on every attempt.
      set({ loading: true, hydrationStartedAt: startedAt });
      const finish = (outcome: 'authenticated' | 'unauthenticated' | 'failed' | 'offline') => {
        addBreadcrumb({
          category: 'auth',
          message: 'session hydration finished',
          level: 'info',
          data: { outcome, duration_ms: Date.now() - startedAt },
        });
      };
      // Captured outside the try so the catch can tell "we had a session we
      // couldn't confirm" (offline hold) from "we never had one" (welcome).
      // Non-null here is exactly the had-a-session case: ensureFreshAccessToken
      // returns null both when nothing is stored and when a refresh was
      // DEFINITIVELY rejected (which already cleared the pair).
      let credential: string | null = null;
      try {
        // ensureFreshAccessToken rotates an already-expired token BEFORE the
        // /auth/me call, so the common "launched after 15+ min idle" path is
        // refresh → me instead of me → 401 → refresh → me. A null here means
        // there is no usable credential at all, so skip /auth/me entirely
        // rather than send a request we know will 401.
        const token = await ensureFreshAccessToken();
        credential = token;
        if (!token) {
          set({ isAuthenticated: false, loading: false, user: null, hydrationOffline: false });
          finish('unauthenticated');
          return;
        }
        const user = await auth.me();
        useProfileStore.getState().loadFromApiUser(user);
        set({ isAuthenticated: true, user, loading: false, hydrationOffline: false });
        finish('authenticated');
        void auth.reportTimezone();
        // The launch-time seed. Deliberately placed here, after the set that
        // releases the launch gate and after finish() has stamped the span,
        // so it cannot appear in — or extend — the measured hydration.
        void seedEntitlement();
      } catch (err) {
        // TRANSIENT + we had a credential → HOLD. No server participated, so
        // nothing has told us this session is over; collapsing that into
        // "unauthenticated" is what showed a logged-in user the welcome screen
        // on an offline cold start. isAuthenticated is left untouched (false at
        // launch, true for a mid-session refresh that blipped) — the flag alone
        // drives the held frame on `/`, and recovery re-enters here.
        //
        // Not reported to Sentry: launching in a tunnel is an expected
        // condition, and every one of them would be noise. The breadcrumb pair
        // still records the span and its outcome.
        if (isTransientNetworkError(err) && credential) {
          addBreadcrumb({
            category: 'auth',
            message: 'session hydration offline — stored session held, not discarded',
            level: 'warning',
          });
          set({ loading: false, hydrationOffline: true });
          finish('offline');
          return;
        }
        // DEFINITIVE (any HTTP status, including a real 401) or unclassifiable
        // (e.g. a SecureStore read failure, which previously escaped to the
        // fire-and-forget caller as an unhandled rejection). Failing closed to
        // unauthenticated is the safe direction: the stored tokens are
        // untouched here either way, so the next launch reconciles.
        captureException(err, {
          level: 'warning',
          tags: { area: 'background-sync', store: 'authStore' },
        });
        set({ isAuthenticated: false, loading: false, user: null, hydrationOffline: false });
        finish('failed');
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

  dismissOfflineHold: () => set({ hydrationOffline: false }),
}));
