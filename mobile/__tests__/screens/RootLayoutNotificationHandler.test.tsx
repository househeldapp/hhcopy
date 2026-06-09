/**
 * PR-FIX-PUSH (1) — the root layout must register a foreground notification
 * handler at module scope. Without one, expo-notifications suppresses every
 * push that arrives while the app is open (iOS shows nothing) — push looked
 * broken whenever the app was foregrounded at delivery time, even though
 * the server → Expo → APNs pipe was healthy.
 */
import * as Notifications from 'expo-notifications';

import '../../app/_layout';

describe('Root layout — foreground push presentation (PR-FIX-PUSH)', () => {
  it('registers a handler that presents banner + list + sound in the foreground', async () => {
    const mock = Notifications.setNotificationHandler as jest.Mock;
    expect(mock).toHaveBeenCalled();

    const handler = mock.mock.calls[0][0];
    const behavior = await handler.handleNotification();
    expect(behavior).toEqual(
      expect.objectContaining({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
      })
    );
  });
});
