/**
 * Group A — subscription unblock, screen behavior
 * (docs/sweeps/FINAL_POLISH_RECON.md §1).
 *
 *   criterion 1: a live-status sub with a NULL plan renders the subscribed
 *                card (safe fallback label), NOT "No Active Subscription",
 *                and offers no checkout entry
 *   criterion 2: the "none → checkout → 409 → reload → none" loop cannot
 *                occur — the subscribe screen shows the already-subscribed
 *                wall for a null-plan live sub, and the reload leg keeps it
 *   criterion 4: pending-cancel shows a working Resume action → POST
 *                /subscriptions/resume/ → card returns to the normal state
 *   criterion 5: resume never calls checkout (no second Stripe sub)
 *   criterion 6: a genuinely cancelled account still reaches Resubscribe
 */
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  // subscribe.tsx's S-28 focus guard; inert here.
  useFocusEffect: jest.fn(),
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: mockReplace }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: jest.fn(() => Promise.resolve({ type: 'dismiss' })),
}));

jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(),
  getMySubscription: jest.fn(),
  listTransactions: jest.fn(),
  cancelSubscription: jest.fn(),
  resumeSubscription: jest.fn(),
  createCheckout: jest.fn(),
}));

import SubscriptionScreen from '../../app/(admin)/subscription/index';
import SubscribeScreen from '../../app/(admin)/subscription/subscribe';
import * as subscriptionsService from '../../src/services/subscriptions';
import { useSubscriptionStore } from '../../src/stores';
import { restorePlatform, setPlatform } from '../helpers/platform';

// ★ Apple 3.1.1: the in-app billing controls this suite drives (Switch to
// Annual / Switch to Monthly / Resume / Keep Annual) are now WEB-ONLY. On
// native they charged the saved card with no browser hand-off, which is the
// literal text of the third rejection; native links out instead. They are
// gated rather than deleted because app/(admin)/subscription/index.tsx is a
// single shared component that the web build also serves — and the web build
// is where the native link-out sends people.
//
// The behaviour asserted below is unchanged and still reachable; only the
// platform that renders it moved. The NATIVE branch (controls absent,
// link-out present) is covered by SubscriptionNativeLinkOut.test.tsx.
beforeEach(() => setPlatform('web'));
afterEach(() => restorePlatform());

const mockedService = subscriptionsService as jest.Mocked<typeof subscriptionsService>;

const apiPlan: subscriptionsService.ApiPlanDetail = {
  id: 'plan-m',
  stripePriceId: 'price_123',
  name: 'Monthly',
  description: '',
  amountCents: 799,
  currency: 'usd',
  interval: 'monthly',
  features: ['All features'],
  isRecommended: false,
};

type ApiStatus = 'trialing' | 'active' | 'canceled';

const apiSub = (
  status: ApiStatus,
  opts: { plan?: subscriptionsService.ApiPlanDetail | null; cancelAtPeriodEnd?: boolean } = {}
): subscriptionsService.ApiSubscriptionDetail => ({
  id: 'sub-1',
  plan: opts.plan ?? null,
  billingInterval: opts.plan?.interval ?? '',
  pendingPlan: null,
  pendingPlanEffectiveAt: null,
  status,
  isEntitled: status !== 'canceled',
  startedAt: '2026-07-14T00:00:00Z',
  trialEndsAt: status === 'trialing' ? '2026-07-27T00:00:00Z' : null,
  currentPeriodStart: '2026-07-14T00:00:00Z',
  currentPeriodEnd: '2026-08-14T00:00:00Z',
  cancelAtPeriodEnd: opts.cancelAtPeriodEnd ?? false,
  isBillingManaged: true,
  provider: 'stripe' as const,
  consentRecorded: false,
  canceledAt: status === 'canceled' ? '2026-07-15T00:00:00Z' : null,
});

function primeLoad(sub: subscriptionsService.ApiSubscriptionDetail) {
  mockedService.listPlans.mockResolvedValue([apiPlan]);
  mockedService.getMySubscription.mockResolvedValue(sub);
  mockedService.listTransactions.mockResolvedValue([]);
}

beforeEach(() => {
  jest.clearAllMocks();
  useSubscriptionStore.setState({
    subscription: null,
    plans: [],
    transactions: [],
    loading: false,
    stripePriceIdByPlanId: {},
  });
});

