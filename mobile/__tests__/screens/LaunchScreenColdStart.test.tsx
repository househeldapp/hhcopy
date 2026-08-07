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
 *   - disclosure is timed from when HYDRATION started, not from this mount —
 *     `/` mounts up to a font-gate later, so a mount-based timer described a
 *     window it wasn't timing and fired its notice early,
 *   - past 9s a calm line appears ALONGSIDE the spinner. No alarm inside the
 *     normal cost of a token rotation, and no Retry button — retrying cannot
 *     escape the single-flight refresh, so the affordance would be theatre.
 */
import * as fs from 'fs';
import * as path from 'path';

import React from 'react';
import { ActivityIndicator } from 'react-native';
import { render, screen, act } from '@testing-library/react-native';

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

/** Hydration began `agoMs` before now (0 = right now, at this mount). */
function primeStore(agoMs = 0) {
  useAuthStore.setState({
    isAuthenticated: false,
    loading: true,
    user: null,
    error: null,
    hydrationStartedAt: Date.now() - agoMs,
    checkStoredAuth: mockCheckStoredAuth as never,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  primeStore(0);
  useProfileStore.setState({ profiles: [], activeProfile: null, household: null });
});

afterEach(() => {
  jest.useRealTimers();
});

const advance = (ms: number) => act(() => jest.advanceTimersByTime(ms));
const spinners = () => screen.UNSAFE_queryAllByType(ActivityIndicator);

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
    expect(Colors.splashBackground).toBe('#2563EB');
  });

  it('matches the compiled iOS colorset exactly — the invariant, not just the token', () => {
    // The token above is only half the contract; the other half is baked into
    // the binary. Read the actual asset catalog so a change to either side
    // without the other fails here instead of on a device.
    const catalog = JSON.parse(
      fs.readFileSync(
        path.resolve(
          __dirname,
          '../../ios/HouseHeld/Images.xcassets/SplashScreenBackground.colorset/Contents.json'
        ),
        'utf8'
      )
    );
    const c = catalog.colors[0].color.components;
    const hex = (v: string) =>
      Math.round(parseFloat(v) * 255)
        .toString(16)
        .padStart(2, '0')
        .toUpperCase();
    expect(`#${hex(c.red)}${hex(c.green)}${hex(c.blue)}`).toBe(Colors.splashBackground);
  });

  it('paints the launch foreground with real contrast against the background', () => {
    // textPrimary (3.45:1), textSecondary (1.09:1) and primary (1.00:1) all
    // fail or vanish on the blue frame — the reason splashForeground exists.
    const lin = (n: number) => {
      const c = n / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const lum = (h: string) => {
      const v = h.replace('#', '');
      const [r, g, b] = [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16));
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const a = lum(Colors.splashForeground);
    const b = lum(Colors.splashBackground);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('shows the logo alone for the first 700ms — no spinner pop-in on a fast launch', () => {
    render(<Index />);
    expect(screen.getByLabelText('HouseHeld')).toBeTruthy();
    expect(spinners()).toHaveLength(0);

    advance(699);
    expect(spinners()).toHaveLength(0);
  });
});

describe('launch screen — disclosure is timed from hydration start', () => {
  it('reveals the spinner once the launch is visibly slow', () => {
    render(<Index />);
    advance(700);
    expect(spinners().length).toBeGreaterThan(0);
    expect(screen.queryByText('Signing you in…')).toBeNull();
  });

  it('does NOT alarm inside the normal cost of a token rotation (4s is silent now)', () => {
    render(<Index />);
    advance(4000);
    // The 4s notice was the false alarm the device gate caught: an idle cold
    // start legitimately costs a rotation plus /auth/me.
    expect(screen.queryByText('Signing you in…')).toBeNull();
    expect(spinners().length).toBeGreaterThan(0);
  });

  it('shows the calm line past 9s, WITH the spinner still visible', () => {
    render(<Index />);
    advance(9000);
    expect(screen.getByText('Signing you in…')).toBeTruthy();
    // The work is still in flight — hiding the spinner made a live launch look
    // stalled.
    expect(spinners().length).toBeGreaterThan(0);
  });

  it('credits time already spent hydrating before this screen mounted', () => {
    // The root layout starts hydration; `/` mounts a font-gate later. 8.5s of
    // the budget is already gone at mount, so the line is due in 500ms — a
    // mount-based timer would have waited a further 9s.
    primeStore(8500);
    render(<Index />);
    expect(screen.queryByText('Signing you in…')).toBeNull();

    advance(500);
    expect(screen.getByText('Signing you in…')).toBeTruthy();
  });

  it('shows the spinner immediately when the spinner delay already elapsed pre-mount', () => {
    primeStore(3000);
    render(<Index />);
    advance(0);
    expect(spinners().length).toBeGreaterThan(0);
  });

  it('offers no Retry button — it could not escape the single-flight refresh', () => {
    render(<Index />);
    advance(20000);
    expect(screen.queryByText('Retry')).toBeNull();
    // Still exactly the one hydration; nothing re-triggers it from here.
    expect(mockCheckStoredAuth).toHaveBeenCalledTimes(1);
  });

  it('drops the loader entirely once hydration resolves', () => {
    render(<Index />);
    advance(9000);
    expect(screen.getByText('Signing you in…')).toBeTruthy();

    act(() => {
      useAuthStore.setState({ loading: false, isAuthenticated: false });
    });

    expect(screen.queryByText('Signing you in…')).toBeNull();
    expect(screen.getByTestId('redirect').props.children).toBe('/(setup)/welcome');
  });
});
