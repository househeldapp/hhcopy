/**
 * Notifications screen — a mixed list containing an unmapped type must render
 * end-to-end without hitting the ErrorBoundary (criterion 4). This is the
 * screen-level guard for the production crash: one unknown-type row killed
 * the entire list ("something went wrong, reload app").
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';

import Notifications from '../../app/(app)/notifications';
import { useNotificationStore } from '../../src/stores/notificationStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { AppNotification, Profile } from '../../src/types';

const mk = (id: string, type: string, title: string): AppNotification =>
  ({
    id,
    type,
    title,
    body: `${title} body`,
    isRead: false,
    createdAt: new Date().toISOString(),
    data: {},
  }) as AppNotification;

const kid = { id: 'kid-1', name: 'Jack', role: 'member' } as unknown as Profile;

beforeEach(() => {
  useProfileStore.setState({ activeProfile: kid });
  useNotificationStore.setState({
    notifications: [
      mk('n1', 'chore_approved', 'Chore Approved'),
      mk('n2', 'chore_overdue', 'Missed Deadline'),
      mk('n3', 'points_adjusted', 'Points Adjusted'),
      mk('n4', 'totally_unknown_type', 'Future Thing'),
    ],
    unreadCount: 4,
    viewMode: 'time',
  });
});

describe('Notifications screen — mixed list incl. unmapped type (criterion 4)', () => {
  it('renders every row, including the unknown type, without crashing', () => {
    render(<Notifications />);
    expect(screen.getByText('Chore Approved')).toBeTruthy();
    expect(screen.getByText('Missed Deadline')).toBeTruthy();
    expect(screen.getByText('Points Adjusted')).toBeTruthy();
    expect(screen.getByText('Future Thing')).toBeTruthy();
  });
});
