import { verifyMasterPin, verifyProfilePin } from '../../src/services/auth';
import { api } from '../../src/services/api';
import { setAdminToken } from '../../src/services/adminToken';
import { PinLockoutError } from '../../src/utils/pinLockout';

jest.mock('../../src/services/api', () => ({
  api: { post: jest.fn() },
}));

// setAdminToken writes to secure storage on the happy path — stub it out.
jest.mock('../../src/services/adminToken', () => ({
  setAdminToken: jest.fn(() => Promise.resolve()),
}));

const mockedPost = api.post as jest.Mock;
const mockedSetAdminToken = setAdminToken as jest.Mock;

const lockout429 = (seconds: string) => ({
  response: { status: 429, headers: { 'retry-after': seconds } },
});

describe('PIN verify — 429 lockout surfacing', () => {
  beforeEach(() => jest.clearAllMocks());

  it('verifyMasterPin throws PinLockoutError carrying the retry seconds on 429', async () => {
    mockedPost.mockRejectedValue(lockout429('300'));
    await expect(verifyMasterPin('9999')).rejects.toMatchObject({
      retryAfterSeconds: 300,
    });
    await expect(verifyMasterPin('9999')).rejects.toBeInstanceOf(PinLockoutError);
  });

  it('verifyProfilePin throws PinLockoutError on 429', async () => {
    mockedPost.mockRejectedValue(lockout429('60'));
    await expect(verifyProfilePin('p1', '0000')).rejects.toBeInstanceOf(PinLockoutError);
  });

  it('verifyMasterPin still returns the result on a 200 (no regression)', async () => {
    mockedPost.mockResolvedValueOnce({ data: { valid: false } });
    await expect(verifyMasterPin('9999')).resolves.toEqual({ valid: false });
  });

  it('verifyProfilePin still returns the boolean on a 200', async () => {
    mockedPost.mockResolvedValueOnce({ data: { valid: true } });
    await expect(verifyProfilePin('p1', '1234')).resolves.toBe(true);
  });
});

describe('verifyProfilePin — admin token minting (Bryson #7)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('stores the admin token when the backend mints one (admin personal PIN)', async () => {
    mockedPost.mockResolvedValueOnce({
      data: {
        valid: true,
        admin_token: 'jwt-admin',
        admin_token_expires_at: '2026-07-14T00:00:00Z',
      },
    });
    await expect(verifyProfilePin('admin1', '1111')).resolves.toBe(true);
    expect(mockedSetAdminToken).toHaveBeenCalledWith('jwt-admin', '2026-07-14T00:00:00Z');
  });

  it('does not touch the admin token on a member-profile verify (no mint)', async () => {
    mockedPost.mockResolvedValueOnce({ data: { valid: true } });
    await expect(verifyProfilePin('kid1', '2222')).resolves.toBe(true);
    expect(mockedSetAdminToken).not.toHaveBeenCalled();
  });

  it('does not store a token from an invalid verify even if fields are present', async () => {
    mockedPost.mockResolvedValueOnce({
      data: { valid: false, admin_token: 'x', admin_token_expires_at: 'y' },
    });
    await expect(verifyProfilePin('admin1', '0000')).resolves.toBe(false);
    expect(mockedSetAdminToken).not.toHaveBeenCalled();
  });
});
