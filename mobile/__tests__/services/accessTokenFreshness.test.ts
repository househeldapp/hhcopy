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
  ensureFreshAccessToken,
} from '../../src/services/api';

const getItem = SecureStore.getItemAsync as jest.Mock;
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

beforeEach(() => {
  jest.clearAllMocks();
  getItem.mockResolvedValue(null);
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
    storeTokens(jwtWithExp(nowSeconds() - 60));
    mockTopLevelPost.mockRejectedValue({ isAxiosError: true, response: { status: 401 } });

    await expect(ensureFreshAccessToken()).resolves.toBeNull();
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
