/**
 * Option C — applyPendingUpdateBeforeOnboarding (src/services/firstSessionUpdate).
 *
 * The invariants that make it safe to put in front of onboarding:
 *   1. never reloads after the deadline (a late answer is ignored),
 *   2. never throws,
 *   3. never runs where reloadAsync can't (dev, web, disabled),
 *   4. reloads only for a NEW update.
 *
 * The expo-updates surface is injected, so each test constructs the exact
 * native answer rather than relying on whatever jest-expo's stub returns.
 */
import {
  applyPendingUpdateBeforeOnboarding,
  canApplyUpdatesNow,
  FIRST_SESSION_UPDATE_DEADLINE_MS,
  type UpdatesApi,
} from '../../src/services/firstSessionUpdate';
import { Colors } from '../../src/constants';

function fakeUpdates(overrides: Partial<UpdatesApi> = {}): jest.Mocked<UpdatesApi> {
  return {
    isEnabled: true,
    checkForUpdateAsync: jest.fn(() => Promise.resolve({ isAvailable: true })),
    fetchUpdateAsync: jest.fn(() => Promise.resolve({ isNew: true })),
    reloadAsync: jest.fn(() => Promise.resolve()),
    ...overrides,
  } as jest.Mocked<UpdatesApi>;
}

/** A promise the test resolves by hand, to place an answer before/after the deadline. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

const RELEASE = { isDev: false, platform: 'ios' as const };

/** Drain the microtask queue (race + finally chains take several ticks). */
async function flush() {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

describe('canApplyUpdatesNow', () => {
  it('is true only for an enabled, non-dev, native runtime', () => {
    expect(canApplyUpdatesNow({ ...RELEASE, updates: fakeUpdates() })).toBe(true);
    expect(canApplyUpdatesNow({ ...RELEASE, platform: 'android', updates: fakeUpdates() })).toBe(
      true
    );
    expect(canApplyUpdatesNow({ ...RELEASE, isDev: true, updates: fakeUpdates() })).toBe(false);
    expect(canApplyUpdatesNow({ ...RELEASE, platform: 'web', updates: fakeUpdates() })).toBe(false);
    expect(canApplyUpdatesNow({ ...RELEASE, updates: fakeUpdates({ isEnabled: false }) })).toBe(
      false
    );
  });
});

describe('applyPendingUpdateBeforeOnboarding', () => {
  it('check → fetch → reload when a new update is published, on a splash-coloured reload screen', async () => {
    const updates = fakeUpdates();
    await expect(applyPendingUpdateBeforeOnboarding({ ...RELEASE, updates })).resolves.toBe(
      'reloading'
    );
    expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
    // The native reload screen defaults to white — between two blue launch
    // frames that is a visible flash.
    const [opts] = updates.reloadAsync.mock.calls[0];
    expect(opts?.reloadScreenOptions?.backgroundColor).toBe(Colors.splashBackground);
  });

  it('proceeds without downloading when nothing newer is published', async () => {
    const updates = fakeUpdates({
      checkForUpdateAsync: jest.fn(() => Promise.resolve({ isAvailable: false })),
    });
    await expect(applyPendingUpdateBeforeOnboarding({ ...RELEASE, updates })).resolves.toBe(
      'proceed'
    );
    expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('does not restart for a fetch that is not new (e.g. a rollback directive)', async () => {
    const updates = fakeUpdates({
      fetchUpdateAsync: jest.fn(() => Promise.resolve({ isNew: false })),
    });
    await expect(applyPendingUpdateBeforeOnboarding({ ...RELEASE, updates })).resolves.toBe(
      'proceed'
    );
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it.each([
    ['dev', { ...RELEASE, isDev: true }],
    ['web', { ...RELEASE, platform: 'web' as const }],
  ])('is inert in %s — touches nothing', async (_label, env) => {
    const updates = fakeUpdates();
    await expect(applyPendingUpdateBeforeOnboarding({ ...env, updates })).resolves.toBe('proceed');
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  it('is inert when expo-updates is disabled', async () => {
    const updates = fakeUpdates({ isEnabled: false });
    await expect(applyPendingUpdateBeforeOnboarding({ ...RELEASE, updates })).resolves.toBe(
      'proceed'
    );
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the check rejects (offline)',
      { checkForUpdateAsync: jest.fn(() => Promise.reject(new Error('Network'))) },
    ],
    ['the fetch rejects', { fetchUpdateAsync: jest.fn(() => Promise.reject(new Error('5xx'))) }],
    ['reloadAsync rejects', { reloadAsync: jest.fn(() => Promise.reject(new Error('nope'))) }],
  ])('never throws: proceeds when %s', async (_label, overrides) => {
    const updates = fakeUpdates(overrides as Partial<UpdatesApi>);
    await expect(applyPendingUpdateBeforeOnboarding({ ...RELEASE, updates })).resolves.toBe(
      'proceed'
    );
  });

  describe('the deadline', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('a check that answers AFTER the deadline is ignored — no fetch, no reload', async () => {
      const check = deferred<{ isAvailable: boolean }>();
      const updates = fakeUpdates({ checkForUpdateAsync: jest.fn(() => check.promise) });

      const outcome = applyPendingUpdateBeforeOnboarding({ ...RELEASE, updates });
      jest.advanceTimersByTime(FIRST_SESSION_UPDATE_DEADLINE_MS);
      await expect(outcome).resolves.toBe('proceed');

      // The welcome screen is up now. The late "yes" must change nothing.
      check.resolve({ isAvailable: true });
      await flush();
      expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();
      expect(updates.reloadAsync).not.toHaveBeenCalled();
    });

    it('a download that finishes AFTER the deadline never reloads', async () => {
      const fetch = deferred<{ isNew: boolean }>();
      const updates = fakeUpdates({ fetchUpdateAsync: jest.fn(() => fetch.promise) });

      const outcome = applyPendingUpdateBeforeOnboarding({ ...RELEASE, updates });
      // Let the (instant) check settle so the fetch is in flight.
      await flush();
      expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(FIRST_SESSION_UPDATE_DEADLINE_MS);
      await expect(outcome).resolves.toBe('proceed');

      fetch.resolve({ isNew: true });
      await flush();
      expect(updates.reloadAsync).not.toHaveBeenCalled();
    });

    it('a download landing in the SAME tick as the deadline does not reload', async () => {
      const fetch = deferred<{ isNew: boolean }>();
      const updates = fakeUpdates({ fetchUpdateAsync: jest.fn(() => fetch.promise) });

      const outcome = applyPendingUpdateBeforeOnboarding({ ...RELEASE, updates });
      await flush();
      // Settle the fetch first, then fire the deadline before any microtask
      // runs: Promise.race picks the fetch, so only the post-race clock check
      // stands between this and a reload under a user already on welcome.
      fetch.resolve({ isNew: true });
      jest.advanceTimersByTime(FIRST_SESSION_UPDATE_DEADLINE_MS);

      await expect(outcome).resolves.toBe('proceed');
      expect(updates.reloadAsync).not.toHaveBeenCalled();
    });

    it('a download that finishes INSIDE the deadline still reloads (the control)', async () => {
      const fetch = deferred<{ isNew: boolean }>();
      const updates = fakeUpdates({ fetchUpdateAsync: jest.fn(() => fetch.promise) });

      const outcome = applyPendingUpdateBeforeOnboarding({ ...RELEASE, updates });
      await flush();
      jest.advanceTimersByTime(FIRST_SESSION_UPDATE_DEADLINE_MS - 1);
      fetch.resolve({ isNew: true });

      await expect(outcome).resolves.toBe('reloading');
      expect(updates.reloadAsync).toHaveBeenCalledTimes(1);
    });
  });
});
