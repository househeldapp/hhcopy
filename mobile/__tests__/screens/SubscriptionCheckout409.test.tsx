/**
 * Recon 2 #3 — subscription checkout 409 UX.
 *
 * An already-subscribed household (trialing/active/past_due) used to be
 * routable into the subscribe/checkout flow, where POST
 * /subscriptions/checkout/ is guaranteed to 409 and the failure screen
 * rendered axios's raw "Request failed with status code 409".
 *
 *   criterion 1: an active/trialing subscriber is not routed into a
 *                checkout that 409s (subscribe-screen guard + index
 *                entries hidden)
 *   criterion 2: a 409 renders "You already have an active subscription.",
 *                never the raw status-code string
 *   criterion 3: a not-subscribed user's checkout flow is unchanged
 *   criterion 4: other checkout errors keep their own message
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  // subscribe.tsx's S-28 focus guard; inert here.
  useFocusEffect: jest.fn(),
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: mockReplace }),
  // Path A: subscribe.tsx reads the externalReturn param on mount.
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: jest.fn(() => Promise.resolve({ type: 'dismiss' })),
}));

import SubscribeScreen from '../../app/(admin)/subscription/subscribe';
import SubscriptionScreen from '../../app/(admin)/subscription/index';
import { useSubscriptionStore } from '../../src/stores';
import type { Subscription, SubscriptionPlan } from '../../src/types';
import { passExternalCheckoutInterstitial } from '../helpers/externalCheckout';

const monthlyPlan: SubscriptionPlan = {
  id: 'plan-m',
  name: 'Monthly',
  monthlyPrice: 7.99,
  yearlyPrice: 0,
  maxMembers: 0,
  maxChoresPerWeek: 0,
  features: ['All features'],
  isRecommended: false,
};

const mkSubscription = (status: Subscription['status']): Subscription => ({
  id: 'sub-1',
  planId: 'plan-m',
  status,
  billingCycle: 'monthly',
  startedAt: '2026-07-01T00:00:00Z',
  renewsAt: '2026-08-01T00:00:00Z',
  trialEndsAt: status === 'trial' ? '2026-07-25T00:00:00Z' : null,
  cancelledAt: null,
  cancelAtPeriodEnd: false,
  isBillingManaged: true,
  provider: 'stripe' as const,
  pendingPlanName: null,
  pendingPlanEffectiveAt: null,
});

// Axios-shaped rejection — production code duck-types response.status
// (jest's axios mock returns false from isAxiosError, so shape is the
// only reliable signal here, matching profile-select.tsx's pattern).
const axiosLikeError = (status: number, message: string): Error =>
  Object.assign(new Error(message), { response: { status } });

const mockLoad = jest.fn(() => Promise.resolve());
const mockCreateCheckout = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null,
    transactions: [],
    loading: false,
    load: mockLoad,
    createCheckout: mockCreateCheckout,
    pollUntilEntitled: jest.fn(() => Promise.resolve(true)),
  } as never);
});

describe('Subscribe screen — already-subscribed guard (criterion 1)', () => {
  it.each(['active', 'trial'] as const)(
    'a %s subscriber sees the nothing-to-do state, not the plan picker',
    status => {
      useSubscriptionStore.setState({ subscription: mkSubscription(status) });
      render(<SubscribeScreen />);

      expect(screen.getByText("You're Already Subscribed")).toBeTruthy();
      expect(screen.queryByText('Monthly')).toBeNull();
      expect(screen.queryByText('Subscribe on the web')).toBeNull();
      expect(mockCreateCheckout).not.toHaveBeenCalled();
    }
  );

  it('"Back to Subscription" returns to the subscription screen', () => {
    useSubscriptionStore.setState({ subscription: mkSubscription('active') });
    render(<SubscribeScreen />);

    fireEvent.press(screen.getByText('Back to Subscription'));
    expect(mockReplace).toHaveBeenCalledWith('/(admin)/subscription');
  });
});

describe('Subscription screen — checkout entries hidden while subscribed (criterion 1)', () => {
  it('active subscriber: no Change Plan row into checkout', () => {
    useSubscriptionStore.setState({ subscription: mkSubscription('active') });
    render(<SubscriptionScreen />);

    expect(screen.queryByText('Change Plan')).toBeNull();
    // Managing the live subscription stays available.
    expect(screen.getByText('Cancel Subscription')).toBeTruthy();
  });

  it('trialing subscriber: no Subscribe button, already-subscribed note instead', () => {
    useSubscriptionStore.setState({ subscription: mkSubscription('trial') });
    render(<SubscriptionScreen />);

    expect(screen.queryByText('Subscribe')).toBeNull();
    expect(screen.queryByText('Change Plan')).toBeNull();
    expect(
      screen.getByText(
        "You're already subscribed — your plan continues automatically after the trial."
      )
    ).toBeTruthy();
  });

  it('not-subscribed household keeps its subscribe entries (criterion 3)', () => {
    render(<SubscriptionScreen />);

    expect(screen.getByText('Subscribe Now')).toBeTruthy();
    expect(screen.getByText('Change Plan')).toBeTruthy();
  });

  it('cancelled subscription keeps Resubscribe (checkout accepts status=canceled)', () => {
    useSubscriptionStore.setState({ subscription: mkSubscription('cancelled') });
    render(<SubscriptionScreen />);

    expect(screen.getByText('Resubscribe')).toBeTruthy();
  });
});

describe('Subscribe screen — checkout errors (criteria 2 + 4)', () => {
  const startCheckout = async () => {
    render(<SubscribeScreen />);
    fireEvent.press(screen.getByText('Monthly'));
    fireEvent.press(screen.getByText('Subscribe on the web'));
    // ★ Hand-off interstitial before the browser opens (Apple 3.1.1).
    await passExternalCheckoutInterstitial();
    await waitFor(() => expect(mockCreateCheckout).toHaveBeenCalled());
  };

  it('criterion 2: a 409 shows the clear copy, not "Request failed with status code 409"', async () => {
    mockCreateCheckout.mockRejectedValueOnce(
      axiosLikeError(409, 'Request failed with status code 409')
    );
    await startCheckout();

    await waitFor(() =>
      expect(screen.getByText('You already have an active subscription.')).toBeTruthy()
    );
    expect(screen.queryByText('Request failed with status code 409')).toBeNull();
    // The stale local mirror is refreshed so the select-step guard engages.
    expect(mockLoad).toHaveBeenCalledTimes(2); // mount + 409 refresh
  });

  // ERROR_MESSAGE_SWEEP #3 — retargeted, not deleted. Criterion 4 still
  // holds (a real failure must not be swallowed into the 409 copy), but it
  // was implemented as `err.message`, which on an AxiosError is axios's OWN
  // text. This screen is on the signup path a reviewer walks, so "Network
  // Error" / "Request failed with status code 500" was reaching a parent.
  // The server's `detail` is the message written for a human; axios's never was.
  it("criterion 4: a non-409 failure shows the SERVER's message, not axios's", async () => {
    mockCreateCheckout.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 400'), {
        response: { status: 400, data: { detail: 'User has no household yet.' } },
      })
    );
    await startCheckout();

    await waitFor(() => expect(screen.getByText('User has no household yet.')).toBeTruthy());
    expect(screen.queryByText('You already have an active subscription.')).toBeNull();
  });

  it('criterion 4b: a bare network failure shows plain copy, never "Network Error"', async () => {
    mockCreateCheckout.mockRejectedValueOnce(new Error('Network Error'));
    await startCheckout();

    await waitFor(() =>
      expect(screen.getByText('Could not start checkout. Please try again.')).toBeTruthy()
    );
    expect(screen.queryByText('Network Error')).toBeNull();
  });

  it('criterion 3: a not-subscribed user still reaches checkout with the selected plan', async () => {
    mockCreateCheckout.mockResolvedValueOnce({ url: 'https://stripe.test/c', sessionId: 's1' });
    await startCheckout();

    // No trialDays: trial policy is server-owned (R1) — the client must not
    // send one.
    expect(mockCreateCheckout).toHaveBeenCalledWith(
      'plan-m',
      expect.not.objectContaining({ trialDays: expect.anything() })
    );
  });
});
