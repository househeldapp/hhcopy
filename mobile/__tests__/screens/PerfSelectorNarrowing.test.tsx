/**
 * Perf PR 3 — Fix #6: whole-store Zustand subscriptions narrowed to field
 * selectors on (admin)/_layout, profile-select, and the profile tab
 * (acceptance criterion 1).
 *
 * The regression these tests exist to catch is STALENESS: narrowing a
 * subscription too far leaves a screen frozen on old data. Each changed
 * site is driven through a store write to the fields it still uses and
 * must visibly update.
 */
import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react-native';

jest.mock('../../src/services/adminToken', () => ({
  __esModule: true,
  getAdminToken: jest.fn(() => Promise.resolve(null)),
  setAdminToken: jest.fn(() => Promise.resolve()),
  clearAdminToken: jest.fn(() => Promise.resolve()),
}));

import AdminLayout from '../../app/(admin)/_layout';
import ProfileSelect from '../../app/profile-select';
import ProfileTab from '../../app/(app)/profile/index';
import { useProfileStore } from '../../src/stores/profileStore';
import { useAuthStore } from '../../src/stores/authStore';
import { useGamificationStore } from '../../src/stores/gamificationStore';
import { getAdminToken } from '../../src/services/adminToken';
import type { Profile } from '../../src/types';

const getAdminTokenMock = getAdminToken as jest.Mock;

const mkProfile = (over: Record<string, unknown> = {}) =>
  ({
    id: 'p1',
    name: 'Dad',
    role: 'admin',
    pin: null,
    hasPinSet: false,
    pointsBalance: 0,
    totalXp: 0,
    currentLevel: 1,
    avatarUrl: null,
    avatarColor: '#ff0000',
    dateOfBirth: null,
    notificationsEnabled: true,
    ...over,
  }) as unknown as Profile;

const dad = mkProfile();
const kid = mkProfile({ id: 'p2', name: 'Kid', role: 'member' });

beforeEach(() => {
  jest.clearAllMocks();
  getAdminTokenMock.mockResolvedValue(null);
  useAuthStore.setState({ isAuthenticated: false });
  useProfileStore.setState({
    profiles: [kid, dad],
    activeProfile: dad,
    household: { id: 'h1', name: 'Benmore House' } as never,
  });
  useGamificationStore.setState({ load: jest.fn() });
});

describe('AdminLayout — narrowed activeProfile selector still drives the gate', () => {
  it('shows the master-PIN gate when no cached admin token exists', async () => {
    render(<AdminLayout />);
    expect(await screen.findByText('Enter Master PIN')).toBeTruthy();
  });

  it('unlocks straight to the stack when the admin profile has a cached token', async () => {
    getAdminTokenMock.mockResolvedValue('cached-admin-token');
    render(<AdminLayout />);
    await waitFor(() => expect(getAdminTokenMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Enter Master PIN')).toBeNull());
  });
});

describe('ProfileSelect — narrowed profiles/household selectors stay live', () => {
  it('renders profiles parents-first and the household name', () => {
    render(<ProfileSelect />);
    expect(screen.getByText('Dad')).toBeTruthy();
    expect(screen.getByText('Kid')).toBeTruthy();
    expect(screen.getByText('Benmore House')).toBeTruthy();
    // Parents-first sort survives the selector rewrite (kid is FIRST in
    // the store; Dad must still render first).
    const tree = JSON.stringify(screen.toJSON());
    expect(tree.indexOf('Dad')).toBeLessThan(tree.indexOf('Kid'));
  });

  it('a profile added to the store appears without a remount (no staleness)', () => {
    render(<ProfileSelect />);
    expect(screen.queryByText('Mia')).toBeNull();
    act(() => {
      useProfileStore.setState(state => ({
        profiles: [...state.profiles, mkProfile({ id: 'p3', name: 'Mia', role: 'member' })],
      }));
    });
    expect(screen.getByText('Mia')).toBeTruthy();
  });

  it('a household rename in the store updates the header (no staleness)', () => {
    render(<ProfileSelect />);
    act(() => {
      useProfileStore.setState({ household: { id: 'h1', name: 'Casa Nueva' } as never });
    });
    expect(screen.getByText('Casa Nueva')).toBeTruthy();
    expect(screen.queryByText('Benmore House')).toBeNull();
  });
});

describe('ProfileTab — activeProfile selector stays live after dropping the whole-store hook', () => {
  it('an activeProfile update in the store re-renders the hero (no staleness)', () => {
    render(<ProfileTab />);
    expect(screen.getByText('Dad')).toBeTruthy();
    act(() => {
      useProfileStore.setState({ activeProfile: { ...dad, name: 'Papa' } as never });
    });
    expect(screen.getByText('Papa')).toBeTruthy();
    expect(screen.queryByText('Dad')).toBeNull();
  });
});
