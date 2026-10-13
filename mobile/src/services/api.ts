import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { addBreadcrumb } from './telemetry';
import { clearAdminToken, getAdminToken } from './adminToken';
import { getActingProfile } from './actingProfile';
import { useAdminPinPromptStore } from '../stores/adminPinPromptStore';
import { useEntitlementStore } from '../stores/entitlementStore';
import { markAdminPinCancelled } from '../utils/adminPinCancelled';

// Sprint B B-0 fix: EXPO_PUBLIC_API_URL must win over the app.json
// `extra.apiUrl` fallback. The previous order silently re-routed
// production OTAs to whatever URL was baked into app.json at the time
// of the published bundle — even when EAS env vars on the
// `production` environment had been swapped to a new backend. The
// extra.apiUrl path is kept as a fallback for non-EAS bundles (bare
// Expo Go runs, local dev where the env var is unset).
const BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ??
  'http://localhost:8000';

export const ACCESS_TOKEN_KEY = 'hh_access_token';
export const REFRESH_TOKEN_KEY = 'hh_refresh_token';

// expo-secure-store is native-only. On web we fall back to localStorage.
// Note: web storage is NOT secure at rest — this is a dev-convenience only,
// production web clients should use httpOnly cookies via a reverse proxy.
const isWeb = Platform.OS === 'web';

