/**
 * PERF-COLDSTART — ensureFreshAccessToken (api.ts).
 *
 * The cold-start win is skipping the guaranteed 401: when the stored access
 * token is already past `exp`, refresh FIRST instead of spending a round trip
 * learning it's dead. These tests pin the decision table, because every branch
 * here is on the auth path:
 *
 *   valid token        → returned as-is, NO refresh
 *   expired token      → refreshed first, new token returned
 *   near-expiry token  → refreshed (skew window)
 *   undecodable token  → returned as-is (falls through to the 401 interceptor)
 *   no token           → null, NO refresh
 *
 * axios is mocked the same way as apiInterceptors.test.ts so module-load
 * interceptor registration works and the real adapter never runs.
 */
jest.mock('axios', () => {
  const instance = {
    interceptors: {
      request: { use: jest.fn() },
      response: { use: jest.fn() },
    },
    request: jest.fn(),
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
    defaults: { headers: { common: {} } },
  };
  const topPost = jest.fn();
  return {
    __esModule: true,
    default: {
      create: () => instance,
      post: topPost,
      isAxiosError: (e: unknown) => !!(e as { isAxiosError?: boolean })?.isAxiosError,
    },
    create: () => instance,
    post: topPost,
    isAxiosError: (e: unknown) => !!(e as { isAxiosError?: boolean })?.isAxiosError,
    __topPost: topPost,
  };
});

jest.mock('../../src/services/adminToken', () => ({
  getAdminToken: jest.fn(() => Promise.resolve(null)),
  clearAdminToken: jest.fn(() => Promise.resolve()),
}));

import * as SecureStore from 'expo-secure-store';

import {
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  clearTokens,
  ensureFreshAccessToken,
  isTransientNetworkError,
} from '../../src/services/api';

const getItem = SecureStore.getItemAsync as jest.Mock;
const deleteItem = SecureStore.deleteItemAsync as jest.Mock;
const mockTopLevelPost = (jest.requireMock('axios') as { __topPost: jest.Mock }).__topPost;

/** Unsigned JWT with the given exp (seconds). Only the payload is ever read. */
function jwtWithExp(expSeconds: number): string {
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds, user_id: 'u1' }))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `header.${payload}.signature`;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

function storeTokens(access: string | null, refresh: string | null = 'refresh-tok') {
  getItem.mockImplementation((key: string) => {
    if (key === ACCESS_TOKEN_KEY) return Promise.resolve(access);
    if (key === REFRESH_TOKEN_KEY) return Promise.resolve(refresh);
    return Promise.resolve(null);
  });
}

beforeEach(async () => {
  jest.clearAllMocks();
  // mockImplementation SURVIVES clearAllMocks, and the definitive-rejection
  // tests install a deleteItem implementation that rewrites getItem. Reset both
  // so these tests stay order-independent.
  getItem.mockReset();
  getItem.mockResolvedValue(null);
  deleteItem.mockReset();
  deleteItem.mockResolvedValue(undefined);
  // Releases the D2 clock-skew latch (cleared at every session boundary), so a
  // latch test can't leak into its neighbours either.
  await clearTokens();
  jest.clearAllMocks();
});

