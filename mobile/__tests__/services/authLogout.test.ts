/**
 * Perf PR 1 — Fix #1: local-first sign-out (acceptance criterion 1).
 *
 * logout() must resolve in ms (local credential clear only) while the two
 * network retirements — push-token deregister + server refresh blacklist —
 * fire un-awaited with a short timeout. Ordering is security-sensitive:
 * the token pair is CAPTURED before clearTokens() wipes SecureStore, and
 * the un-awaited calls run on the captured values (the api client can no
 * longer attach the JWT itself once storage is cleared).
 */
jest.mock('../../src/services/api', () => ({
  __esModule: true,
  api: { post: jest.fn(() => Promise.resolve({ data: {} })) },
  setTokens: jest.fn(() => Promise.resolve()),
  clearTokens: jest.fn(() => Promise.resolve()),
  getAccessToken: jest.fn(() => Promise.resolve('access-jwt')),
  getRefreshToken: jest.fn(() => Promise.resolve('refresh-jwt')),
}));
jest.mock('../../src/services/adminToken', () => ({
  __esModule: true,
  setAdminToken: jest.fn(() => Promise.resolve()),
  clearAdminToken: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../src/services/push', () => ({
  __esModule: true,
  deregisterDevicePush: jest.fn(() => Promise.resolve()),
}));

import { logout } from '../../src/services/auth';
import { api, clearTokens, getAccessToken, getRefreshToken } from '../../src/services/api';
import { clearAdminToken } from '../../src/services/adminToken';
import { deregisterDevicePush } from '../../src/services/push';

const apiPost = api.post as jest.Mock;
const clearTokensMock = clearTokens as jest.Mock;
const getAccessTokenMock = getAccessToken as jest.Mock;
const getRefreshTokenMock = getRefreshToken as jest.Mock;
const clearAdminTokenMock = clearAdminToken as jest.Mock;
const deregisterMock = deregisterDevicePush as jest.Mock;

const firstCall = (mock: jest.Mock) => mock.mock.invocationCallOrder[0];

beforeEach(() => {
  jest.clearAllMocks();
  apiPost.mockResolvedValue({ data: {} });
  getAccessTokenMock.mockResolvedValue('access-jwt');
  getRefreshTokenMock.mockResolvedValue('refresh-jwt');
  deregisterMock.mockResolvedValue(undefined);
});

describe('logout — local-first, network un-awaited', () => {
  it('resolves even when both network calls hang forever', async () => {
    deregisterMock.mockReturnValue(new Promise(() => {}));
    apiPost.mockReturnValue(new Promise(() => {}));

    await logout();

    expect(clearTokensMock).toHaveBeenCalled();
    expect(clearAdminTokenMock).toHaveBeenCalled();
    expect(deregisterMock).toHaveBeenCalled();
    expect(apiPost).toHaveBeenCalled();
  });

  it('captures the token pair BEFORE clearing SecureStore, and fires the network calls after', async () => {
    await logout();

    expect(firstCall(getAccessTokenMock)).toBeLessThan(firstCall(clearTokensMock));
    expect(firstCall(getRefreshTokenMock)).toBeLessThan(firstCall(clearTokensMock));
    expect(firstCall(clearTokensMock)).toBeLessThan(firstCall(deregisterMock));
    expect(firstCall(clearTokensMock)).toBeLessThan(firstCall(apiPost));
  });

  it('passes the captured JWT + short timeout to the push deregister', async () => {
    await logout();

    expect(deregisterMock).toHaveBeenCalledWith({ accessToken: 'access-jwt', timeoutMs: 5000 });
  });

  it('sends the captured refresh token with an explicit Authorization header and 5s timeout', async () => {
    await logout();

    expect(apiPost).toHaveBeenCalledWith(
      '/auth/logout/',
      { refresh: 'refresh-jwt' },
      { headers: { Authorization: 'Bearer access-jwt' }, timeout: 5000 }
    );
  });

  it('skips the server logout when no refresh token is stored, but still deregisters push', async () => {
    getRefreshTokenMock.mockResolvedValue(null);

    await logout();

    expect(apiPost).not.toHaveBeenCalled();
    expect(deregisterMock).toHaveBeenCalled();
    expect(clearTokensMock).toHaveBeenCalled();
  });

  it('omits the Authorization header when no access token is stored (dead-session sign-out)', async () => {
    getAccessTokenMock.mockResolvedValue(null);

    await logout();

    expect(deregisterMock).toHaveBeenCalledWith({ accessToken: null, timeoutMs: 5000 });
    expect(apiPost).toHaveBeenCalledWith(
      '/auth/logout/',
      { refresh: 'refresh-jwt' },
      { headers: undefined, timeout: 5000 }
    );
  });

  it('swallows network rejections — sign-out already succeeded locally', async () => {
    deregisterMock.mockRejectedValue(new Error('offline'));
    apiPost.mockRejectedValue(new Error('offline'));

    await expect(logout()).resolves.toBeUndefined();
    // Flush the fire-and-forget allSettled so a rejection would surface
    // as an unhandled-rejection failure if it weren't contained.
    await new Promise(resolve => setTimeout(resolve, 0));
  });
});