describe('criterion 1 — null-plan live sub renders the subscribed card', () => {
  it('trialing + null plan: trial card with fallback label, no subscribe entries', async () => {
    primeLoad(apiSub('trialing', { plan: null }));
    render(<SubscriptionScreen />);

    // Safe fallback label — getActivePlan() resolves nothing.
    await screen.findByText('Trial');
    expect(
      screen.getByText(
        "You're already subscribed — your plan continues automatically after the trial."
      )
    ).toBeTruthy();
    expect(screen.queryByText('No Active Subscription')).toBeNull();
    expect(screen.queryByText('Subscribe Now')).toBeNull();
    expect(screen.queryByText('Change Plan')).toBeNull();
  });

  it('active + null plan: active card with fallback label, no subscribe entries', async () => {
    primeLoad(apiSub('active', { plan: null }));
    render(<SubscriptionScreen />);

    await screen.findByText('Active');
    expect(screen.getByText(/Renews Aug 14, 2026/)).toBeTruthy();
    expect(screen.queryByText('No Active Subscription')).toBeNull();
    expect(screen.queryByText('Subscribe Now')).toBeNull();
    expect(screen.queryByText('Change Plan')).toBeNull();
  });
});

describe('criterion 2 — the 409 loop cannot occur', () => {
  it('subscribe screen shows the already-subscribed wall for a null-plan live sub, and the reload leg keeps it', async () => {
    primeLoad(apiSub('trialing', { plan: null }));
    render(<SubscribeScreen />);

    // The state that used to offer the plan picker (mapper nulled the sub)
    // now engages the guard instead.
    await screen.findByText("You're Already Subscribed");
    expect(screen.queryByText('Subscribe on the web')).toBeNull();
    expect(mockedService.createCheckout).not.toHaveBeenCalled();

    // The loop's reload leg (what the 409 handler does) never re-nulls the
    // sub, so the wall persists — no "none → checkout → 409 → reload →
    // none" cycle is reachable.
    await act(async () => {
      await useSubscriptionStore.getState().load();
    });
    expect(useSubscriptionStore.getState().subscription).not.toBeNull();
    expect(screen.getByText("You're Already Subscribed")).toBeTruthy();
    expect(mockedService.createCheckout).not.toHaveBeenCalled();
  });
});

describe('criteria 4 + 5 — pending-cancel Resume action', () => {
  it('trial pending-cancel: Resume calls POST /subscriptions/resume/ and the card returns to normal', async () => {
    primeLoad(apiSub('trialing', { plan: apiPlan, cancelAtPeriodEnd: true }));
    mockedService.resumeSubscription.mockResolvedValue(
      apiSub('trialing', { plan: apiPlan, cancelAtPeriodEnd: false })
    );
    render(<SubscriptionScreen />);

    // Pending-cancel card with the new Resume affordance.
    await screen.findByText(/won't renew — you won't be charged/);
    const resumeButton = screen.getByText('Resume Subscription');
    fireEvent.press(resumeButton);

    await waitFor(() => expect(mockedService.resumeSubscription).toHaveBeenCalledTimes(1));

    // Back to the normal trial card: auto-continue note + Cancel again.
    await screen.findByText(/your plan continues automatically after the trial/);
    expect(screen.queryByText(/won't renew — you won't be charged/)).toBeNull();
    expect(screen.getByText('Cancel Subscription')).toBeTruthy();
    // criterion 5: the resume path never opens a checkout.
    expect(mockedService.createCheckout).not.toHaveBeenCalled();
  });

  it('active pending-cancel: Resume shows next to "Cancels {date}" and un-cancels', async () => {
    primeLoad(apiSub('active', { plan: apiPlan, cancelAtPeriodEnd: true }));
    mockedService.resumeSubscription.mockResolvedValue(
      apiSub('active', { plan: apiPlan, cancelAtPeriodEnd: false })
    );
    render(<SubscriptionScreen />);

    await screen.findByText(/Cancels Aug 14, 2026/);
    fireEvent.press(screen.getByText('Resume Subscription'));

    await waitFor(() => expect(mockedService.resumeSubscription).toHaveBeenCalledTimes(1));
    await screen.findByText(/Renews Aug 14, 2026/);
    expect(screen.queryByText(/Cancels Aug 14, 2026/)).toBeNull();
    expect(mockedService.createCheckout).not.toHaveBeenCalled();
  });
});

describe('criterion 6 — genuinely cancelled accounts can still resubscribe', () => {
  it('canceled status (even with a null plan) renders the Cancelled card with Resubscribe', async () => {
    primeLoad(apiSub('canceled', { plan: null }));
    render(<SubscriptionScreen />);

    await screen.findByText('Cancelled');
    const resubscribe = screen.getByText('Resubscribe');
    fireEvent.press(resubscribe);
    expect(mockPush).toHaveBeenCalledWith('/(admin)/subscription/subscribe');
    expect(screen.queryByText('Resume Subscription')).toBeNull();
  });
});
