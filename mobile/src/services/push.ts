/**
 * Expo push permission + token registration.
 *
 * Called from profile-select once a profile picks "Enable notifications."
 * Wraps the native permission round-trip and pushes the resulting Expo
 * token to the backend so server-side fan-out can find this device.
 *
 * Failures are non-fatal. Sentry captures the underlying error, but the
 * caller never gets thrown at — losing push doesn't break the app.
 */

import * as Notifications from 'expo-notifications';
import { addBreadcrumb, captureException, captureMessage } from './telemetry';
import { Platform } from 'react-native';
import { registerDeviceToken, deregisterDeviceToken } from './notifications';

type DeviceTokenPlatform = 'ios' | 'android' | 'web';

function currentPlatform(): DeviceTokenPlatform | null {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  if (Platform.OS === 'web') return 'web';
  return null;
}

export interface RegisterResult {
  granted: boolean;
  token: string | null;
}

/**
 * Request OS notification permission (if not already determined), fetch the
 * Expo push token, and POST it to the backend. Web platform is skipped —
 * Expo push doesn't deliver to web.
 *
 * Returns `granted: false` if the user denied OS permission OR the token
 * couldn't be obtained. The caller decides what to do (typically: continue
 * navigation regardless — push is a best-effort UX layer).
 */
export async function registerForPushNotificationsAsync(
  profileId: string
): Promise<RegisterResult> {
  const platform = currentPlatform();
  if (platform === null || platform === 'web') {
    return { granted: false, token: null };
  }

  // Breadcrumb on every attempt. Push died silently for the whole life of
  // the app because nothing measured registration — this makes the next
  // silent break visible in Sentry instead of via a confused smoke test.
  addBreadcrumb({
    category: 'push',
    level: 'info',
    message: 'push-register attempt',
    data: { platform },
  });

  try {
    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    // Only "undetermined" should trigger the OS prompt. If the user already
    // denied, re-requesting is pointless (iOS won't re-show it) and just
    // nags every launch — the in-app notification-settings toggle is their
    // re-entry path.
    if (status === 'undetermined') {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== 'granted') {
      return { granted: false, token: null };
    }

    const tokenResp = await Notifications.getExpoPushTokenAsync();
    const token = tokenResp.data;
    if (!token) {
      // Permission granted but no token came back — a silent-failure surface.
      // Capture so it's visible rather than swallowed.
      captureMessage('push: token fetch returned empty', 'warning');
      return { granted: false, token: null };
    }

    await registerDeviceToken(profileId, token, platform);
    return { granted: true, token };
  } catch (err) {
    captureException(err, {
      level: 'warning',
      tags: { area: 'push-registration', platform: platform ?? 'unknown' },
    });
    return { granted: false, token: null };
  }
}

/**
 * Session-scoped registration entry point for the authenticated app shell.
 *
 * Registration is a DEVICE CAPABILITY, not a user preference — it must run
 * for every authenticated session regardless of `notifications_enabled`
 * (which stays a server-side SEND gate, default-true, and is unchanged).
 * The (app) layout calls this on mount / active-profile change.
 *
 * The session set dedupes so re-renders and profile re-selects don't re-run
 * the permission/token round-trip; it resets on cold start, so a denied user
 * is re-checked at most once per app session ("once per session is plenty").
 */
const attemptedThisSession = new Set<string>();

export async function registerActiveProfileForPush(profileId: string): Promise<void> {
  if (!profileId || attemptedThisSession.has(profileId)) {
    return;
  }
  attemptedThisSession.add(profileId);
  await registerForPushNotificationsAsync(profileId);
}

export interface DeregisterDevicePushOpts {
  // Explicit JWT for the deregister call. auth.logout clears SecureStore
  // BEFORE firing this (local-first sign-out), so the api client can no
  // longer attach the token itself — the caller captures it pre-clear and
  // hands it over here.
  accessToken?: string | null;
  timeoutMs?: number;
}

/**
 * Deregister this device's push token on logout (defense-in-depth for the
 * cross-household leak). Must run under a valid JWT — the caller
 * (auth.logout) captures the token before clearing SecureStore and passes it
 * via opts. Best-effort: a failure never blocks logout, and the next login
 * re-registers regardless.
 *
 * Also resets the per-session dedupe set so the next account that logs in on
 * this device re-runs registration instead of being skipped.
 */
export async function deregisterDevicePush(opts?: DeregisterDevicePushOpts): Promise<void> {
  attemptedThisSession.clear();
  const platform = currentPlatform();
  if (platform === null || platform === 'web') {
    return;
  }
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      return;
    }
    const tokenResp = await Notifications.getExpoPushTokenAsync();
    if (tokenResp.data) {
      await deregisterDeviceToken(tokenResp.data, opts);
    }
  } catch (err) {
    captureException(err, {
      level: 'warning',
      tags: { area: 'push-deregistration', platform: platform ?? 'unknown' },
    });
  }
}

/**
 * Threshold helper for the single-re-prompt UX rule.
 *
 * Logic:
 *   - count 0 or undefined → never asked, show the prompt
 *   - count >= 2          → stop asking, ever
 *   - count === 1         → show again if 14+ days have passed since
 *                           the first dismissal
 *
 * `notificationsEnabled === true` short-circuits to false — the user has
 * already opted in and there is nothing to ask.
 */
export function shouldShowNotificationPrompt(profile: {
  notificationsEnabled: boolean;
  notificationPromptCount?: number;
  notificationPromptDismissedAt?: string | null;
}): boolean {
  if (profile.notificationsEnabled) return false;
  const count = profile.notificationPromptCount ?? 0;
  if (count === 0) return true;
  if (count >= 2) return false;
  const dismissedAt = profile.notificationPromptDismissedAt;
  if (!dismissedAt) return true;
  const elapsedMs = Date.now() - new Date(dismissedAt).getTime();
  return elapsedMs >= 14 * 24 * 60 * 60 * 1000;
}
