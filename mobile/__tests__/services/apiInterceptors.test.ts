/**
 * T-1 Phase B (Mobile P0) — api.ts response/request interceptor coverage.
 *
 * These three response interceptors are the app's auth/entitlement
 * gatekeepers and had 0% coverage:
 *   - 401 → single-flight access-token refresh + one retry
 *   - 403 `admin_token_required` → PIN re-prompt + retry (vs generic 403)
 *   - 402 `subscription_lapsed` → flip the global entitlement flag
 *
 * axios is mocked so the interceptor handler functions registered at module
 * load are captured and driven directly with synthetic Axios errors — the
 * real network adapter never runs (and crashes under jest anyway).
 */
import * as SecureStore from 'expo-secure-store';
// ★ Assert on the telemetry choke-point: @sentry/react-native is no longer a
// dependency (see src/services/telemetry.ts). The breadcrumb contract this
// test pins is unchanged; only the module it is read from moved.
import * as Telemetry from '../../src/services/telemetry';

// Capture every handler api.ts registers at import. The captured state lives
// INSIDE the factory (jest.mock is hoisted above the import-requires, so any
// outer `const` would still be in the TDZ when the factory first runs) and is
// retrieved in the test body via jest.requireMock.
jest.mock('axios', () => {
  const responseHandlers: {
    onFulfilled?: (r: unknown) => unknown;
    onRejected?: (e: unknown) => unknown;
  }[] = [];
  const requestHandlers: ((c: unknown) => unknown)[] = [];
  const instanceRequest = jest.fn(() => Promise.resolve({ data: 'retried' }));
  const topPost = jest.fn();
  const instance = {
    interceptors: {
      request: { use: (f: (c: unknown) => unknown) => requestHandlers.push(f) },
      response: {
        use: (onFulfilled: (r: unknown) => unknown, onRejected: (e: unknown) => unknown) =>
          responseHandlers.push({ onFulfilled, onRejected }),
      },
    },
    request: instanceRequest,
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
    defaults: { headers: { common: {} } },
  };
  const isAxiosError = (e: unknown) => !!(e as { isAxiosError?: boolean })?.isAxiosError;
  return {
    __esModule: true,
    default: { create: () => instance, post: topPost, isAxiosError },
    create: () => instance,
    post: topPost,
    isAxiosError,
    __responseHandlers: responseHandlers,
    __requestHandlers: requestHandlers,
    __instanceRequest: instanceRequest,
    __topPost: topPost,
  };
});

// adminToken touches SecureStore + clock; stub it so we assert the calls.
const mockGetAdminToken = jest.fn();
const mockClearAdminToken = jest.fn(() => Promise.resolve());
jest.mock('../../src/services/adminToken', () => ({
  getAdminToken: () => mockGetAdminToken(),
  clearAdminToken: () => mockClearAdminToken(),
}));

import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY } from '../../src/services/api';
import { useAdminPinPromptStore } from '../../src/stores/adminPinPromptStore';
import { useEntitlementStore } from '../../src/stores/entitlementStore';
import { isAdminPinCancelled } from '../../src/utils/adminPinCancelled';
import { setActingProfile } from '../../src/services/actingProfile';

const getItem = SecureStore.getItemAsync as jest.Mock;
const deleteItem = SecureStore.deleteItemAsync as jest.Mock;

const axiosMock = jest.requireMock('axios') as {
  __responseHandlers: { onRejected: (e: unknown) => Promise<unknown> }[];
  __requestHandlers: ((c: unknown) => Promise<{ headers: Record<string, string> }>)[];
  __instanceRequest: jest.Mock;
  __topPost: jest.Mock;
};
const mockInstanceRequest = axiosMock.__instanceRequest;
const mockTopLevelPost = axiosMock.__topPost;

// Registration order in api.ts: [0] breadcrumb, [1] 401-refresh,
// [2] 403-admin, [3] 402-lapsed.
const reject401 = () => axiosMock.__responseHandlers[1].onRejected;
const reject403 = () => axiosMock.__responseHandlers[2].onRejected;
const reject402 = () => axiosMock.__responseHandlers[3].onRejected;
const requestInterceptor = () => axiosMock.__requestHandlers[0];

const axiosErr = (over: Record<string, unknown>) => ({
  isAxiosError: true,
  config: { headers: {} },
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  getItem.mockResolvedValue(null);
  mockGetAdminToken.mockResolvedValue(null);
  useAdminPinPromptStore.setState({ prompt: jest.fn() });
  useEntitlementStore.setState({ setLapsed: jest.fn() });
});

