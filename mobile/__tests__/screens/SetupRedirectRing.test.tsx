/**
 * (setup) — the complete ⇄ payment redirect ring.
 *
 * ★ Observed on device, 1.0.22, on the screen a reviewer sees. After a
 * successful purchase the "You're all set!" screen flips to the payment screen
 * with plan prices and back, roughly every 2.2s, forever. Nothing in the cycle
 * mutates any of its own inputs, so it never settles; "Go to app" runs the SAME
 * `navigateNext`, so tapping does not break it either, and `app/index.tsx` runs
 * the same gate on relaunch. The account is unrecoverable from the client.
 *
 * The ring, three nodes each of which is individually correct:
 *
 *   complete.tsx   phase 'done' → setTimeout(navigateNext, 1800)
 *   onboardingGate profiles.length === 0 → '/(setup)/payment'
 *   payment.tsx    isEntitled → router.replace('/(setup)/complete')
 *
 * Each redirects somewhere legitimate. The defect exists only ACROSS hops —
 * which is exactly why the suite was green: `SetupCompleteGate.test.tsx`
 * asserted hop 2 in isolation and named it "self-correcting". It is a self-
 * correction only if there is a draft to commit, and the precondition was never
 * stated. With `hasDraft()` false, `commit-setup` never runs, no admin profile
 * is ever created, and `profiles.length === 0` is therefore permanent.
 *
 * ★ So this test asserts TERMINATION, not destination. A destination assertion
 * passes on the buggy code — every hop does navigate somewhere valid. The
 * property that actually distinguishes fixed from broken is that navigation
 * reaches a FIXED POINT: let the ring run, count the navigations, let it run
 * again for the same span, and the count must not have grown.
 */
import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react-native';

// Routes that are nodes of the ring. Anything else is, by definition, an exit.
const RING_NODES = ['/(setup)/complete', '/(setup)/payment'];

const navigations: string[] = [];
let setRouteExternal: ((route: string) => void) | null = null;

const mockReplace = jest.fn((href: string) => {
  navigations.push(href);
  setRouteExternal?.(href);
});

jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({}),
  useGlobalSearchParams: () => ({}),
}));

// ★ `me` rejects on purpose. In the real reinstall case /auth/me/ succeeds and
// returns a household with zero profiles — identical, for this test, to falling
// through to the store, which also holds zero. Rejecting exercises the same
// resting state without having to hand-build an ApiUser, and additionally
// proves the re-hydrate is best-effort rather than load-bearing for routing.
jest.mock('../../src/services/auth', () => ({
  __esModule: true,
  completeOnboarding: jest.fn(() => Promise.resolve({})),
  me: jest.fn(() => Promise.reject(new Error('offline'))),
}));

jest.mock('../../src/services/iap', () => ({
  purchase: jest.fn(() => Promise.resolve()),
  syncPendingPurchases: jest.fn(() => Promise.resolve({ delivered: 0, failed: 0 })),
  isIapSupported: () => true,
}));

// ★ The household under test: entitled. This is what makes payment.tsx bounce
// back to complete.tsx rather than showing a checkout.
jest.mock('../../src/services/subscriptions', () => ({
  getMySubscription: jest.fn(() => Promise.resolve({ consentRecorded: true, isEntitled: true })),
}));

import SetupComplete from '../../app/(setup)/complete';
import SetupPayment from '../../app/(setup)/payment';
import { useProfileStore, useSetupStore } from '../../src/stores';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';
import { Text } from '../../src/components/ui';
import type { Household } from '../../src/types';

const mkHousehold = (over: Partial<Household> = {}): Household =>
  ({
    id: 'h1',
    name: 'The Smiths',
    masterPin: '',
    createdAt: '2026-07-13T00:00:00Z',
    onboardingCompletedAt: null,
    timezone: 'UTC',
    timezoneManuallySet: false,
    dailyCheckinHour: 8,
    ...over,
  }) as Household;

/**
 * Renders whichever ring node the router currently points at, using the REAL
 * screens and the REAL gate. Any route outside the ring renders a terminal
 * marker — reaching it is the thing we want, whatever it happens to be.
 */
function Ring() {
  const [route, setRoute] = React.useState('/(setup)/complete');
  setRouteExternal = setRoute;
  if (route === '/(setup)/complete') return <SetupComplete />;
  if (route === '/(setup)/payment') return <SetupPayment />;
  return <Text>RING EXIT</Text>;
}

/** Advance well past several 1800ms auto-redirect cycles, flushing promises. */
const runRing = async (cycles = 6) => {
  for (let i = 0; i < cycles; i++) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => {
      jest.advanceTimersByTime(2_500);
      await Promise.resolve();
    });
  }
};

beforeEach(() => {
  jest.clearAllMocks();
  navigations.length = 0;
  setRouteExternal = null;
  jest.useFakeTimers();

  // ★ The reachable state: entitled, zero profiles, no local draft. Produced by
  // a reinstall after paying but before commit-setup ran, and by a commit whose
  // /auth/me/ re-hydration failed. Verified on prod household 926370e8.
  useProfileStore.setState({ profiles: [], activeProfile: null, household: mkHousehold() });
  useSetupStore.setState({
    hasDraft: () => false,
    commitSetup: jest.fn(() => Promise.resolve('committed')),
    clearLocal: jest.fn(() => Promise.resolve()),
  } as never);
  useSubscriptionStore.setState({
    plans: [
      {
        id: 'plan-m',
        name: 'Monthly',
        monthlyPrice: 7.99,
        yearlyPrice: 0,
        maxMembers: 0,
        features: [],
      },
    ],
    load: jest.fn(() => Promise.resolve()),
    pollUntilEntitled: jest.fn(() => Promise.resolve(true)),
  } as never);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('(setup) redirect ring — entitled + 0 profiles + no draft', () => {
  it('terminates: navigation reaches a fixed point instead of cycling forever', async () => {
    render(<Ring />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy());

    await runRing();
    const afterFirstSpan = navigations.length;

    await runRing();
    const afterSecondSpan = navigations.length;

    // ★ THE ASSERTION. Not "where did it go" — "did it stop going". On the
    // buggy code both spans keep adding hops and these differ; the failure
    // message prints the cycle itself.
    expect({ afterFirstSpan, afterSecondSpan, navigations }).toMatchObject({
      afterSecondSpan: afterFirstSpan,
    });
  });

  it('comes to rest outside the ring, not on a node of it', async () => {
    render(<Ring />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy());

    await runRing();

    // ★ Non-vacuity first. Without this, an empty `navigations` makes the
    // resting route `undefined`, which is not in RING_NODES and would pass the
    // assertion below while proving nothing at all.
    expect(navigations.length).toBeGreaterThan(0);

    const restingRoute = navigations[navigations.length - 1];
    expect(RING_NODES).not.toContain(restingRoute);
    // Destination is a secondary sanity check, not the property under test.
    expect(restingRoute).toBe('/(setup)/recover');
    expect(screen.getByText('RING EXIT')).toBeTruthy();
  });

  it('never re-shows the payment screen to a household that has already paid', async () => {
    render(<Ring />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy());

    await runRing();

    expect(navigations).not.toContain('/(setup)/payment');
  });
});
