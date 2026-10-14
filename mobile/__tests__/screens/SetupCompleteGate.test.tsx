/**
 * Bryson #3 — post-signup routes through the shared onboarding gate.
 *
 * complete.tsx previously had three hardcoded router.replace('/(app)') — the
 * only path into the app that skipped profile-select, leaving activeProfile
 * null (degraded home) and skipping the #7 personal-PIN gate for new
 * parents. All three now go through nextRouteAfterAuth (login's exact
 * pattern):
 *   criterion 1: committed → /profile-select
 *   criterion 3: onboarding_completed_at stamped via shouldStampCompletion
 *   criterion 4: zero-profile edge → /(setup)/payment (self-correcting)
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: mockReplace }),
}));
jest.mock('../../src/services/auth', () => ({
  __esModule: true,
  completeOnboarding: jest.fn(() => Promise.resolve({})),
  me: jest.fn(() => Promise.reject(new Error('offline'))),
}));
jest.mock('../../src/services/subscriptions', () => ({
  // A committed signup is an entitled one; tests that need the server to say
  // NO say so explicitly (complete.tsx now refuses to celebrate without it).
  getMySubscription: jest.fn(() => Promise.resolve({ isEntitled: true })),
}));

import SetupComplete from '../../app/(setup)/complete';
import * as auth from '../../src/services/auth';
import { getMySubscription } from '../../src/services/subscriptions';
import { useProfileStore, useSetupStore } from '../../src/stores';
import type { Household, Profile } from '../../src/types';

const mockedStamp = auth.completeOnboarding as jest.Mock;
const mockedMe = auth.me as jest.Mock;
const mockedGetSub = getMySubscription as jest.Mock;

const parent = { id: 'a1', name: 'Dad', role: 'admin', hasPinSet: false } as Profile;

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

beforeEach(() => {
  jest.clearAllMocks();
  // clearAllMocks keeps implementations (#767): tests below set persistent
  // entitlement answers, so put the default back explicitly every time.
  mockedGetSub.mockImplementation(() => Promise.resolve({ isEntitled: true }));
  // Committed state by default: household + the admin profile exist.
  useProfileStore.setState({
    profiles: [parent],
    activeProfile: null,
    household: mkHousehold(),
  });
  useSetupStore.setState({
    hasDraft: () => true,
    commitSetup: jest.fn(() => Promise.resolve('committed')),
    clearLocal: jest.fn(() => Promise.resolve()),
  } as never);
});

describe('SetupComplete — gate routing (Bryson #3)', () => {
  it('criterion 1: committed signup routes to /profile-select via the gate, not /(app)', async () => {
    render(<SetupComplete />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy());

    fireEvent.press(screen.getByText('Go to app'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/profile-select'));
    expect(mockReplace).not.toHaveBeenCalledWith('/(app)');
  });

  it('criterion 3: stamps onboarding_completed_at via shouldStampCompletion before navigating', async () => {
    render(<SetupComplete />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy());

    fireEvent.press(screen.getByText('Go to app'));

    await waitFor(() => expect(mockedStamp).toHaveBeenCalled());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/profile-select'));
  });

  it('already-stamped household routes to /profile-select WITHOUT re-stamping', async () => {
    useProfileStore.setState({
      household: mkHousehold({ onboardingCompletedAt: '2026-07-13T01:00:00Z' }),
    });
    render(<SetupComplete />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy());

    fireEvent.press(screen.getByText('Go to app'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/profile-select'));
    expect(mockedStamp).not.toHaveBeenCalled();
  });

  // ★ This case used to assert `/(setup)/payment` and call it "self-correcting".
  // It was the bug, asserted as the contract: payment bounces an entitled
  // household back to this screen, which finds no draft and re-consults the
  // gate, which returned payment again — a ~2.2s loop with no exit. The hop was
  // individually correct, which is why a single-hop assertion stayed green. The
  // ring itself is covered by SetupRedirectRing.test.tsx; these two pin the
  // branch that distinguishes the cases.
  /**
   * ★ CHANGED with the sweep session's #770-on-setup finding. This used to
   * wait for "You're all set!" — i.e. it asserted that a household the server
   * says is NOT entitled gets told its subscription is active. That was the
   * defect written down. It now lands on the honest pending state, and
   * Go to app still resumes at payment.
   */
  it('criterion 4a: zero-profile + NOT entitled routes to payment — via pending, never a celebration', async () => {
    jest.useFakeTimers();
    useProfileStore.setState({ profiles: [], household: mkHousehold() });
    useSetupStore.setState({ hasDraft: () => false } as never);
    mockedGetSub.mockResolvedValue({ isEntitled: false } as never);

    render(<SetupComplete />);
    await waitFor(
      () => {
        jest.advanceTimersByTime(2_000);
        expect(screen.getByText('Still processing')).toBeTruthy();
      },
      { timeout: 10_000 }
    );
    jest.useRealTimers();
    expect(screen.queryByText("You're all set!")).toBeNull();
    expect(screen.queryByText(/subscription is active/i)).toBeNull();

    fireEvent.press(screen.getByText('Go to app'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/payment'));
    expect(mockReplace).not.toHaveBeenCalledWith('/profile-select');
    expect(mockedStamp).not.toHaveBeenCalled();
  });

  it('criterion 4b: zero-profile + ENTITLED routes to recovery, never back to payment', async () => {
    useProfileStore.setState({ profiles: [], household: mkHousehold() });
    useSetupStore.setState({ hasDraft: () => false } as never);
    mockedGetSub.mockResolvedValue({ isEntitled: true } as never);

    render(<SetupComplete />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy());

    fireEvent.press(screen.getByText('Go to app'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/recover'));
    expect(mockReplace).not.toHaveBeenCalledWith('/(setup)/payment');
  });

  it('re-reads /auth/me/ before consulting the gate', async () => {
    // A commit that succeeded while its re-hydration failed leaves the store
    // with empty profiles and the draft already wiped. The re-read is what
    // stops that routing as if no profile exists.
    render(<SetupComplete />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy());

    fireEvent.press(screen.getByText('Go to app'));

    await waitFor(() => expect(mockedMe).toHaveBeenCalled());
  });

  it('pending phase "Go to app" also routes through the gate', async () => {
    // Commit never succeeds within the window → pending screen. Shrink the
    // window by making commitSetup always return consent_pending and letting
    // the deadline lapse via fake timers.
    jest.useFakeTimers();
    useSetupStore.setState({
      hasDraft: () => true,
      commitSetup: jest.fn(() => Promise.resolve('consent_pending')),
      clearLocal: jest.fn(() => Promise.resolve()),
    } as never);

    render(<SetupComplete />);
    // Drain the 30s consent-wait loop (1.5s poll ticks).
    await waitFor(
      () => {
        jest.advanceTimersByTime(2_000);
        expect(screen.getByText('Still processing')).toBeTruthy();
      },
      { timeout: 10_000 }
    );
    jest.useRealTimers();

    fireEvent.press(screen.getByText('Go to app'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/profile-select'));
    expect(mockReplace).not.toHaveBeenCalledWith('/(app)');
  });
});

/**
 * UI polish + the folded-in fix/onboarding-copy-trial-string (1403b74).
 * This screen is shared by BOTH purchase paths and only the Stripe $1 path has
 * a trial — Run A (Apple) landed here with `trial_ends_at: null` while the copy
 * said "Your trial is active". The fix had no test; this is it.
 */
describe('SetupComplete — celebration + copy that is true on both paths', () => {
  it('celebrates with the hero and says "subscription", never "trial"', async () => {
    const { toJSON } = render(<SetupComplete />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy());

    expect(screen.getByTestId('complete-hero', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText(/Your subscription is active/)).toBeTruthy();
    const rendered = JSON.stringify(toJSON()).toLowerCase();
    expect(rendered).not.toContain('trial');
    // Positive control: the string really holds the screen's copy.
    expect(rendered).toContain('household is ready to go');
  });
});

/**
 * ★ The sweep session's finding: payment-return.tsx routes every `flow=setup`
 * success return here — `success_pending` and hand-forged links included — and
 * with no local draft this screen celebrated without asking the server. These
 * pin that the celebration is earned from the server, and only from it.
 */
describe('SetupComplete — celebration requires SERVER entitlement (#770 on setup)', () => {
  it('a forged/unconfirmed setup return with no draft never claims an active subscription', async () => {
    jest.useFakeTimers();
    useSetupStore.setState({ hasDraft: () => false } as never);
    mockedGetSub.mockResolvedValue({ isEntitled: false } as never);

    render(<SetupComplete />);
    await waitFor(
      () => {
        jest.advanceTimersByTime(2_000);
        expect(screen.getByText('Still processing')).toBeTruthy();
      },
      { timeout: 10_000 }
    );
    jest.useRealTimers();
    expect(screen.queryByText("You're all set!")).toBeNull();
    expect(screen.queryByText(/subscription is active/i)).toBeNull();
    // It asked, repeatedly, rather than once and giving up.
    expect(mockedGetSub.mock.calls.length).toBeGreaterThan(1);
  });

  it('webhook lag: entitlement that lands on a later poll still celebrates', async () => {
    useSetupStore.setState({ hasDraft: () => false } as never);
    mockedGetSub
      .mockResolvedValueOnce({ isEntitled: false } as never)
      .mockResolvedValue({ isEntitled: true } as never);

    render(<SetupComplete />);
    await waitFor(() => expect(screen.getByText("You're all set!")).toBeTruthy(), {
      timeout: 5_000,
    });
  });

  it('a network failure on the check is not taken as a yes', async () => {
    jest.useFakeTimers();
    useSetupStore.setState({ hasDraft: () => false } as never);
    mockedGetSub.mockRejectedValue(new Error('offline'));

    render(<SetupComplete />);
    await waitFor(
      () => {
        jest.advanceTimersByTime(2_000);
        expect(screen.getByText('Still processing')).toBeTruthy();
      },
      { timeout: 10_000 }
    );
    jest.useRealTimers();
    expect(screen.queryByText("You're all set!")).toBeNull();
  });
});
