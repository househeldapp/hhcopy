/**
 * `/` launch screen — OFFLINE HOLD (third terminal state).
 *
 * Before this, hydration had two outcomes: authenticated → gate, everything
 * else → `/(setup)/welcome`. So an offline cold start showed a user with a
 * perfectly good stored session the "Get Started" welcome screen, whose CTA
 * opens a fresh signup draft. `authStore.hydrationOffline` marks the one case
 * that deserves a third answer — NO server participated and a credential IS
 * stored — and `/` holds a splash-parity frame instead of routing.
 *
 * The contract pinned here:
 *   - held, not routed, and visually still "starting" (no error treatment),
 *   - never a dead end: an escape CTA always exits to welcome,
 *   - recovery happens IN PLACE (bounded backoff + re-foreground), so the user
 *     isn't parked until they relaunch,
 *   - every recovery attempt goes through checkStoredAuth and nothing else — a
 *     force path around the single-flight refresh would double-rotate the
 *     refresh token, which rotate-then-blacklist turns into a real logout.
 */
import React from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { render, screen, act, fireEvent } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text testID="redirect">{href}</Text>;
  },
}));

import Index from '../../app/index';
import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';
import { Colors } from '../../src/constants';

const mockCheckStoredAuth = jest.fn(() => Promise.resolve());
const OFFLINE_COPY = "No connection — we'll sign you back in when you're online.";
const ESCAPE_CTA = 'Set up a new household';

/** AppState handlers registered by the recovery hook, so tests can fire them. */
let appStateHandlers: Array<(state: AppStateStatus) => void> = [];

/** Held: hydration finished with no server answer, a credential is stored. */
function primeHeld() {
  useAuthStore.setState({
    isAuthenticated: false,
    loading: false,
    user: null,
    error: null,
    hydrationStartedAt: Date.now(),
    hydrationOffline: true,
    checkStoredAuth: mockCheckStoredAuth as never,
  });
}

