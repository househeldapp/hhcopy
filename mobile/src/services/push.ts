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
import * as Sentry from '@sentry/react-native';
import { Platform } from 'react-native';
import { registerDeviceToken } from './notifications';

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

  try {
    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== 'granted') {
      return { granted: false, token: null };
    }

    const tokenResp = await Notifications.getExpoPushTokenAsync();
    const token = tokenResp.data;
    if (!token) {
      return { granted: false, token: null };
    }

    await registerDeviceToken(profileId, token, platform);
    return { granted: true, token };
  } catch (err) {
    Sentry.captureException(err, {
      level: 'warning',
      tags: { area: 'push-registration', platform: platform ?? 'unknown' },
    });
    return { granted: false, token: null };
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
