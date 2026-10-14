/**
 * S-40: one time limit over Android's four Play link-out steps (connect →
 * availability → token → launch), so the parent always gets an answer instead
 * of "Opening secure checkout…" forever.
 *
 * Each step is made to hang in turn with a promise that never settles, the way
 * a Play call that never answers does. The limit must:
 *   - end on `timed-out`, the fail-closed outcome the screens already render;
 *   - ★ never start a later step once it has fired. Above all, never launch
 *     after the parent has been told it failed. A step that finishes late must
 *     not drag the sequence on into the launch;
 *   - not fire while the app is in the background during steps 1–3;
 *   - ★ never fail the attempt once step 4 has been handed to Play: Play's own
 *     answer decides from there (G-PLAY-PAUSE; see playLinkOutHandoffRace);
 *   - not fire early: a slow path that finishes inside the limit still opens.
 *
 * Every "never launched" assertion is paired with a control that DOES launch,
 * so it can't pass against a module that never launches at all.
 */
import { AppState, Platform } from 'react-native';

jest.mock('expo-iap', () => ({
  initConnection: jest.fn(),
  isBillingProgramAvailableAndroid: jest.fn(),
  createBillingProgramReportingDetailsAndroid: jest.fn(),
  launchExternalLinkAndroid: jest.fn(),
}));
jest.mock('../../src/services/api', () => ({ api: { post: jest.fn() } }));
jest.mock('../../src/services/telemetry', () => ({
  captureException: jest.fn(),
  addBreadcrumb: jest.fn(),
}));

import * as IAP from 'expo-iap';
import { api } from '../../src/services/api';
import { captureException } from '../../src/services/telemetry';
import {
  launchPlayLinkOut,
  PLAY_LINK_OUT_TIME_LIMIT_MS,
  resetPlayLinkOutConnection,
} from '../../src/services/playLinkOut';

const URI = 'https://app.househeld.app/checkout?c=abc';

const init = IAP.initConnection as jest.Mock;
const availability = IAP.isBillingProgramAvailableAndroid as jest.Mock;
const mint = IAP.createBillingProgramReportingDetailsAndroid as jest.Mock;
const launch = IAP.launchExternalLinkAndroid as jest.Mock;
const post = api.post as jest.Mock;
const capture = captureException as jest.Mock;

/** A promise the test settles by hand, standing in for a Play call. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

const never = () => new Promise<never>(() => {});

let appStateListeners: ((s: string) => void)[] = [];
function setAppState(state: 'active' | 'background') {
  Object.defineProperty(AppState, 'currentState', { value: state, configurable: true });
}
function emitAppState(state: 'active' | 'background') {
  setAppState(state);
  appStateListeners.forEach(l => l(state));
}

/** Let every queued microtask (awaits inside the module) run. */
async function flush() {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  resetPlayLinkOutConnection();
  Platform.OS = 'android';
  setAppState('active');
  appStateListeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _type: string,
    listener: (s: string) => void
  ) => {
    appStateListeners.push(listener);
    return {
      remove: () => {
        appStateListeners = appStateListeners.filter(l => l !== listener);
      },
    };
  }) as never);

  init.mockResolvedValue(undefined);
  availability.mockResolvedValue({ billingProgram: 'external-content-link', isAvailable: true });
  mint.mockResolvedValue({
    billingProgram: 'external-content-link',
    externalTransactionToken: 'ett_1',
  });
  post.mockResolvedValue({ data: {} });
  launch.mockResolvedValue(true);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Start a link-out and record when (and with what) it settles. */
function start() {
  const settled: { result?: unknown } = {};
  const p = launchPlayLinkOut(URI).then(r => {
    settled.result = r;
    return r;
  });
  return { p, settled };
}