describe('api.ts — handlers registered at module load', () => {
  it('registers the request interceptor + the breadcrumb/401/403/402 response chain', () => {
    expect(axiosMock.__requestHandlers.length).toBeGreaterThanOrEqual(1);
    expect(axiosMock.__responseHandlers.length).toBeGreaterThanOrEqual(4);
  });
});

describe('request interceptor — token attachment', () => {
  it('attaches Bearer access token and X-Admin-Token when both are present', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === ACCESS_TOKEN_KEY ? 'access-tok' : null)
    );
    mockGetAdminToken.mockResolvedValue('admin-tok');
    const config = await requestInterceptor()({ headers: {} });
    expect(config.headers.Authorization).toBe('Bearer access-tok');
    expect(config.headers['X-Admin-Token']).toBe('admin-tok');
  });

  it('attaches nothing when there is no access token and no admin token', async () => {
    const config = await requestInterceptor()({ headers: {} });
    expect(config.headers.Authorization).toBeUndefined();
    expect(config.headers['X-Admin-Token']).toBeUndefined();
  });
});

describe('401 interceptor — single-flight refresh + retry', () => {
  it('dedupes concurrent 401s into ONE refresh call (single-flight)', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === REFRESH_TOKEN_KEY ? 'refresh-tok' : null)
    );
    mockTopLevelPost.mockResolvedValue({ data: { access: 'new-access' } });

    await Promise.all([
      reject401()(axiosErr({ response: { status: 401 }, config: { headers: {}, url: '/a' } })),
      reject401()(axiosErr({ response: { status: 401 }, config: { headers: {}, url: '/b' } })),
    ]);

    expect(mockTopLevelPost).toHaveBeenCalledTimes(1);
    expect(mockTopLevelPost.mock.calls[0][0]).toContain('/api/auth/refresh/');
    // Each original request is retried once with the refreshed token.
    expect(mockInstanceRequest).toHaveBeenCalledTimes(2);
  });

  it('retries the original request with the refreshed Bearer token', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === REFRESH_TOKEN_KEY ? 'refresh-tok' : null)
    );
    mockTopLevelPost.mockResolvedValue({ data: { access: 'fresh' } });
    const config = { headers: {} as Record<string, string>, url: '/x' };

    await reject401()(axiosErr({ response: { status: 401 }, config }));

    expect(config.headers.Authorization).toBe('Bearer fresh');
    expect(mockInstanceRequest).toHaveBeenCalledWith(config);
  });

  // FORCED-PIN fix Part 3: a refresh failure is only a logout when the
  // refresh endpoint DEFINITIVELY rejected the token. Network blips, 5xx,
  // and timeouts keep the stored pair so the session survives and the
  // request fails retryably.
  it('clears tokens and rejects when the refresh endpoint definitively rejects (401)', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === REFRESH_TOKEN_KEY ? 'refresh-tok' : null)
    );
    mockTopLevelPost.mockRejectedValue({ isAxiosError: true, response: { status: 401 } });
    const error = axiosErr({ response: { status: 401 }, config: { headers: {}, url: '/x' } });

    await expect(reject401()(error)).rejects.toBe(error);
    expect(deleteItem).toHaveBeenCalledWith(ACCESS_TOKEN_KEY);
    expect(deleteItem).toHaveBeenCalledWith(REFRESH_TOKEN_KEY);
    expect(mockInstanceRequest).not.toHaveBeenCalled();
  });

  it('keeps tokens when the refresh call fails without a response (network error/timeout)', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === REFRESH_TOKEN_KEY ? 'refresh-tok' : null)
    );
    mockTopLevelPost.mockRejectedValue({ isAxiosError: true, message: 'Network Error' });
    const error = axiosErr({ response: { status: 401 }, config: { headers: {}, url: '/x' } });

    await expect(reject401()(error)).rejects.toBe(error);
    expect(deleteItem).not.toHaveBeenCalled();
  });

  it('keeps tokens when the refresh endpoint 5xxs (transient backend failure)', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === REFRESH_TOKEN_KEY ? 'refresh-tok' : null)
    );
    mockTopLevelPost.mockRejectedValue({ isAxiosError: true, response: { status: 503 } });
    const error = axiosErr({ response: { status: 401 }, config: { headers: {}, url: '/x' } });

    await expect(reject401()(error)).rejects.toBe(error);
    expect(deleteItem).not.toHaveBeenCalled();
  });

  it('sends the refresh request with a bounded timeout', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === REFRESH_TOKEN_KEY ? 'refresh-tok' : null)
    );
    mockTopLevelPost.mockResolvedValue({ data: { access: 'fresh' } });

    await reject401()(axiosErr({ response: { status: 401 }, config: { headers: {}, url: '/x' } }));

    const requestConfig = mockTopLevelPost.mock.calls[0][2] as { timeout?: number } | undefined;
    expect(requestConfig?.timeout).toBeGreaterThan(0);
  });

  it('drops an auth breadcrumb on refresh failure (observability for the blind spot)', async () => {
    getItem.mockImplementation((k: string) =>
      Promise.resolve(k === REFRESH_TOKEN_KEY ? 'refresh-tok' : null)
    );
    mockTopLevelPost.mockRejectedValue({ isAxiosError: true, message: 'Network Error' });
    const error = axiosErr({ response: { status: 401 }, config: { headers: {}, url: '/x' } });

    await expect(reject401()(error)).rejects.toBe(error);

    const authCrumbs = (Telemetry.addBreadcrumb as jest.Mock).mock.calls.filter(
      call => (call[0] as { category?: string })?.category === 'auth'
    );
    expect(authCrumbs.length).toBeGreaterThan(0);
  });

  it('does not retry a request that was already retried (_retried guard)', async () => {
    const error = axiosErr({ response: { status: 401 }, config: { headers: {}, _retried: true } });
    await expect(reject401()(error)).rejects.toBe(error);
    expect(mockTopLevelPost).not.toHaveBeenCalled();
  });

  it('passes non-401 errors straight through', async () => {
    const error = axiosErr({ response: { status: 500 }, config: { headers: {} } });
    await expect(reject401()(error)).rejects.toBe(error);
    expect(mockTopLevelPost).not.toHaveBeenCalled();
  });
});

