/**
 * R2 — signup-lite + commit-setup service contract.
 *
 * commitSetup maps the consent-gated backend responses to outcomes the client
 * UX depends on: 201 → committed; 409 consent_pending (keep waiting, NOT an
 * error); 409 already_committed (treat as done); anything else rejects.
 */
import { commitSetup, signupLite } from '../../src/services/setup';
import { api, setTokens } from '../../src/services/api';
import { setAdminToken } from '../../src/services/adminToken';

jest.mock('../../src/services/api', () => ({
  api: { post: jest.fn() },
  setTokens: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../src/services/adminToken', () => ({
  __esModule: true,
  setAdminToken: jest.fn(() => Promise.resolve()),
}));

const mockPost = api.post as jest.Mock;

function http409(code: string) {
  return { response: { status: 409, data: { code } } };
}

const PAYLOAD = {
  members: [{ name: 'Mom', role: 'admin' as const }],
  chores: [],
  rewards: [],
  allowance: {} as never,
};

describe('commitSetup outcome mapping', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns "committed" on 201', async () => {
    mockPost.mockResolvedValueOnce({ data: { committed: true } });
    await expect(commitSetup(PAYLOAD)).resolves.toBe('committed');
    expect(mockPost).toHaveBeenCalledWith('/onboarding/commit-setup/', PAYLOAD);
  });

  it('returns "consent_pending" on 409 consent_pending', async () => {
    mockPost.mockRejectedValueOnce(http409('consent_pending'));
    await expect(commitSetup(PAYLOAD)).resolves.toBe('consent_pending');
  });

  it('returns "already_committed" on 409 already_committed', async () => {
    mockPost.mockRejectedValueOnce(http409('already_committed'));
    await expect(commitSetup(PAYLOAD)).resolves.toBe('already_committed');
  });

  it('rethrows other errors (e.g. 500)', async () => {
    mockPost.mockRejectedValueOnce({ response: { status: 500 } });
    await expect(commitSetup(PAYLOAD)).rejects.toBeTruthy();
  });

  // FORCED-PIN fix Part 1: commit-setup now mints the admin context token
  // (the fresh account needs it to complete mandatory personal-PIN creation);
  // the client must stash it exactly like the register/verify-pin paths do.
  it('stores the minted admin token from a 201', async () => {
    mockPost.mockResolvedValueOnce({
      data: {
        committed: true,
        admin_token: 'admin-tok',
        admin_token_expires_at: '2026-07-17T00:00:00Z',
      },
    });
    await expect(commitSetup(PAYLOAD)).resolves.toBe('committed');
    expect(setAdminToken).toHaveBeenCalledWith('admin-tok', '2026-07-17T00:00:00Z');
  });

  it('stores the re-minted admin token from a 409 already_committed (crash recovery)', async () => {
    mockPost.mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          code: 'already_committed',
          admin_token: 'admin-tok-2',
          admin_token_expires_at: '2026-07-17T00:00:00Z',
        },
      },
    });
    await expect(commitSetup(PAYLOAD)).resolves.toBe('already_committed');
    expect(setAdminToken).toHaveBeenCalledWith('admin-tok-2', '2026-07-17T00:00:00Z');
  });

  it('tolerates responses without an admin token (no store call)', async () => {
    mockPost.mockResolvedValueOnce({ data: { committed: true } });
    await expect(commitSetup(PAYLOAD)).resolves.toBe('committed');
    expect(setAdminToken).not.toHaveBeenCalled();
  });
});

describe('signupLite', () => {
  beforeEach(() => jest.clearAllMocks());

  it('POSTs to /auth/signup-lite/ and stores the returned tokens', async () => {
    mockPost.mockResolvedValueOnce({
      data: { user: { id: 'u1' }, tokens: { access: 'a', refresh: 'r' } },
    });
    const payload = {
      email: 'p@example.com',
      password: 'pw',
      household_name: 'Fam',
      master_pin: '1234',
      coppa_consent: true,
      parental_disclosure_consent: true,
    };
    await signupLite(payload);
    expect(mockPost).toHaveBeenCalledWith('/auth/signup-lite/', payload);
    expect(setTokens).toHaveBeenCalledWith('a', 'r');
  });
});