describe('ensureFreshAccessToken', () => {
  it('returns a still-valid token without refreshing', async () => {
    const token = jwtWithExp(nowSeconds() + 600);
    storeTokens(token);

    await expect(ensureFreshAccessToken()).resolves.toBe(token);
    expect(mockTopLevelPost).not.toHaveBeenCalled();
  });

  it('refreshes BEFORE returning when the stored token is already expired', async () => {
    storeTokens(jwtWithExp(nowSeconds() - 60));
    mockTopLevelPost.mockResolvedValue({ data: { access: 'fresh-access' } });

    await expect(ensureFreshAccessToken()).resolves.toBe('fresh-access');
    expect(mockTopLevelPost).toHaveBeenCalledTimes(1);
    expect(mockTopLevelPost.mock.calls[0][0]).toContain('/api/auth/refresh/');
  });

  it('refreshes a token inside the expiry-skew window (would die in flight)', async () => {
    storeTokens(jwtWithExp(nowSeconds() + 1));
    mockTopLevelPost.mockResolvedValue({ data: { access: 'fresh-access' } });

    await expect(ensureFreshAccessToken()).resolves.toBe('fresh-access');
    expect(mockTopLevelPost).toHaveBeenCalledTimes(1);
  });

  it('returns an undecodable token untouched — unknown freshness defers to the 401 path', async () => {
    storeTokens('not-a-jwt');

    await expect(ensureFreshAccessToken()).resolves.toBe('not-a-jwt');
    expect(mockTopLevelPost).not.toHaveBeenCalled();
  });

  it('returns a JWT-shaped token with no exp claim untouched', async () => {
    const noExp = `header.${Buffer.from(JSON.stringify({ user_id: 'u1' })).toString('base64url')}.sig`;
    storeTokens(noExp);

    await expect(ensureFreshAccessToken()).resolves.toBe(noExp);
    expect(mockTopLevelPost).not.toHaveBeenCalled();
  });

  it('returns null without refreshing when nothing is stored', async () => {
    storeTokens(null, null);

    await expect(ensureFreshAccessToken()).resolves.toBeNull();
    expect(mockTopLevelPost).not.toHaveBeenCalled();
  });

  it('returns null when the token is expired and the refresh is rejected', async () => {
    const expired = jwtWithExp(nowSeconds() - 60);
    storeTokens(expired);
    mockTopLevelPost.mockRejectedValue({ isAxiosError: true, response: { status: 401 } });
    // A definitive rejection clears the pair, so the D1 fallback read below
    // finds nothing — which is what makes "null" mean "no credential".
    deleteItem.mockImplementation(() => {
      getItem.mockResolvedValue(null);
      return Promise.resolve();
    });

    await expect(ensureFreshAccessToken()).resolves.toBeNull();
    expect(deleteItem).toHaveBeenCalledWith(ACCESS_TOKEN_KEY);
  });

  it('collapses concurrent expired-token callers onto ONE refresh (single-flight intact)', async () => {
    storeTokens(jwtWithExp(nowSeconds() - 60));
    mockTopLevelPost.mockResolvedValue({ data: { access: 'fresh-access' } });

    const results = await Promise.all([
      ensureFreshAccessToken(),
      ensureFreshAccessToken(),
      ensureFreshAccessToken(),
    ]);

    expect(results).toEqual(['fresh-access', 'fresh-access', 'fresh-access']);
    // ROTATE_REFRESH_TOKENS + BLACKLIST_AFTER_ROTATION on the backend makes a
    // double rotation a session-killer, so this is a correctness assertion,
    // not just an efficiency one.
    expect(mockTopLevelPost).toHaveBeenCalledTimes(1);
  });
});

// D1 — the #597 regression. refreshAccessToken returns null for BOTH a
// definitive rejection and a transient failure; treating them alike bounced a
// live session to the welcome screen whenever the network was flaky and the
// token was only LOCALLY believed expired. Pre-#597 always sent the request.
describe('ensureFreshAccessToken — D1 transient-failure fallback', () => {
  it('falls back to the stored token when the refresh fails on a network error', async () => {
    const expired = jwtWithExp(nowSeconds() - 60);
    storeTokens(expired);
    mockTopLevelPost.mockRejectedValue({ isAxiosError: true, message: 'Network Error' });

    // The token is handed back so the request still goes out and the SERVER
    // arbitrates via the 401 interceptor.
    await expect(ensureFreshAccessToken()).resolves.toBe(expired);
    // Transient failure must never clear the pair.
    expect(deleteItem).not.toHaveBeenCalled();
  });

  it('falls back to the stored token when the refresh endpoint 5xxs', async () => {
    const expired = jwtWithExp(nowSeconds() - 60);
    storeTokens(expired);
    mockTopLevelPost.mockRejectedValue({ isAxiosError: true, response: { status: 503 } });

    await expect(ensureFreshAccessToken()).resolves.toBe(expired);
    expect(deleteItem).not.toHaveBeenCalled();
  });

  it('does NOT fall back when the refresh was definitively rejected (401 → session over)', async () => {
    storeTokens(jwtWithExp(nowSeconds() - 60));
    mockTopLevelPost.mockRejectedValue({ isAxiosError: true, response: { status: 401 } });
    deleteItem.mockImplementation(() => {
      getItem.mockResolvedValue(null);
      return Promise.resolve();
    });

    await expect(ensureFreshAccessToken()).resolves.toBeNull();
  });
});

