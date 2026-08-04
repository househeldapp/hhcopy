/**
 * `/` launch screen — PERF-COLDSTART.
 *
 * This screen is the seam between the native splash and the first real screen,
 * so its contract is as much visual as behavioural:
 *
 *   - hydration is requested ONCE, and coalesced (the root layout hydrates in
 *     the same commit on a cold start),
 *   - it paints the splash background so the native → JS handoff has no seam,
 *   - a healthy launch shows the logo ONLY: no spinner pop-in under 700ms,
 *   - a slow launch discloses a spinner, then an explicit Retry — a weak
 *     connection must never present as a dead spinner,
 *   - Retry is NOT coalesced: joining the stuck in-flight call is exactly what
 *     the user is escaping.
 */
import React from 'react';
import { ActivityIndicator } from 'react-native';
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

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  useAuthStore.setState({
    isAuthenticated: false,
    loading: true,
    user: null,
    error: null,
    checkStoredAuth: mockCheckStoredAuth as never,
  });
  useProfileStore.setState({ profiles: [], activeProfile: null, household: null });
});

afterEach(() => {
  jest.useRealTimers();
});

const advance = (ms: number) => act(() => jest.advanceTimersByTime(ms));

describe('launch screen — hydration call', () => {
  it('hydrates exactly once, coalesced onto the root layout call', () => {
    render(<Index />);
    expect(mockCheckStoredAuth).toHaveBeenCalledTimes(1);
    expect(mockCheckStoredAuth).toHaveBeenCalledWith({ coalesce: true });
  });
});

describe('launch screen — splash parity', () => {
  it('paints the native splash background (no seam at the handoff)', () => {
    render(<Index />);
    const container = screen.getByTestId('launch-loader');
    const style = Array.isArray(container.props.style)
      ? Object.assign({}, ...container.props.style)
      : container.props.style;
    expect(style.backgroundColor).toBe(Colors.splashBackground);
    // Splash parity is a two-file invariant: this token must equal the
    // compiled colorset. Guard the token value itself so a drift in either
    // direction is loud.
    expect(Colors.splashBackground).toBe('#FFFFFF');
  });

  it('shows the logo alone for the first 700ms — no spinner pop-in on a fast launch', () => {
    render(<Index />);
    expect(screen.getByLabelText('HouseHeld')).toBeTruthy();
    expect(screen.UNSAFE_queryAllByType(ActivityIndicator)).toHaveLength(0);

    advance(699);
    expect(screen.UNSAFE_queryAllByType(ActivityIndicator)).toHaveLength(0);
  });
});

describe('launch screen — slow-network disclosure', () => {
  it('reveals a spinner once the launch is visibly slow', () => {
    render(<Index />);
    advance(700);
    expect(screen.UNSAFE_queryAllByType(ActivityIndicator).length).toBeGreaterThan(0);
    expect(screen.queryByText('Retry')).toBeNull();
  });

  it('replaces the spinner with an explicit Retry affordance after 4s', () => {
    render(<Index />);
    advance(4000);
    expect(screen.getByText('Still connecting…')).toBeTruthy();
    expect(screen.getByText('Retry')).toBeTruthy();
    // No dead spinner alongside the actionable state.
    expect(screen.UNSAFE_queryAllByType(ActivityIndicator)).toHaveLength(0);
  });

  it('Retry re-hydrates WITHOUT coalescing and restarts the disclosure timers', () => {
    render(<Index />);
    advance(4000);

    fireEvent.press(screen.getByText('Retry'));

    expect(mockCheckStoredAuth).toHaveBeenCalledTimes(2);
    expect(mockCheckStoredAuth).toHaveBeenLastCalledWith();
    // Timers restarted: the notice is gone until the new attempt is slow too.
    expect(screen.queryByText('Still connecting…')).toBeNull();
    advance(4000);
    expect(screen.getByText('Still connecting…')).toBeTruthy();
  });

  it('drops the loader entirely once hydration resolves', () => {
    render(<Index />);
    advance(4000);
    expect(screen.getByText('Retry')).toBeTruthy();

    act(() => {
      useAuthStore.setState({ loading: false, isAuthenticated: false });
    });

    expect(screen.queryByText('Retry')).toBeNull();
    expect(screen.getByTestId('redirect').props.children).toBe('/(setup)/welcome');
  });
});
