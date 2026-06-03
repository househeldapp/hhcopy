/**
 * QA-7 PR-C — reward image upload service wiring (both surfaces).
 * Mirrors photos.test.ts: verifies each uploader POSTs multipart to the
 * correct endpoint and returns the S3 key.
 */
import { uploadRewardImage } from '../../src/services/rewards';
import { uploadSetupRewardImage } from '../../src/services/setup';
import { api } from '../../src/services/api';

jest.mock('../../src/services/api', () => ({
  api: {
    post: jest.fn(() =>
      Promise.resolve({ data: { key: 'rewards/h1/20260101_abc.jpg', url: 'https://signed/x' } })
    ),
  },
}));

describe('uploadRewardImage (in-app, authenticated)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('POSTs multipart to /rewards/upload-image/ and returns the key', async () => {
    const key = await uploadRewardImage('file:///pick.jpg');
    expect(key).toBe('rewards/h1/20260101_abc.jpg');
    expect(api.post).toHaveBeenCalledWith(
      '/rewards/upload-image/',
      expect.any(FormData),
      expect.objectContaining({ headers: { 'Content-Type': 'multipart/form-data' } })
    );
  });
});

describe('uploadSetupRewardImage (setup, anonymous)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('POSTs multipart to the anonymous endpoint and returns key + url', async () => {
    const res = await uploadSetupRewardImage('file:///pick.jpg', 'session-uuid-123');
    expect(res.key).toBe('rewards/h1/20260101_abc.jpg');
    expect(res.url).toBe('https://signed/x');
    expect(api.post).toHaveBeenCalledWith(
      '/anonymous-session/upload-image/',
      expect.any(FormData),
      expect.objectContaining({ headers: { 'Content-Type': 'multipart/form-data' } })
    );
  });
});