async function storageSet(key: string, value: string): Promise<void> {
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function storageGet(key: string): Promise<string | null> {
  if (isWeb) {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function storageDelete(key: string): Promise<void> {
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function setTokens(access: string, refresh: string): Promise<void> {
  await storageSet(ACCESS_TOKEN_KEY, access);
  await storageSet(REFRESH_TOKEN_KEY, refresh);
}

export async function clearTokens(): Promise<void> {
  // A cleared token pair is a session boundary, so the clock-skew latch below
  // resets with it — a new session shouldn't inherit the previous one's
  // verdict about this device's clock.
  clockUnreliable = false;
  await storageDelete(ACCESS_TOKEN_KEY);
  await storageDelete(REFRESH_TOKEN_KEY);
}

export async function getAccessToken(): Promise<string | null> {
  return storageGet(ACCESS_TOKEN_KEY);
}

export async function getRefreshToken(): Promise<string | null> {
  return storageGet(REFRESH_TOKEN_KEY);
}

// Custom per-request flag read by the 403 admin-token interceptor below.
// Declared as an axios config augmentation so call sites can pass it through
// the normal config argument with full typing.
declare module 'axios' {
  export interface AxiosRequestConfig {
    silentOnAdminRequired?: boolean;
  }
}

let refreshPromise: Promise<string | null> | null = null;

// Bounded so a hung refresh can't wedge every queued 401 retry behind the
// single-flight promise; generous enough for a Heroku dyno cold start.
const REFRESH_TIMEOUT_MS = 30_000;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const refresh = await getRefreshToken();
      if (!refresh) return null;
      const resp = await axios.post<{ access: string; refresh?: string }>(
        `${BASE_URL}/api/auth/refresh/`,
        { refresh },
        { timeout: REFRESH_TIMEOUT_MS }
      );
      const newAccess = resp.data.access;
      const newRefresh = resp.data.refresh ?? refresh;
      await setTokens(newAccess, newRefresh);
      addBreadcrumb({
        category: 'auth',
        message: 'access-token refresh succeeded',
        level: 'info',
      });
      return newAccess;
    } catch (err) {
      // Only a DEFINITIVE rejection from the refresh endpoint (401 — the
      // refresh token is invalid/blacklisted/expired) ends the session.
      // Network errors, timeouts, and 5xx keep the stored pair: a transient
      // blip must not wipe a valid session (the triggering request still
      // fails, retryably). Previously ANY failure here cleared both tokens,
      // which irrecoverably killed fresh-signup sessions mid-sync.
      //
      // This raw-axios call bypasses the api instance's breadcrumb
      // interceptor, so drop one explicitly — it was a Sentry blind spot.
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const definitive = status === 401;
      addBreadcrumb({
        category: 'auth',
        message: definitive
          ? 'access-token refresh rejected by server — session ended'
          : 'access-token refresh failed transiently — tokens kept',
        level: 'warning',
        data: { status_code: status ?? 0 },
      });
      if (definitive) {
        await clearTokens();
      }
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

/**
 * True when a request failed with NO server participation: an axios error
 * carrying no response at all (ERR_NETWORK / DNS failure / airplane mode) or a
 * client-side timeout (ECONNABORTED, which also has no response). Anything
 * carrying an HTTP status means the server answered and is NOT transient — a
 * 401 is a real verdict, and even a 5xx is a statement from our backend.
 *
 * Deliberately duck-typed on the error object rather than calling
 * `axios.isAxiosError`: `isAxiosError: true` is an own property axios sets on
 * every AxiosError (its own type guard checks exactly that), and the jest axios
 * mock stubs the module-level guard to `() => false`, which silently
 * misclassified real network errors as definitive. Same reason the forced-PIN
 * screens duck-type `error.response.status`.
 *
 * Non-axios failures (a SecureStore/Keychain read, a JSON parse) return false:
 * unknown provenance must not be treated as "the network is down".
 */
export function isTransientNetworkError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const candidate = err as { isAxiosError?: boolean; response?: unknown };
  if (candidate.isAxiosError !== true) return false;
  return candidate.response === undefined || candidate.response === null;
}

/**
 * Proactively rotate the JWT pair. Used at commit-setup completion: the pair
 * was minted at signup-lite, BEFORE the $1 checkout + setup screens, so by
 * commit time the 15-min access token can be near expiry — this hands
 * profile-select a fresh one instead of a token that dies mid-sync.
 * Best-effort: failures follow refreshAccessToken's semantics (transient
 * failures keep the current pair) and never throw.
 */
export async function proactiveTokenRefresh(): Promise<void> {
  await refreshAccessToken();
}

// --- Access-token freshness (PERF-COLDSTART) --------------------------------
//
// The access token lives 15 minutes, so any launch after a real idle gap used
// to spend a guaranteed round trip discovering that: request → 401 → refresh →
// retry (3 hops before the first byte of real data). Reading `exp` out of the
// token locally lets us refresh FIRST and send ONE request instead of three.
//
// The 401 interceptor below is deliberately untouched — it stays the safety
// net for the cases a local check cannot cover: a token that expires
// in-flight, device clock skew, and server-side invalidation we can't see.
// Every failure mode here degrades to exactly today's 401-retry behavior.

// Treat a token expiring within this window as already expired, so one that
// would die between the freshness check and the server receiving it gets
// rotated up front rather than 401-ing mid-flight.
const EXPIRY_SKEW_MS = 5_000;

// D2 (clock-skew churn bound). A token the server minted seconds ago cannot
// really be expired, so if a JUST-REFRESHED token decodes as expired, this
// device's clock — not the token — is wrong (>15min fast, the access-token
// lifetime). Latch that verdict and stop consulting `exp` for the rest of the
// session: without this, EVERY request re-rotates, and rotate-then-blacklist
// turns that churn into a real logout the moment two rotations interleave.
// (/api/auth/refresh/ also carries no throttle_scope, so it sits under the
// anon 100/hour bucket — churn can exhaust it.) Falling back to the pure
// 401-interceptor path costs one extra round trip and always works.
let clockUnreliable = false;

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * Minimal base64url → binary-string decoder. Hand-rolled on purpose: `atob`
 * and `Buffer` are both environment-dependent across Hermes / jsdom / node,
 * and this only ever decodes a JWT payload we already treat as untrusted.
 * Returns null on anything that isn't clean base64url.
 */
function decodeBase64Url(segment: string): string | null {
  let accumulator = 0;
  let bits = 0;
  let out = '';
  for (const char of segment.replace(/=+$/, '')) {
    const value = BASE64URL_ALPHABET.indexOf(char);
    if (value === -1) return null;
    accumulator = (accumulator << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((accumulator >> bits) & 0xff);
    }
  }
  return out;
}

/**
 * `exp` (ms epoch) from a JWT payload, or null when the token isn't a
 * decodable JWT with a numeric `exp`. This does NOT verify the signature and
 * must never be used for authorization — only to decide whether it's worth
 * sending. The server remains the only authority on validity.
 */
function jwtExpiresAtMs(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const payloadJson = decodeBase64Url(parts[1]);
  if (!payloadJson) return null;
  try {
    const payload = JSON.parse(payloadJson) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

/**
 * The stored access token, rotated first if it's already expired.
 *
 * Null means "no usable credential at all" and is returned in exactly two
 * cases: nothing is stored, or the refresh was DEFINITIVELY rejected (which
 * clears the pair). A *transient* refresh failure deliberately falls back to
 * the stored token — see D1 below.
 *
 * An undecodable token is returned as-is: unknown freshness falls through to
 * the 401 path rather than burning a refresh on a guess.
 */
export async function ensureFreshAccessToken(): Promise<string | null> {
  const token = await getAccessToken();
  if (!token) return null;
  // D2: clock verdict already latched — never consult `exp` again this session.
  if (clockUnreliable) return token;
  const expiresAtMs = jwtExpiresAtMs(token);
  if (expiresAtMs === null || expiresAtMs - EXPIRY_SKEW_MS > Date.now()) return token;

  const refreshed = await refreshAccessToken();
  if (refreshed) {
    // D2: a token minted moments ago that already reads as expired means the
    // local clock is untrustworthy. Latch and stop pre-checking.
    const refreshedExpiresAtMs = jwtExpiresAtMs(refreshed);
    if (refreshedExpiresAtMs !== null && refreshedExpiresAtMs - EXPIRY_SKEW_MS <= Date.now()) {
      clockUnreliable = true;
      addBreadcrumb({
        category: 'auth',
        message: 'device clock unreliable — freshness pre-check disabled for this session',
        level: 'warning',
      });
    }
    return refreshed;
  }

  // D1 (regression fix). refreshAccessToken returns null for BOTH a definitive
  // rejection and a transient failure, and the two must not be treated alike:
  //   - definitive (401) → it cleared the pair, so this read returns null and
  //     the caller correctly sees "no credential".
  //   - transient (offline / 5xx / timeout) → it KEPT the pair, so we hand back
  //     the locally-believed-expired token and let the server arbitrate via the
  //     401 interceptor.
  // Without this fallback a flaky network turned a session whose token was only
  // *locally* believed dead (clock skew) into a bounce to the welcome screen —
  // strictly worse than the pre-#597 behavior, which always sent the request.
  return getAccessToken();
}

export const api: AxiosInstance = axios.create({
  baseURL: `${BASE_URL}/api`,
  headers: { 'Content-Type': 'application/json' },
  // 60s — Heroku can take 10+ seconds to respond on first hit after dyno
  // sleep. The previous 10s caused loadFromApi to time out and the bare
  // catch swallowed the error, leaving the store empty and the UI on 0/0.
  timeout: 60_000,
});

// Sentry breadcrumb interceptors. Drop a single 'http' breadcrumb per
// request with method + path + status. Intentionally does NOT include
// headers or request/response bodies — those carry tokens, PINs, etc.
// (the project-level Sentry scrub would redact them anyway, but skipping
// them at breadcrumb time keeps the payload small and the dashboard
// readable). 4xx/5xx upgrade the breadcrumb level so they're visually
// distinguishable in the timeline.
function urlPath(url: string | undefined): string {
  if (!url) return '';
  try {
    return new URL(url, BASE_URL).pathname;
  } catch {
    return url;
  }
}

// Set on the admin re-prompt retry: a parent has just typed the master PIN,
// so that one request is the parent's even on a kid's screen.
type ParentStepInConfig = InternalAxiosRequestConfig & { _parentStepIn?: boolean };

api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  // ensureFreshAccessToken (not the raw storage read) so an already-expired
  // token is rotated before it's sent instead of costing a 401 round trip.
  // Single-flight inside refreshAccessToken means N concurrent requests share
  // ONE refresh — critical with ROTATE_REFRESH_TOKENS +
  // BLACKLIST_AFTER_ROTATION on the backend.
  const token = await ensureFreshAccessToken();
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  // Sweep S-06/S-21: name the acting profile so the server can refuse admin
  // actions, and other kids' records, while a kid is using the device.
  // Skipped on a parent step-in retry (see the admin re-prompt interceptor).
  const acting = getActingProfile();
  const stepIn = (config as ParentStepInConfig)._parentStepIn === true;
  if (acting && !stepIn && config.headers) {
    config.headers['X-Acting-Profile'] = acting.id;
  }
  // Attach the admin context token if one is stored. Backend admin
  // endpoints require it; non-admin endpoints ignore it. Pre-emptively
  // returns null if the stored token's expiry has passed, so we don't
  // attach a guaranteed-403 header.
  //
  // Never from storage in a kid's session: a parent token left over from an
  // earlier parent session must not ride along on a kid's requests. A parent
  // acting on a kid's screen goes through the master-PIN prompt instead, and
  // that retry carries its own fresh token.
  const adminToken = acting?.isMember ? null : await getAdminToken();
  if (adminToken && config.headers) {
    config.headers['X-Admin-Token'] = adminToken;
  }
  return config;
});

// Breadcrumb interceptor — registered separately from the refresh/admin
// re-prompt interceptors so it always fires, including on success.
api.interceptors.response.use(
  response => {
    addBreadcrumb({
      category: 'http',
      type: 'http',
      level: response.status >= 400 ? 'warning' : 'info',
      data: {
        url: urlPath(response.config.url),
        method: (response.config.method || 'GET').toUpperCase(),
        status_code: response.status,
      },
    });
    return response;
  },
  error => {
    if (axios.isAxiosError(error)) {
      addBreadcrumb({
        category: 'http',
        type: 'http',
        level: 'warning',
        data: {
          url: urlPath(error.config?.url),
          method: (error.config?.method || 'GET').toUpperCase(),
          status_code: error.response?.status ?? 0,
        },
      });
    }
    return Promise.reject(error);
  }
);

// Response interceptors run in REGISTRATION order. We register access-JWT
// refresh first so 401s are handled before any 403 admin-token logic — if
// the access token expires mid-session the refresh fires, then the retry
// re-attaches the admin token (still valid) and succeeds without a PIN
// prompt. Combined expiry takes two interceptor hops but no user prompt.
api.interceptors.response.use(
  r => r,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & { _retried?: boolean };
    if (error.response?.status === 401 && !original._retried) {
      original._retried = true;
      const newAccess = await refreshAccessToken();
      if (newAccess) {
        if (original.headers) original.headers.Authorization = `Bearer ${newAccess}`;
        return api.request(original);
      }
    }
    return Promise.reject(error);
  }
);

// Admin-token re-prompt interceptor. Distinguishes 403 admin_token_required
// (backend marker — needs PIN) from generic 403 (genuinely forbidden, don't
// retry). On a match, awaits the shared prompt promise; if the user enters
// the PIN successfully, retries the original request with the new admin
// token. Concurrent admin requests all share the same prompt via the
// mutex in adminPinPromptStore.
//
// Skip the prompt entirely for callers that opted out via the
// `silentOnAdminRequired` config flag — background sync paths (loadFromApi,
// generateInstancesIfNeeded, refreshProfilesFromServer) should not pop a
// PIN overlay out of nowhere.
api.interceptors.response.use(
  r => r,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & {
      _adminRetry?: boolean;
      silentOnAdminRequired?: boolean;
    };
    const data = error.response?.data as { code?: string } | undefined;
    const isAdminTokenError =
      error.response?.status === 403 && data?.code === 'admin_token_required';
    if (!isAdminTokenError || original._adminRetry || original.silentOnAdminRequired) {
      return Promise.reject(error);
    }
    // Token is bad/missing/revoked — drop the stored copy so we don't keep
    // re-sending it during the prompt window.
    await clearAdminToken();
    const newToken = await useAdminPinPromptStore.getState().prompt();
    if (!newToken) {
      // The user dismissed the prompt. Reject the SAME error object (call
      // sites duck-type `err.response.status` off it) but tag it so the
      // generic handlers stay silent — a cancel is not a failure the parent
      // needs to be told about. See utils/adminPinCancelled.ts.
      markAdminPinCancelled(error);
      return Promise.reject(error);
    }
    original._adminRetry = true;
    // The master PIN was just entered, so a parent is acting for this one
    // retry — even on a kid's screen (a parent stepping in to set the kid's
    // PIN, say). Drop the acting header so the server doesn't refuse it.
    (original as ParentStepInConfig)._parentStepIn = true;
    if (original.headers) {
      delete original.headers['X-Acting-Profile'];
      original.headers['X-Admin-Token'] = newToken;
    }
    return api.request(original);
  }
);

// Subscription-entitlement interceptor. Backend marks lapsed-household
// requests with 402 + code: subscription_lapsed (PR β-2 Area 14). This
// is intentionally separate from the admin-token 403 above so the
// composition order on admin-mutation endpoints behaves correctly: a
// missing-PIN request hits the admin re-prompt first; once the user
// enters the PIN, the request retries and only then surfaces the 402.
//
// We don't retry on 402 — there is nothing the client can re-attempt
// until the user actually subscribes. Instead we flip the global
// entitlement flag so the SubscriptionLapsedBanner appears across all
// screens. The original error still rejects so the caller can show a
// local toast / fall through to whatever copy they had for the
// previously-generic 403.
api.interceptors.response.use(
  r => r,
  async (error: AxiosError) => {
    const data = error.response?.data as { code?: string; detail?: string } | undefined;
    const isLapsed = error.response?.status === 402 && data?.code === 'subscription_lapsed';
    if (isLapsed) {
      useEntitlementStore.getState().setLapsed(data?.detail ?? undefined);
    }
    return Promise.reject(error);
  }
);

export const API_BASE_URL = BASE_URL;