/** Still hydrating — the plain launch loader, no hold. */
function primeLoading() {
  useAuthStore.setState({
    isAuthenticated: false,
    loading: true,
    user: null,
    error: null,
    hydrationStartedAt: Date.now(),
    hydrationOffline: false,
    checkStoredAuth: mockCheckStoredAuth as never,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  appStateHandlers = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateHandlers.push(handler as (state: AppStateStatus) => void);
    return { remove: jest.fn() } as never;
  });
  useProfileStore.setState({ profiles: [], activeProfile: null, household: null });
  primeHeld();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Advance timers AND flush the promises each recovery attempt awaits. */
async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** Recovery attempts only — the mount hydration is the coalesced one. */
const recoveryCalls = () => mockCheckStoredAuth.mock.calls.filter(c => c.length === 0);

describe('launch screen — offline hold', () => {
  it('holds instead of routing a stored session to the welcome screen', () => {
    render(<Index />);

    expect(screen.getByTestId('launch-offline-hold')).toBeTruthy();
    expect(screen.getByText(OFFLINE_COPY)).toBeTruthy();
    // The regression this whole change exists to prevent.
    expect(screen.queryByTestId('redirect')).toBeNull();
  });

  it('stays splash-parity — same background and logo as the loader, no error treatment', () => {
    render(<Index />);

    const container = screen.getByTestId('launch-offline-hold');
    const style = Array.isArray(container.props.style)
      ? Object.assign({}, ...container.props.style)
      : container.props.style;
    expect(style.backgroundColor).toBe(Colors.splashBackground);
    expect(screen.getByLabelText('HouseHeld')).toBeTruthy();
  });

  it('offers an escape CTA that exits to welcome (never a force-quit-only trap)', () => {
    render(<Index />);

    fireEvent.press(screen.getByText(ESCAPE_CTA));

    // Dismissing the hold drops `/` through to its existing welcome redirect.
    expect(useAuthStore.getState().hydrationOffline).toBe(false);
    expect(screen.getByTestId('redirect').props.children).toBe('/(setup)/welcome');
  });

  it('routes in normally the moment a recovery attempt authenticates', () => {
    render(<Index />);
    expect(screen.getByTestId('launch-offline-hold')).toBeTruthy();

    act(() => {
      useProfileStore.setState({
        household: { id: 'h1', onboardingCompletedAt: '2026-01-01T00:00:00Z' } as never,
        profiles: [{ id: 'p1', role: 'admin' }] as never,
      });
      useAuthStore.setState({ hydrationOffline: false, isAuthenticated: true, loading: false });
    });

    expect(screen.queryByTestId('launch-offline-hold')).toBeNull();
    expect(screen.getByTestId('redirect').props.children).toBe('/profile-select');
  });
});

describe('launch screen — offline hold recovery', () => {
  it('retries on a bounded 3s/6s/12s backoff, then stops', async () => {
    render(<Index />);
    expect(recoveryCalls()).toHaveLength(0);

    await advance(3000);
    expect(recoveryCalls()).toHaveLength(1);

    await advance(6000);
    expect(recoveryCalls()).toHaveLength(2);

    await advance(12000);
    expect(recoveryCalls()).toHaveLength(3);

    // Bounded: a real outage must not become an unbounded request loop.
    await advance(120000);
    expect(recoveryCalls()).toHaveLength(3);
  });

  it('retries through checkStoredAuth with NO coalesce — never a force path', async () => {
    render(<Index />);
    await advance(3000);

    // Plain call: coalescing is for the two mount-time hydrations only, and a
    // recovery attempt must be a fresh look rather than a join onto an older
    // one. Nothing here reaches past checkStoredAuth into the refresh itself.
    expect(mockCheckStoredAuth).toHaveBeenLastCalledWith();
  });

  it('stops retrying as soon as the hold clears', async () => {
    render(<Index />);
    await advance(3000);
    expect(recoveryCalls()).toHaveLength(1);

    act(() => {
      useAuthStore.setState({ hydrationOffline: false, isAuthenticated: true, loading: false });
    });
    await advance(120000);

    expect(recoveryCalls()).toHaveLength(1);
  });

  it('re-attempts on re-foreground (the only connectivity signal without a native dep)', async () => {
    render(<Index />);
    expect(appStateHandlers.length).toBeGreaterThan(0);

    await act(async () => {
      appStateHandlers.forEach(h => h('active'));
    });

    expect(recoveryCalls()).toHaveLength(1);
  });

  it('ignores background/inactive AppState transitions', async () => {
    render(<Index />);

    await act(async () => {
      appStateHandlers.forEach(h => h('background'));
      appStateHandlers.forEach(h => h('inactive'));
    });

    expect(recoveryCalls()).toHaveLength(0);
  });

  it('keeps the held frame up while a retry is in flight (no flicker to the loader)', async () => {
    render(<Index />);

    act(() => {
      // What a retry looks like mid-flight: loading true, hold still set.
      useAuthStore.setState({ loading: true });
    });

    expect(screen.getByTestId('launch-offline-hold')).toBeTruthy();
    expect(screen.queryByTestId('launch-loader')).toBeNull();
  });

  it('reveals a manual retry only once the backoff is spent', async () => {
    render(<Index />);
    expect(screen.queryByText('Try again')).toBeNull();

    // Each attempt schedules the NEXT one only after it resolves, so the
    // backoff has to be walked step by step rather than advanced in one jump.
    await advance(3000);
    expect(screen.queryByText('Try again')).toBeNull();

    await advance(6000);
    await advance(12000);
    expect(screen.getByText('Try again')).toBeTruthy();

    fireEvent.press(screen.getByText('Try again'));
    await act(async () => {});
    expect(recoveryCalls()).toHaveLength(4);
  });
});

describe('launch screen — recovery is inert when not held', () => {
  it('adds no retries (and no Retry button) to a slow-but-live launch', async () => {
    primeLoading();
    render(<Index />);

    await advance(30000);

    // The launch LOADER still has no retry affordance: there a refresh is
    // genuinely in flight and a retry could only await the same promise.
    expect(screen.getByTestId('launch-loader')).toBeTruthy();
    expect(screen.queryByText('Retry')).toBeNull();
    expect(screen.queryByText('Try again')).toBeNull();
    expect(recoveryCalls()).toHaveLength(0);
    // Exactly the one coalesced mount hydration.
    expect(mockCheckStoredAuth).toHaveBeenCalledTimes(1);
    expect(mockCheckStoredAuth).toHaveBeenCalledWith({ coalesce: true });
  });
});
