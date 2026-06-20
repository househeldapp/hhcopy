/**
 * R2 — signup-lite + commit-setup service contract.
 *
 * commitSetup maps the consent-gated backend responses to outcomes the client
 * UX depends on: 201 → committed; 409 consent_pending (keep waiting, NOT an
 * error); 409 already_committed (treat as done); anything else rejects.
 */
import { commitSetup, signupLite } from '../../src/services/setup';
import { api, setTokens } from '../../src/services/api';

jest.mock('../../src/services/api', () => ({
  api: { post: jest.fn() },
  setTokens: jest.fn(() => Promise.resolve()),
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
