/**
 * G-PLAY-PAUSE (2026-10-14, Play-installed 1.0.15 on `househeld_play`): the S-40
 * time limit told parents "Checkout Not Completed" while the checkout opened.
 *
 * What the device showed: Play's "Leaving HouseHeld" sheet stayed up for 2½
 * minutes with the app on "Opening secure checkout…" behind it (the limit had
 * passed but was waiting for the foreground). The parent pressed Continue and
 * Chrome opened the Stripe checkout. Coming back to the app, AppState turned
 * 'active' BEFORE Play Billing delivered the launch result: the result reaches
 * the app only through Play's proxy activity, as the app's task resumes. That
 * 'active' fired the waiting limit, so TIMED_OUT won the race, and the app
 * said "Checkout Not Completed" while the Stripe page stood open. A parent
 * could pay while the app said it failed.
 *
 * (Corrected 2026-10-14. This comment first said the app was briefly active
 * as Play's sheet closed. The 1.0.16 logs show no resume there: the activity
 * goes straight from paused to hidden as Chrome opens. The ordering below,
 * 'active' then Play's result, models the return, which is where it happens.)
 *
 * The rule now: once Play's hand-off has begun (launchExternalLinkAndroid has
 * been called), the limit can never fail the attempt. Only Play's own answer
 * can. The limit still guards the three steps before it, which run in the
 * foreground with no Play screen up.
 */
import { AppState, Platform } from 'react-native';
// jest.mock calls below are hoisted above these imports by babel-jest.
import * as IAP from 'expo-iap';
import { api } from '../../src/services/api';
import {
  launchPlayLinkOut,
  PLAY_LINK_OUT_TIME_LIMIT_MS,
  resetPlayLinkOutConnection,
} from '../../src/services/playLinkOut';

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

const URI = 'https://app.househeld.app/checkout?c=abc';
const init = IAP.initConnection as jest.Mock;
const availability = IAP.isBillingProgramAvailableAndroid as jest.Mock;
const mint = IAP.createBillingProgramReportingDetailsAndroid as jest.Mock;
const launch = IAP.launchExternalLinkAndroid as jest.Mock;
const post = api.post as jest.Mock;

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let appStateListeners: ((s: string) => void)[] = [];
function emitAppState(state: 'active' | 'background') {
  Object.defineProperty(AppState, 'currentState', { value: state, configurable: true });
  appStateListeners.forEach(l => l(state));
}

async function flush() {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  resetPlayLinkOutConnection();
  Platform.OS = 'android';
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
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
  availability.mockResolvedValue({ isAvailable: true });
  mint.mockResolvedValue({ externalTransactionToken: 'ett_1' });
  post.mockResolvedValue({ data: {} });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('★ the exact race: the app turns active on return, THEN Play reports the launch', async () => {
  const parentAnswers = deferred<boolean>();
  launch.mockReturnValue(parentAnswers.promise);
  const p = launchPlayLinkOut(URI);
  await flush();
  expect(launch).toHaveBeenCalledTimes(1); // the hand-off has begun

  emitAppState('background'); // Play's "Leaving HouseHeld" sheet is up
  await jest.advanceTimersByTimeAsync(150_000); // 2½ minutes, as on the device

  emitAppState('active'); // the parent comes back to the app
  await flush();
  parentAnswers.resolve(true); // ...then Play's result arrives via its proxy activity

  await expect(p).resolves.toEqual({ ok: true });
});

it('the same race when the app never registered as backgrounded (the limit ran out in front)', async () => {
  const parentAnswers = deferred<boolean>();
  launch.mockReturnValue(parentAnswers.promise);
  const p = launchPlayLinkOut(URI);
  await flush();

  await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS * 3);
  parentAnswers.resolve(true);

  await expect(p).resolves.toEqual({ ok: true });
});

it("a real refusal after the hand-off still fails: Play's answer decides, not the clock", async () => {
  const parentAnswers = deferred<boolean>();
  launch.mockReturnValue(parentAnswers.promise);
  const p = launchPlayLinkOut(URI);
  await flush();
  emitAppState('background');
  await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS * 2);
  emitAppState('active');

  parentAnswers.reject(new Error('cancelled on Play screen'));
  await expect(p).resolves.toEqual({ ok: false, reason: 'launch-failed' });
});

it('control: before the hand-off the limit still fails a hung step, and the launch never starts', async () => {
  post.mockImplementation(() => new Promise(() => {})); // the token POST never answers
  const p = launchPlayLinkOut(URI);
  await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS);

  await expect(p).resolves.toEqual({ ok: false, reason: 'timed-out' });
  expect(launch).not.toHaveBeenCalled();
});

it('no timer or listener is left behind after a hand-off', async () => {
  const parentAnswers = deferred<boolean>();
  launch.mockReturnValue(parentAnswers.promise);
  const p = launchPlayLinkOut(URI);
  await flush();
  emitAppState('background');
  await jest.advanceTimersByTimeAsync(PLAY_LINK_OUT_TIME_LIMIT_MS * 2);
  emitAppState('active');
  parentAnswers.resolve(true);
  await p;

  expect(jest.getTimerCount()).toBe(0);
  expect(appStateListeners).toHaveLength(0);
});
