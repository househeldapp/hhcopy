/**
 * QA-9 #4 — the bell badge (TabHeader unreadCount from notificationStore) went
 * stale because the notifications screen loaded only on MOUNT (useEffect), never
 * on re-focus. Fix: reload via useFocusEffect (mirror Home), so returning to the
 * screen refreshes the unread count.
 *
 * The mocked useFocusEffect is a spy that also runs the callback as an effect —
 * so we assert BOTH that the screen registered a focus effect (the fix; the old
 * mount-only useEffect never calls expo-router's useFocusEffect) AND that it
 * reloads for the active profile.
 */
import { render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    useRouter: () => ({
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      navigate: jest.fn(),
    }),
    useFocusEffect: jest.fn((cb: () => void) => React.useEffect(cb, [])),
    usePathname: () => '/notifications',
  };
});

import { useFocusEffect } from 'expo-router';
import NotificationsScreen from '../../app/(app)/notifications';
import { useNotificationStore, useProfileStore } from '../../src/stores';

describe('Notifications — bell badge refresh on focus (QA-9 #4)', () => {
  it('reloads via useFocusEffect so the unread badge is fresh on return', async () => {
    const load = jest.fn(() => Promise.resolve());
    useNotificationStore.setState({ loadFromApi: load });
    useProfileStore.setState({
      activeProfile: { id: 'p1', name: 'Dad', role: 'admin' },
    } as never);

    render(<NotificationsScreen />);

    expect(useFocusEffect).toHaveBeenCalled();
    await waitFor(() => expect(load).toHaveBeenCalledWith('p1'));
  });
});