describe('control: a healthy link-out', () => {
  it('opens without waiting on the limit', async () => {
    const { p } = start();
    await expect(p).resolves.toEqual({ ok: true });
    expect(launch).toHaveBeenCalledTimes(1);
  });

  it('a slow path that finishes just inside the limit still opens', async () => {
    const slow = deferred<{ isAvailable: boolean }>();
    availability.mockReturnValue(slow.promise);
    const { p, settled } = start();

    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS - 100);
    expect(settled.result).toBeUndefined();
    slow.resolve({ isAvailable: true });

    await expect(p).resolves.toEqual({ ok: true });
    expect(launch).toHaveBeenCalledTimes(1);
  });

  it('leaves no timer or listener behind', async () => {
    await start().p;
    expect(jest.getTimerCount()).toBe(0);
    expect(appStateListeners).toHaveLength(0);
  });
});

describe('each step hanging ends on timed-out, and nothing after it runs', () => {
  it('step 1 — connect never answers', async () => {
    init.mockImplementation(never);
    const { p, settled } = start();

    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS - 1);
    expect(settled.result).toBeUndefined();
    await jest.advanceTimersByTimeAsync(1);

    await expect(p).resolves.toEqual({ ok: false, reason: 'timed-out' });
    expect(availability).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });

  it('step 2 — availability never answers', async () => {
    availability.mockImplementation(never);
    const { p } = start();
    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS);

    await expect(p).resolves.toEqual({ ok: false, reason: 'timed-out' });
    expect(mint).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });

  it('step 3 — the token POST never answers', async () => {
    post.mockImplementation(never);
    const { p } = start();
    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS);

    await expect(p).resolves.toEqual({ ok: false, reason: 'timed-out' });
    expect(launch).not.toHaveBeenCalled();
  });

  it('step 4 — once Play has the launch, the limit no longer decides (hardware Back is the way out)', async () => {
    launch.mockImplementation(never);
    const { p, settled } = start();
    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS * 4);

    expect(launch).toHaveBeenCalledTimes(1);
    expect(settled.result).toBeUndefined();
    void p;
  });
});

describe('★ a step that finishes AFTER the limit never leads to a launch', () => {
  it('availability answers late: no token, no launch', async () => {
    const late = deferred<{ isAvailable: boolean }>();
    availability.mockReturnValue(late.promise);
    const { p } = start();
    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS);
    await expect(p).resolves.toEqual({ ok: false, reason: 'timed-out' });

    late.resolve({ isAvailable: true });
    await flush();
    await jest.runAllTimersAsync();

    expect(mint).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });

  it('the token is stored late: still no launch', async () => {
    const late = deferred<{ data: object }>();
    post.mockReturnValue(late.promise);
    const { p } = start();
    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS);
    await expect(p).resolves.toEqual({ ok: false, reason: 'timed-out' });

    late.resolve({ data: {} });
    await flush();
    await jest.runAllTimersAsync();

    expect(launch).not.toHaveBeenCalled();
  });

  it('a launch Play accepts after a long wait is a success, never a late-launch error', async () => {
    const late = deferred<boolean>();
    launch.mockReturnValue(late.promise);
    const { p } = start();
    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS * 2);

    late.resolve(true);
    await expect(p).resolves.toEqual({ ok: true });
    expect(capture).not.toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ tags: { area: 'play-link-out', step: 'late-launch' } })
    );
  });
});

describe('the limit does not run out in the background', () => {
  it("Play's own screen is in front: the parent's answer decides, however long it takes", async () => {
    const parentAnswers = deferred<boolean>();
    launch.mockReturnValue(parentAnswers.promise);
    const { p, settled } = start();
    await flush();
    emitAppState('background'); // Play's screen takes the foreground

    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS * 4);
    expect(settled.result).toBeUndefined();

    parentAnswers.resolve(true);
    await expect(p).resolves.toEqual({ ok: true });
    expect(appStateListeners).toHaveLength(0);
  });

  it('back in front with a step BEFORE the hand-off still unfinished: timed-out then', async () => {
    post.mockImplementation(never);
    const { p, settled } = start();
    await flush();
    emitAppState('background');

    await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS * 2);
    expect(settled.result).toBeUndefined();

    emitAppState('active');
    await expect(p).resolves.toEqual({ ok: false, reason: 'timed-out' });
  });
});
