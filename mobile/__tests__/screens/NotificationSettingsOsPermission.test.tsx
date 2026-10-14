/**
 * Sweep S-34 — Notification Settings showed "Notifications on" while the
 * phone had never granted (Android 13+: never even asked) the OS permission,
 * so nothing could arrive. The screen now says so and offers the way out.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { Linking } from 'react-native';

import MyNotificationSettings from '../../app/(app)/notification-settings';
import { useProfileStore } from '../../src/stores';

jest.mock('../../src/services/push', () => ({
  __esModule: true,
  registerForPushNotificationsAsync: jest.fn(() => Promise.resolve({ granted: true, token: 't' })),
}));

const getPerms = Notifications.getPermissionsAsync as jest.Mock;

const emma = {
  id: 'emma',
  name: 'Emma',
  role: 'member',
  avatarUrl: null,
  avatarColor: null,
  notificationsEnabled: true,
} as never;

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({
    activeProfile: emma,
    profiles: [emma],
    setNotificationsEnabled: jest.fn(() => Promise.resolve()),
    setNotificationPermission: jest.fn(),
  } as never);
});

describe('Notification Settings — the phone permission', () => {
  it('offers "Allow notifications" when the phone can still ask (Android never-asked)', async () => {
    getPerms.mockResolvedValue({ status: 'denied', canAskAgain: true });
    render(<MyNotificationSettings />);
    expect(await screen.findByText('Allow notifications')).toBeTruthy();
  });

  it("sends the parent to Settings when the phone won't ask again", async () => {
    getPerms.mockResolvedValue({ status: 'denied', canAskAgain: false });
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    render(<MyNotificationSettings />);
    fireEvent.press(await screen.findByText('Open Settings'));
    expect(openSettings).toHaveBeenCalled();
  });

  it('says nothing extra once the phone allows notifications', async () => {
    getPerms.mockResolvedValue({ status: 'granted', canAskAgain: true });
    render(<MyNotificationSettings />);
    await waitFor(() => expect(getPerms).toHaveBeenCalled());
    expect(screen.queryByText('Allow notifications')).toBeNull();
    expect(screen.queryByText('Open Settings')).toBeNull();
  });
});
