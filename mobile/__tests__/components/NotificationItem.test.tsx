/**
 * NotificationItem — icon-map totality (crash recon: unmapped types).
 *
 * Production bug: ICON_MAP[notification.type] returned undefined for backend
 * types the mobile union never learned (chore_overdue / reward_due /
 * trial_ending, Phase-2 #370 + trial handling) and `iconConfig.name` threw,
 * killing the whole notifications screen via the root ErrorBoundary. The
 * mapper blind-casts `n.type as NotificationType`, so unknown strings reach
 * this renderer at runtime — it must be total: mapped types get their icon,
 * anything else gets DEFAULT_ICON, and NOTHING crashes.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Ionicons } from '@expo/vector-icons';
import { NotificationItem } from '../../src/components/notifications/NotificationItem';
import type { AppNotification } from '../../src/types';

const mk = (type: string): AppNotification =>
  ({
    id: 'n1',
    type,
    title: 'Title text',
    body: 'Body text',
    isRead: false,
    createdAt: new Date().toISOString(),
    data: {},
  }) as AppNotification;

const renderedIconName = () => (screen.UNSAFE_getByType(Ionicons).props as { name: string }).name;

describe('NotificationItem — previously-crashing backend types (criterion 1)', () => {
  it.each([
    ['chore_overdue', 'alarm'],
    ['reward_due', 'gift'],
    ['trial_ending', 'card'],
  ])('renders a %s notification with the %s icon (no crash)', (type, icon) => {
    render(<NotificationItem notification={mk(type)} />);
    expect(screen.getByText('Title text')).toBeTruthy();
    expect(screen.getByText('Body text')).toBeTruthy();
    expect(renderedIconName()).toBe(icon);
  });
});

describe('NotificationItem — unknown-type fallback (criterion 2, the crash-class guard)', () => {
  it('renders an unmapped future type with title+body and the DEFAULT_ICON, without crashing', () => {
    render(<NotificationItem notification={mk('some_future_type_v99')} />);
    expect(screen.getByText('Title text')).toBeTruthy();
    expect(screen.getByText('Body text')).toBeTruthy();
    expect(renderedIconName()).toBe('notifications');
  });
});

describe('NotificationItem — existing mapped types unchanged (criterion 3)', () => {
  it.each([
    ['points_adjusted', 'swap-vertical'],
    ['chore_pending', 'time'],
    ['chore_approved', 'checkmark-circle'],
    ['custom_alert', 'megaphone'],
  ])('renders %s with its established %s icon', (type, icon) => {
    render(<NotificationItem notification={mk(type)} />);
    expect(renderedIconName()).toBe(icon);
  });
});