describe('403 interceptor — admin_token_required re-prompt vs generic 403', () => {
  it('clears the stale admin token, prompts, and retries with the new token', async () => {
    useAdminPinPromptStore.setState({ prompt: jest.fn(() => Promise.resolve('new-admin-tok')) });
    const config = { headers: {} as Record<string, string> };
    const error = axiosErr({
      response: { status: 403, data: { code: 'admin_token_required' } },
      config,
    });

    await reject403()(error);

    expect(mockClearAdminToken).toHaveBeenCalled();
    expect(useAdminPinPromptStore.getState().prompt).toHaveBeenCalled();
    expect(config.headers['X-Admin-Token']).toBe('new-admin-tok');
    expect(mockInstanceRequest).toHaveBeenCalledWith(config);
  });

  it('rejects a generic 403 (no admin_token_required code) without prompting', async () => {
    const prompt = jest.fn();
    useAdminPinPromptStore.setState({ prompt });
    const error = axiosErr({ response: { status: 403, data: {} }, config: { headers: {} } });

    await expect(reject403()(error)).rejects.toBe(error);
    expect(prompt).not.toHaveBeenCalled();
    expect(mockClearAdminToken).not.toHaveBeenCalled();
  });

  it('does not prompt when the caller opted out via silentOnAdminRequired', async () => {
    const prompt = jest.fn();
    useAdminPinPromptStore.setState({ prompt });
    const error = axiosErr({
      response: { status: 403, data: { code: 'admin_token_required' } },
      config: { headers: {}, silentOnAdminRequired: true },
    });

    await expect(reject403()(error)).rejects.toBe(error);
    expect(prompt).not.toHaveBeenCalled();
  });

  it('does not re-prompt a request already in admin-retry (_adminRetry guard)', async () => {
    const prompt = jest.fn();
    useAdminPinPromptStore.setState({ prompt });
    const error = axiosErr({
      response: { status: 403, data: { code: 'admin_token_required' } },
      config: { headers: {}, _adminRetry: true },
    });

    await expect(reject403()(error)).rejects.toBe(error);
    expect(prompt).not.toHaveBeenCalled();
  });

  it('rejects (no retry) when the user cancels the PIN prompt', async () => {
    useAdminPinPromptStore.setState({ prompt: jest.fn(() => Promise.resolve(null)) });
    const error = axiosErr({
      response: { status: 403, data: { code: 'admin_token_required' } },
      config: { headers: {} },
    });

    await expect(reject403()(error)).rejects.toBe(error);
    expect(mockInstanceRequest).not.toHaveBeenCalled();
  });

  // ERROR_MESSAGE_SWEEP #1. The `toBe(error)` identity above is now
  // load-bearing for a second reason: the cancel tag is keyed on the error
  // OBJECT (a WeakSet, not a property), so substituting a different error
  // here would silently un-silence ~30 call sites. These two cases pin the
  // contract that the tag is set on cancel and ONLY on cancel.
  it('tags the rejection as user-cancelled so apiErrorAlert stays silent', async () => {
    useAdminPinPromptStore.setState({ prompt: jest.fn(() => Promise.resolve(null)) });
    const error = axiosErr({
      response: { status: 403, data: { code: 'admin_token_required' } },
      config: { headers: {} },
    });

    await expect(reject403()(error)).rejects.toBe(error);
    expect(isAdminPinCancelled(error)).toBe(true);
  });

  it('does NOT tag a genuine 403 that never reached the prompt', async () => {
    // Generic 403 (no admin_token_required code) — a real refusal. The user
    // must still be told about this one.
    const error = axiosErr({
      response: { status: 403, data: {} },
      config: { headers: {} },
    });

    await expect(reject403()(error)).rejects.toBe(error);
    expect(isAdminPinCancelled(error)).toBe(false);
  });
});

