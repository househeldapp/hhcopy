import * as Notifications from 'expo-notifications';
import * as Sentry from '../../src/services/telemetry';
import {
  registerForPushNotificationsAsync,
  registerActiveProfileForPush,
  deregisterDevicePush,
} from '../../src/services/push';
import { registerDeviceToken } from '../../src/services/notifications';

jest.mock('../../src/services/notifications', () => ({
  registerDeviceToken: jest.fn(() => Promise.resolve()),
  deregisterDeviceToken: jest.fn(() => Promise.resolve()),
}));

const getPerms = Notifications.getPermissionsAsync as jest.Mock;
const reqPerms = Notifications.requestPermissionsAsync as jest.Mock;
const getToken = Notifications.getExpoPushTokenAsync as jest.Mock;
const breadcrumb = Sentry.addBreadcrumb as jest.Mock;
const capture = Sentry.captureException as jest.Mock;
const captureMsg = Sentry.captureMessage as jest.Mock;
const upload = registerDeviceToken as jest.Mock;

describe('registerForPushNotificationsAsync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getPerms.mockResolvedValue({ status: 'granted' });
    reqPerms.mockResolvedValue({ status: 'granted' });
    getToken.mockResolvedValue({ data: 'ExponentPushToken[abc]' });
    upload.mockResolvedValue(undefined);
  });

  it('leaves a register-attempt breadcrumb so the next silent break is visible', async () => {
    await registerForPushNotificationsAsync('p1');
    expect(breadcrumb).toHaveBeenCalledWith(expect.objectContaining({ category: 'push' }));
  });

  it('does NOT re-request permission when already denied (no per-launch nag)', async () => {
    // A real refusal: the OS won't show the prompt again.
    getPerms.mockResolvedValue({ status: 'denied', canAskAgain: false });
    const result = await registerForPushNotificationsAsync('p1');
    expect(reqPerms).not.toHaveBeenCalled();
    expect(result).toEqual({ granted: false, token: null });
  });

  it('requests permission only when undetermined, then uploads the token', async () => {
    getPerms.mockResolvedValue({ status: 'undetermined' });
    reqPerms.mockResolvedValue({ status: 'granted' });
    const result = await registerForPushNotificationsAsync('p1');
    expect(reqPerms).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledWith('p1', 'ExponentPushToken[abc]', 'ios');
    expect(result.granted).toBe(true);
  });

  // Sweep S-34: Android 13+ reports a never-asked POST_NOTIFICATIONS as
  // 'denied' with canAskAgain: true — never 'undetermined'. Asking only on
  // 'undetermined' meant Android users were never prompted.
  it('asks on Android when the permission was never asked (denied, canAskAgain)', async () => {
    getPerms.mockResolvedValue({ status: 'denied', canAskAgain: true });
    reqPerms.mockResolvedValue({ status: 'granted' });
    const result = await registerForPushNotificationsAsync('p1');
    expect(reqPerms).toHaveBeenCalledTimes(1);
    expect(result.granted).toBe(true);
  });

  it('captures telemetry when the token fetch yields no token (silent-failure surface)', async () => {
    getToken.mockResolvedValue({ data: null });
    const result = await registerForPushNotificationsAsync('p1');
    expect(captureMsg).toHaveBeenCalled();
    expect(result).toEqual({ granted: false, token: null });
  });

  it('captures the exception when the token upload fails', async () => {
    upload.mockRejectedValue(new Error('network'));
    const result = await registerForPushNotificationsAsync('p1');
    expect(capture).toHaveBeenCalled();
    expect(result.granted).toBe(false);
  });
});

describe('registerActiveProfileForPush — consecutive same-profile dedupe', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getPerms.mockResolvedValue({ status: 'granted' });
    getToken.mockResolvedValue({ data: 'ExponentPushToken[abc]' });
    upload.mockResolvedValue(undefined);
  });

  it('registers a profile once and skips repeat calls within the same session', async () => {
    await registerActiveProfileForPush('session-profile-A');
    await registerActiveProfileForPush('session-profile-A');
    expect(getPerms).toHaveBeenCalledTimes(1);
  });

  it('registers a different profile that has not been seen this session', async () => {
    await registerActiveProfileForPush('session-profile-B');
    expect(getPerms).toHaveBeenCalledTimes(1);
  });
});

/**
 * Push-token rebind gap (project_admin_send_notification recon): the token
 * is bound one-to-one to the ACTIVE profile server-side (last write wins),
 * so the dedupe must key on "active profile changed", not "attempted this
 * session" — the old Set left kid → admin → kid bound to the admin until a
 * cold restart and the kid silently got no pushes.
 */
describe('registerActiveProfileForPush — rebinds on profile switch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getPerms.mockResolvedValue({ status: 'granted' });
    getToken.mockResolvedValue({ data: 'ExponentPushToken[abc]' });
    upload.mockResolvedValue(undefined);
  });

  it('criterion 1: kid → admin → kid rebinds the token to the kid on the switch back', async () => {
    await registerActiveProfileForPush('rebind-kid');
    await registerActiveProfileForPush('rebind-admin');
    await registerActiveProfileForPush('rebind-kid');
    expect(upload).toHaveBeenCalledTimes(3);
    expect(upload).toHaveBeenNthCalledWith(3, 'rebind-kid', 'ExponentPushToken[abc]', 'ios');
  });

  it('criterion 2: the same profile re-entering the shell does not re-register (dedupe intact)', async () => {
    await registerActiveProfileForPush('rebind-same');
    await registerActiveProfileForPush('rebind-same');
    await registerActiveProfileForPush('rebind-same');
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('criterion 3: rebind keys on active-profile-changed, not session-attempted', async () => {
    await registerActiveProfileForPush('rebind-a');
    await registerActiveProfileForPush('rebind-b');
    await registerActiveProfileForPush('rebind-b'); // no change — skipped
    await registerActiveProfileForPush('rebind-a'); // changed — rebinds despite earlier attempt
    expect(upload.mock.calls.map(c => c[0])).toEqual(['rebind-a', 'rebind-b', 'rebind-a']);
  });

  it('logout resets the marker so the next login re-registers the same profile', async () => {
    await registerActiveProfileForPush('rebind-relogin');
    await deregisterDevicePush();
    await registerActiveProfileForPush('rebind-relogin');
    expect(upload).toHaveBeenCalledTimes(2);
  });
});
