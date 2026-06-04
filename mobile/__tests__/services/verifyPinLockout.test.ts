import { verifyMasterPin, verifyProfilePin } from '../../src/services/auth';
import { api } from '../../src/services/api';
import { PinLockoutError } from '../../src/utils/pinLockout';

jest.mock('../../src/services/api', () => ({
  api: { post: jest.fn() },
}));

// setAdminToken writes to secure storage on the happy path — stub it out.
jest.mock('../../src/services/adminToken', () => ({
  setAdminToken: jest.fn(() => Promise.resolve()),
}));

const mockedPost = api.post as jest.Mock;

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
