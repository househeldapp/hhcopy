/**
 * "Forgot Master PIN?" → the REAL recovery flow, landing on email entry.
 *
 * Both links used to dead-end. profile-select fired a placeholder toast
 * claiming an email with the master PIN was on its way *and* that the feature
 * wasn't wired yet — neither true (the real flow emails a 6-digit code, never
 * the PIN), and placeholder copy is App Review Guideline 2.1 exposure in a
 * Kids-category build. MasterPinGate pushed a bare `/(admin)`, which lands on
 * that layout's own PIN gate: a second, identical-looking "Enter Master PIN"
 * screen carrying the same "Forgot Master PIN?" link — circular for someone
 * who has forgotten the PIN. `activeProfile` is null on every path to
 * profile-select (profileStore has no persist; "Switch Profile" clears it), so
 * that gate ALWAYS rendered — never occasionally.
 *
 *   criterion 1: with the recover flag, AdminLayout opens on the recovery
 *                email step — not on the PIN gate
 *   criterion 2: without it, the PIN gate is unchanged (normal admin entry)
 *   criterion 3 (★ SECURITY): the flag seeds the recovery STEP ONLY. Even with
 *                an admin profile AND a cached admin token it does not unlock
 *                the admin area — and it suppresses the silent token unlock so
 *                recovery is actually reachable rather than being skipped
 *   criterion 4: profile-select's link closes the PIN modal BEFORE navigating
 *                (PortalSafeModal is a native iOS modal window that would
 *                otherwise cover /(admin)) and fires no toast
 *   criterion 5: MasterPinGate's link pushes the same href, onCancel first
 */
import React from 'react';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useGlobalSearchParams: () => mockParams,
  useSegments: () => [],
  usePathname: () => '/',
  useFocusEffect: jest.fn(),
  Stack: Object.assign(() => null, { Screen: () => null }),
}));

jest.mock('../../src/services/adminToken', () => ({
  __esModule: true,
  getAdminToken: jest.fn(() => Promise.resolve(null)),
  setAdminToken: jest.fn(() => Promise.resolve()),
  clearAdminToken: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../src/components/subscription/SubscriptionLapsedBanner', () => ({
  SubscriptionLapsedBanner: () => null,
}));

import AdminLayout from '../../app/(admin)/_layout';
import ProfileSelect from '../../app/profile-select';
import { MasterPinGate } from '../../src/components/ui';
import { ADMIN_MASTER_PIN_RECOVERY_HREF } from '../../src/constants';
import { useProfileStore } from '../../src/stores/profileStore';
import { useToastStore } from '../../src/stores/toastStore';
import { getAdminToken } from '../../src/services/adminToken';
import type { Profile } from '../../src/types';

const getAdminTokenMock = getAdminToken as jest.Mock;

const mkProfile = (over: Record<string, unknown> = {}) =>
  ({
    id: 'p1',
    name: 'Dad',
    role: 'admin',
    pin: null,
    hasPinSet: true,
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
  mockParams = {};
  getAdminTokenMock.mockResolvedValue(null);
  useToastStore.setState({ visible: false, message: '', type: 'info', durationMs: undefined });
  useProfileStore.setState({
    profiles: [dad, kid],
    activeProfile: null,
    household: { id: 'h1', name: 'Benmore House' } as never,
  });
});

describe('criterion 1 — the flag opens the recovery step, not the gate', () => {
  it('AdminLayout entered with the recover flag renders email entry', async () => {
    mockParams = { recover: '1' };
    render(<AdminLayout />);

    expect(await screen.findByText('Reset Master PIN')).toBeTruthy();
    expect(screen.getByText('Send reset code')).toBeTruthy();
    // The whole point: NOT another PIN prompt.
    expect(screen.queryByText('Enter Master PIN')).toBeNull();
  });

  it('the href both links push carries the flag', () => {
    expect(ADMIN_MASTER_PIN_RECOVERY_HREF).toBe('/(admin)?recover=1');
  });
});