// D2 — clock-skew churn bound. A token the server minted seconds ago cannot
// really be expired; if it decodes that way the device clock is wrong. Without
// the latch every request re-rotates, and rotate-then-blacklist turns that into
// a real logout.
describe('ensureFreshAccessToken — D2 clock-skew latch', () => {
  it('stops consulting exp for the session once a freshly-minted token reads as expired', async () => {
    const expired = jwtWithExp(nowSeconds() - 60);
    // The "new" token the server returns also decodes as expired — only
    // possible if this device's clock is >15min fast.
    const alsoExpired = jwtWithExp(nowSeconds() - 30);
    storeTokens(expired);
    mockTopLevelPost.mockResolvedValue({ data: { access: alsoExpired } });

    await expect(ensureFreshAccessToken()).resolves.toBe(alsoExpired);
    expect(mockTopLevelPost).toHaveBeenCalledTimes(1);

    // Latched: subsequent calls hand the stored token straight back and let the
    // 401 interceptor arbitrate — no further rotations, no blacklist churn.
    storeTokens(alsoExpired);
    await expect(ensureFreshAccessToken()).resolves.toBe(alsoExpired);
    await expect(ensureFreshAccessToken()).resolves.toBe(alsoExpired);
    expect(mockTopLevelPost).toHaveBeenCalledTimes(1);
  });

  it('keeps pre-checking when the refreshed token is genuinely fresh (no false latch)', async () => {
    storeTokens(jwtWithExp(nowSeconds() - 60));
    const healthy = jwtWithExp(nowSeconds() + 900);
    mockTopLevelPost.mockResolvedValue({ data: { access: healthy } });

    await expect(ensureFreshAccessToken()).resolves.toBe(healthy);

    // A later expired token still triggers a rotation — the latch did not fire.
    storeTokens(jwtWithExp(nowSeconds() - 60));
    await expect(ensureFreshAccessToken()).resolves.toBe(healthy);
    expect(mockTopLevelPost).toHaveBeenCalledTimes(2);
  });

  it('releases the latch at a session boundary (clearTokens)', async () => {
    const alsoExpired = jwtWithExp(nowSeconds() - 30);
    storeTokens(jwtWithExp(nowSeconds() - 60));
    mockTopLevelPost.mockResolvedValue({ data: { access: alsoExpired } });
    await ensureFreshAccessToken();
    expect(mockTopLevelPost).toHaveBeenCalledTimes(1);

    await clearTokens();

    storeTokens(jwtWithExp(nowSeconds() - 60));
    mockTopLevelPost.mockResolvedValue({ data: { access: jwtWithExp(nowSeconds() + 900) } });
    await ensureFreshAccessToken();
    expect(mockTopLevelPost).toHaveBeenCalledTimes(2);
  });
});

// The transient/definitive split that decides between the offline HOLD and the
// welcome screen. Duck-typed on the error object, NOT via axios.isAxiosError:
// the global jest axios mock stubs that guard to `() => false`, which would have
// made every faked network error read as definitive — the same trap the
// forced-PIN screens hit.
describe('isTransientNetworkError', () => {
  it('is transient for an axios error with no response (airplane mode / DNS)', () => {
    expect(isTransientNetworkError({ isAxiosError: true, message: 'Network Error' })).toBe(true);
  });

  it('is transient for a client-side timeout (ECONNABORTED, also no response)', () => {
    expect(isTransientNetworkError({ isAxiosError: true, code: 'ECONNABORTED' })).toBe(true);
  });

  it('is NOT transient for a 401 — that is a verdict, not an outage', () => {
    expect(isTransientNetworkError({ isAxiosError: true, response: { status: 401 } })).toBe(false);
  });

  it('is NOT transient for a 5xx — our backend answered', () => {
    expect(isTransientNetworkError({ isAxiosError: true, response: { status: 503 } })).toBe(false);
  });

  it('is NOT transient for a non-axios failure (Keychain read, JSON parse, plain Error)', () => {
    expect(isTransientNetworkError(new Error('keychain unavailable'))).toBe(false);
    expect(isTransientNetworkError({ response: undefined })).toBe(false);
  });

  it('is NOT transient for null/undefined/primitives', () => {
    expect(isTransientNetworkError(null)).toBe(false);
    expect(isTransientNetworkError(undefined)).toBe(false);
    expect(isTransientNetworkError('Network Error')).toBe(false);
  });
});
