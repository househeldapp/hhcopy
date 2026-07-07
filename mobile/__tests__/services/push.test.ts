import * as Notifications from 'expo-notifications';
import * as Sentry from '../../src/services/telemetry';
import {
  registerForPushNotificationsAsync,
  registerActiveProfileForPush,
} from '../../src/services/push';
import { registerDeviceToken } from '../../src/services/notifications';

jest.mock('../../src/services/notifications', () => ({
  registerDeviceToken: jest.fn(() => Promise.resolve()),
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
    getPerms.mockResolvedValue({ status: 'denied' });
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

describe('registerActiveProfileForPush — once per session', () => {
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