describe('criterion 2 — normal admin entry is unchanged', () => {
  it('without the flag the PIN gate renders as before', async () => {
    render(<AdminLayout />);

    expect(await screen.findByText('Enter Master PIN')).toBeTruthy();
    expect(screen.queryByText('Reset Master PIN')).toBeNull();
  });
});

describe('criterion 3 (★ SECURITY) — the flag unlocks nothing', () => {
  it('does not unlock the admin area even with an admin profile and a cached token', async () => {
    // The exact configuration that WOULD silently unlock on a normal entry.
    useProfileStore.setState({ activeProfile: dad });
    getAdminTokenMock.mockResolvedValue('cached-admin-token');
    mockParams = { recover: '1' };

    render(<AdminLayout />);

    // Lands on recovery, and stays there: the gate is still in force, so the
    // only ways in remain a verified PIN or a COMPLETED recovery (emailed
    // 6-digit code + new PIN).
    expect(await screen.findByText('Reset Master PIN')).toBeTruthy();
    expect(screen.getByText('Send reset code')).toBeTruthy();
  });

  it('suppresses the silent token unlock so recovery is reachable, not skipped', async () => {
    useProfileStore.setState({ activeProfile: dad });
    getAdminTokenMock.mockResolvedValue('cached-admin-token');
    mockParams = { recover: '1' };

    render(<AdminLayout />);
    await screen.findByText('Reset Master PIN');

    // The token is never even consulted under an explicit recovery intent —
    // withholding an unlock, which can only ever be more restrictive.
    expect(getAdminTokenMock).not.toHaveBeenCalled();
  });

  it('the cached-token unlock still works on normal entry (no regression)', async () => {
    useProfileStore.setState({ activeProfile: dad });
    getAdminTokenMock.mockResolvedValue('cached-admin-token');

    render(<AdminLayout />);

    await waitFor(() => expect(getAdminTokenMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Enter Master PIN')).toBeNull());
  });
});

describe('criterion 4 — profile-select routes to recovery and drops the placeholder', () => {
  const openMasterPinStep = () => {
    // Tap a profile with a PIN -> PIN modal -> "Forgot PIN?" -> master-PIN step
    fireEvent.press(screen.getByText('Kid'));
    fireEvent.press(screen.getByText('Forgot PIN?'));
  };

  it('tapping the link navigates to the recovery href', () => {
    render(<ProfileSelect />);
    openMasterPinStep();

    fireEvent.press(screen.getByText('Forgot Master PIN?'));

    expect(mockPush).toHaveBeenCalledWith(ADMIN_MASTER_PIN_RECOVERY_HREF);
  });

  it('closes the PIN modal BEFORE navigating (PortalSafeModal would cover /(admin))', () => {
    render(<ProfileSelect />);
    openMasterPinStep();
    expect(screen.getByText('Enter Household Master PIN')).toBeTruthy();

    fireEvent.press(screen.getByText('Forgot Master PIN?'));

    // The modal's contents are gone — it is not left presented over the
    // destination screen.
    expect(screen.queryByText('Enter Household Master PIN')).toBeNull();
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('fires no toast — the placeholder notice is gone entirely', () => {
    render(<ProfileSelect />);
    openMasterPinStep();

    act(() => {
      fireEvent.press(screen.getByText('Forgot Master PIN?'));
    });

    expect(useToastStore.getState().visible).toBe(false);
    expect(useToastStore.getState().message).toBe('');
  });
});

describe('criterion 5 — MasterPinGate pushes the same href, onCancel first', () => {
  it('dismisses itself before navigating', () => {
    const order: string[] = [];
    const onCancel = jest.fn(() => order.push('cancel'));
    mockPush.mockImplementation(() => order.push('push'));

    render(<MasterPinGate visible onSuccess={jest.fn()} onCancel={onCancel} />);
    fireEvent.press(screen.getByText('Forgot Master PIN?'));

    expect(mockPush).toHaveBeenCalledWith(ADMIN_MASTER_PIN_RECOVERY_HREF);
    // Ordering is load-bearing: the Modal must close before the push, or it
    // stays presented over the recovery screen on iOS.
    expect(order).toEqual(['cancel', 'push']);
  });
});