describe('402 interceptor — subscription_lapsed entitlement flag', () => {
  it('flips the entitlement flag with the detail and still rejects on subscription_lapsed', async () => {
    const setLapsed = jest.fn();
    useEntitlementStore.setState({ setLapsed });
    const error = axiosErr({
      response: { status: 402, data: { code: 'subscription_lapsed', detail: 'Trial ended' } },
      config: { headers: {} },
    });

    await expect(reject402()(error)).rejects.toBe(error);
    expect(setLapsed).toHaveBeenCalledWith('Trial ended');
  });

  it('does not flip the flag for a 402 without the subscription_lapsed code', async () => {
    const setLapsed = jest.fn();
    useEntitlementStore.setState({ setLapsed });
    const error = axiosErr({ response: { status: 402, data: {} }, config: { headers: {} } });

    await expect(reject402()(error)).rejects.toBe(error);
    expect(setLapsed).not.toHaveBeenCalled();
  });
});

// Sweep S-06 / S-10 / S-21 (client half of the member-authz hotfix). The
// installed client sent a parent's cached 24 h admin token on every request,
// kid sessions included, and never said who was acting — so a kid could make
// itself a parent, delete itself, or complete a sibling's chore.
describe('acting profile — X-Acting-Profile and kid sessions', () => {
  afterEach(() => setActingProfile(null));

  it("names a kid's session on every request", async () => {
    setActingProfile({ id: 'kid-1', isMember: true });
    const config = await requestInterceptor()({ headers: {} });
    expect(config.headers['X-Acting-Profile']).toBe('kid-1');
  });

  it("never attaches a stored parent token to a kid's request", async () => {
    mockGetAdminToken.mockResolvedValue('cached-parent-tok');
    setActingProfile({ id: 'kid-1', isMember: true });
    const config = await requestInterceptor()({ headers: {} });
    expect(config.headers['X-Admin-Token']).toBeUndefined();
  });

  it("names a parent's session and still attaches the parent's token", async () => {
    mockGetAdminToken.mockResolvedValue('parent-tok');
    setActingProfile({ id: 'parent-1', isMember: false });
    const config = await requestInterceptor()({ headers: {} });
    expect(config.headers['X-Acting-Profile']).toBe('parent-1');
    expect(config.headers['X-Admin-Token']).toBe('parent-tok');
  });

  it('sends no acting header when no profile session is open (the picker)', async () => {
    mockGetAdminToken.mockResolvedValue('parent-tok');
    const config = await requestInterceptor()({ headers: {} });
    expect(config.headers['X-Acting-Profile']).toBeUndefined();
    expect(config.headers['X-Admin-Token']).toBe('parent-tok');
  });

  it("lets a parent step in on a kid's screen: the PIN retry drops the acting header", async () => {
    setActingProfile({ id: 'kid-1', isMember: true });
    useAdminPinPromptStore.setState({ prompt: jest.fn(() => Promise.resolve('fresh-tok')) });
    const config = { headers: { 'X-Acting-Profile': 'kid-1' } as Record<string, string> };
    const error = axiosErr({
      response: { status: 403, data: { code: 'admin_token_required' } },
      config,
    });

    await reject403()(error);

    expect(config.headers['X-Acting-Profile']).toBeUndefined();
    expect(config.headers['X-Admin-Token']).toBe('fresh-tok');
    // The retry runs back through the request interceptor; it must not put
    // the kid back on the request, nor swap out the fresh token.
    const retried = await requestInterceptor()(config);
    expect(retried.headers['X-Acting-Profile']).toBeUndefined();
    expect(retried.headers['X-Admin-Token']).toBe('fresh-tok');
  });
});
