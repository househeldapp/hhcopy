import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { addBreadcrumb } from './telemetry';
import { clearAdminToken, getAdminToken } from './adminToken';
import { useAdminPinPromptStore } from '../stores/adminPinPromptStore';
import { useEntitlementStore } from '../stores/entitlementStore';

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

api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = await getAccessToken();
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  // Attach the admin context token if one is stored. Backend admin
  // endpoints require it; non-admin endpoints ignore it. Pre-emptively
  // returns null if the stored token's expiry has passed, so we don't
  // attach a guaranteed-403 header.
  const adminToken = await getAdminToken();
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
    if (!newToken) return Promise.reject(error);
    original._adminRetry = true;
    if (original.headers) original.headers['X-Admin-Token'] = newToken;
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
