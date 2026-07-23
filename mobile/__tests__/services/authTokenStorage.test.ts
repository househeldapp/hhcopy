/**
 * T-1 Phase B (Mobile P1) — auth service token storage (login/logout).
 *
 * login persists the token pair; logout ALWAYS clears both the JWT pair and
 * the admin context token locally — even when the network calls fail or
 * there is no refresh token. Perf PR 1 made logout local-first: the refresh
 * blacklist + push deregister now fire AFTER the local clear, un-awaited,
 * on tokens captured before the wipe (the ordering itself is pinned in
 * authLogout.test.ts).
 */
jest.mock('../../src/services/api', () => ({
  api: { post: jest.fn(), get: jest.fn() },
  setTokens: jest.fn(() => Promise.resolve()),
  clearTokens: jest.fn(() => Promise.resolve()),
  getAccessToken: jest.fn(() => Promise.resolve(null)),
  getRefreshToken: jest.fn(() => Promise.resolve(null)),
}));

jest.mock('../../src/services/adminToken', () => ({
  setAdminToken: jest.fn(() => Promise.resolve()),
  clearAdminToken: jest.fn(() => Promise.resolve()),
}));

// logout retires the device push token first (cross-household leak fix). Mock
// the push collaborator so these storage tests stay focused on token handling;
// its own behavior is covered in the push service tests.
jest.mock('../../src/services/push', () => ({
  deregisterDevicePush: jest.fn(() => Promise.resolve()),
}));

import { login, logout } from '../../src/services/auth';
import { api, setTokens, clearTokens, getRefreshToken } from '../../src/services/api';
import { clearAdminToken } from '../../src/services/adminToken';
import { deregisterDevicePush } from '../../src/services/push';

const mockedPost = api.post as jest.Mock;
const mockedGetRefresh = getRefreshToken as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe('auth.login', () => {
  it('posts credentials and persists the returned token pair', async () => {
    mockedPost.mockResolvedValue({ data: { access: 'acc', refresh: 'ref', user: { id: 'u1' } } });
    const result = await login('p@example.com', 'pw');
    expect(mockedPost).toHaveBeenCalledWith('/auth/login/', {
      email: 'p@example.com',
      password: 'pw',
    });
    expect(setTokens).toHaveBeenCalledWith('acc', 'ref');
    expect(result.user.id).toBe('u1');
  });
});

describe('auth.logout', () => {
  it('blacklists the captured refresh server-side and clears JWT + admin tokens', async () => {
    mockedGetRefresh.mockResolvedValue('ref');
    mockedPost.mockResolvedValue({ data: {} });
    await logout();
    expect(mockedPost).toHaveBeenCalledWith(
      '/auth/logout/',
      { refresh: 'ref' },
      expect.objectContaining({ timeout: expect.any(Number) })
    );
    expect(clearTokens).toHaveBeenCalled();
    expect(clearAdminToken).toHaveBeenCalled();
  });

  it('still clears local tokens when the server logout call fails (best-effort)', async () => {
    mockedGetRefresh.mockResolvedValue('ref');
    mockedPost.mockRejectedValue(new Error('network'));
    await expect(logout()).resolves.toBeUndefined();
    expect(clearTokens).toHaveBeenCalled();
    expect(clearAdminToken).toHaveBeenCalled();
  });

  it('skips the server call when there is no refresh token but still clears locally', async () => {
    mockedGetRefresh.mockResolvedValue(null);
    await logout();
    expect(mockedPost).not.toHaveBeenCalled();
    expect(clearTokens).toHaveBeenCalled();
    expect(clearAdminToken).toHaveBeenCalled();
  });

  it('deregisters the device push token as part of logout', async () => {
    mockedGetRefresh.mockResolvedValue('ref');
    mockedPost.mockResolvedValue({ data: {} });
    await logout();
    expect(deregisterDevicePush).toHaveBeenCalled();
    expect(clearTokens).toHaveBeenCalled();
  });
});
