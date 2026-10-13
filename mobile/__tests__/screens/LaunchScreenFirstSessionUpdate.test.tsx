/**
 * `/` launch screen — OPTION C (apply a pending OTA before a new user's first
 * session). The service's own invariants are in
 * __tests__/services/firstSessionUpdate.test.ts; this pins how `/` uses it:
 *
 *   - only with NO account: never while hydrating, never for a signed-in user,
 *     never during the offline hold (a stored credential = an account exists),
 *   - while it runs, `/` holds the splash-parity frame instead of routing,
 *   - 'proceed' releases to the welcome screen; 'reloading' keeps the frame up
 *     until the runtime is replaced (no welcome flash),
 *   - once per JS runtime — a later visit to `/` doesn't check again.
 */
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => {
    const { Text } = jest.requireActual('react-native');
    return <Text testID="redirect">{href}</Text>;
  },
}));

const mockApply = jest.fn();
jest.mock('../../src/services/firstSessionUpdate', () => ({
  ...jest.requireActual('../../src/services/firstSessionUpdate'),
  // Release-build answer: jest runs with __DEV__ true, which would make the
  // real check inert and this whole suite vacuous.
  canApplyUpdatesNow: () => true,
  applyPendingUpdateBeforeOnboarding: () => mockApply(),
}));

import Index from '../../app/index';
import { resetFirstSessionUpdateForTests } from '../../src/hooks/useFirstSessionUpdate';
import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';

const mockCheckStoredAuth = jest.fn(() => Promise.resolve());

function primeAuth(state: {
  isAuthenticated: boolean;
  loading: boolean;
  hydrationOffline: boolean;
}) {
  useAuthStore.setState({
    ...state,
    user: null,
    error: null,
    hydrationStartedAt: Date.now(),
    checkStoredAuth: mockCheckStoredAuth as never,
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  jest.clearAllMocks();
  resetFirstSessionUpdateForTests();
  useProfileStore.setState({ profiles: [], activeProfile: null, household: null });
});

describe('option C on `/`', () => {
  it('no account: holds the launch frame while checking, then releases to welcome', async () => {
    const outcome = deferred<'proceed' | 'reloading'>();
    mockApply.mockReturnValue(outcome.promise);
    primeAuth({ isAuthenticated: false, loading: false, hydrationOffline: false });

    render(<Index />);
    expect(mockApply).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('launch-update-check')).toBeTruthy();
    // Not routed yet — onboarding must not mount under a pending reload.
    expect(screen.queryByTestId('redirect')).toBeNull();

    await act(async () => outcome.resolve('proceed'));
    expect(screen.getByTestId('redirect').props.children).toBe('/(setup)/welcome');
  });

  it("'reloading' keeps the frame up — the welcome screen never flashes", async () => {
    mockApply.mockResolvedValue('reloading');
    primeAuth({ isAuthenticated: false, loading: false, hydrationOffline: false });

    render(<Index />);
    await act(async () => {});
    expect(screen.getByTestId('launch-update-check')).toBeTruthy();
    expect(screen.queryByTestId('redirect')).toBeNull();
  });

  it('never checks while hydration is still running', () => {
    primeAuth({ isAuthenticated: false, loading: true, hydrationOffline: false });
    render(<Index />);
    expect(mockApply).not.toHaveBeenCalled();
    expect(screen.getByTestId('launch-loader')).toBeTruthy();
  });

  it('never checks for a signed-in user', () => {
    primeAuth({ isAuthenticated: true, loading: false, hydrationOffline: false });
    useProfileStore.setState({
      household: { id: 'h1', name: 'Home' } as never,
      profiles: [],
    });
    render(<Index />);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('never checks during the offline hold — a stored credential means an account exists', () => {
    primeAuth({ isAuthenticated: false, loading: false, hydrationOffline: true });
    render(<Index />);
    expect(mockApply).not.toHaveBeenCalled();
    expect(screen.getByTestId('launch-offline-hold')).toBeTruthy();
  });

  it('runs once per runtime: a second visit to `/` goes straight to welcome', async () => {
    mockApply.mockResolvedValue('proceed');
    primeAuth({ isAuthenticated: false, loading: false, hydrationOffline: false });

    const first = render(<Index />);
    await act(async () => {});
    expect(screen.getByTestId('redirect')).toBeTruthy();
    first.unmount();

    render(<Index />);
    expect(screen.queryByTestId('launch-update-check')).toBeNull();
    expect(screen.getByTestId('redirect').props.children).toBe('/(setup)/welcome');
    expect(mockApply).toHaveBeenCalledTimes(1);
  });
});
