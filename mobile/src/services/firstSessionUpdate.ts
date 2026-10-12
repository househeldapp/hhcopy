/**
 * Option C — apply a pending OTA before a new user's first session.
 *
 * ★ Why this exists. Both binaries ship `EXUpdatesLaunchWaitMs = 0` /
 * `EXPO_UPDATES_LAUNCH_WAIT_MS = 0` with check-on-launch ALWAYS (read from the
 * iOS 1.0.25 archive and the Android vc7 AAB, not assumed). A fresh install
 * therefore runs the EMBEDDED bundle, downloads any OTA in the background and
 * applies it only on the next cold launch. Onboarding is the first session, so
 * without this every new user sees the binary's onboarding no matter what has
 * been published since.
 *
 * So, when there is no account yet: check → download → reload, bounded by a
 * deadline, before the welcome screen mounts.
 *
 * ★ Invariants — each one has a test in __tests__/services/firstSessionUpdate:
 *   1. Never reloads after the deadline. A late answer is ignored: the user may
 *      already be typing into onboarding, and a reload would throw that away.
 *      The native background download still applies on the next cold launch,
 *      which is exactly today's behaviour — the worst case is no change.
 *   2. Never throws. Every failure (offline, server error, timeout, disabled
 *      module) resolves to 'proceed'.
 *   3. Never runs where reloadAsync can't: dev, web, or expo-updates disabled.
 *   4. Reloads only for a NEW update. A rollback directive or an update that
 *      failed to launch before is not a reason to restart.
 *
 * ★ No reload loop. If a downloaded update crashes on launch, expo-updates'
 * error recovery marks it failed and relaunches the previous bundle — and its
 * CheckForUpdateProcedure then reports that same update as NOT available
 * (`updatePreviouslyFailed`), on iOS and Android alike. So this cannot fetch
 * and reload the same broken update twice; nothing has to be persisted here.
 * (A persisted marker would have been wrong anyway: SecureStore is the iOS
 * Keychain, which survives uninstall, so a reinstall would inherit it.)
 *
 * ★ No duplicated download. Native queues JS check/fetch calls on the same
 * serial executor as the launch-time startup procedure, so the check below
 * waits for the background download already in flight instead of racing it,
 * and the fetch finds the assets already on disk.
 */
import { Platform } from 'react-native';
import * as Updates from 'expo-updates';

import { Colors } from '../constants';

/** Total budget for check + download, from the moment the check starts. */
export const FIRST_SESSION_UPDATE_DEADLINE_MS = 8_000;

export type FirstSessionUpdateOutcome =
  /** Go on to onboarding with the bundle that is running now. */
  | 'proceed'
  /** reloadAsync was called; the JS runtime is being replaced. */
  | 'reloading';

/** The slice of expo-updates this uses — injectable so tests drive every branch. */
export interface UpdatesApi {
  isEnabled: boolean;
  checkForUpdateAsync: () => Promise<{ isAvailable: boolean }>;
  fetchUpdateAsync: () => Promise<{ isNew: boolean }>;
  reloadAsync: (options?: { reloadScreenOptions?: Updates.ReloadScreenOptions }) => Promise<void>;
}

interface Options {
  updates?: UpdatesApi;
  deadlineMs?: number;
  isDev?: boolean;
  platform?: typeof Platform.OS;
}

// Splash parity during the restart: the native reload screen defaults to
// white, which would flash between the blue launch frame and the blue launch
// frame of the reloaded bundle.
const RELOAD_SCREEN: Updates.ReloadScreenOptions = {
  backgroundColor: Colors.splashBackground,
  spinner: { enabled: true, color: Colors.splashForeground, size: 'large' },
};

const TIMED_OUT = Symbol('timed-out');

function withDeadline<T>(work: Promise<T>, deadlineAt: number): Promise<T | typeof TIMED_OUT> {
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) return Promise.resolve(TIMED_OUT);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>(resolve => {
    timer = setTimeout(() => resolve(TIMED_OUT), remaining);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export function canApplyUpdatesNow({
  updates = Updates,
  isDev = __DEV__,
  platform = Platform.OS,
}: Options = {}): boolean {
  return platform !== 'web' && !isDev && updates.isEnabled === true;
}

export async function applyPendingUpdateBeforeOnboarding(
  options: Options = {}
): Promise<FirstSessionUpdateOutcome> {
  const { updates = Updates, deadlineMs = FIRST_SESSION_UPDATE_DEADLINE_MS } = options;
  if (!canApplyUpdatesNow(options)) return 'proceed';

  const deadlineAt = Date.now() + deadlineMs;
  try {
    const check = await withDeadline(updates.checkForUpdateAsync(), deadlineAt);
    if (check === TIMED_OUT || !check.isAvailable) return 'proceed';

    const fetched = await withDeadline(updates.fetchUpdateAsync(), deadlineAt);
    if (fetched === TIMED_OUT || !fetched.isNew) return 'proceed';

    // ★ Re-check the clock: the fetch can resolve in the same tick the deadline
    // fires, and the race above may have picked the fetch. Past the deadline
    // the welcome screen may already be up — never restart under the user.
    if (Date.now() >= deadlineAt) return 'proceed';

    await updates.reloadAsync({ reloadScreenOptions: RELOAD_SCREEN });
    return 'reloading';
  } catch {
    // Offline, a server error, or reloadAsync refusing — all of them mean
    // "carry on with what's running". The background download (if any) still
    // lands on the next cold launch.
    return 'proceed';
  }
}
