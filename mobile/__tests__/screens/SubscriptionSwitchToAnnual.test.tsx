/**
 * Path B — "Switch to Annual" for existing subscribers
 * (docs/sweeps/ANNUAL_PURCHASABLE_RECON.md).
 *
 *   criterion 1: an active-monthly subscriber can switch — button → confirm
 *                dialog (proration copy) → POST /subscriptions/switch-plan/
 *                → the card reflects the annual plan
 *   criterion 2: a trialing subscriber can switch — dialog says the trial runs
 *                to its end with nothing more to pay (never "free": the week
 *                was bought with the non-refundable $1); the post-switch card
 *                is still the trial card (trial preserved) on the annual plan
 *   criterion 3: upgrade-only display gating — no switch entry when already
 *                annual, pending-cancel, cancelled, or expired (the last two
 *                keep their Resubscribe path unchanged)
 *   criterion 4: the switch never opens a checkout (in-place modify — no
 *                second Stripe sub can be stacked)
 *   criterion 5: a failed switch surfaces a real error via apiErrorAlert and
 *                the card does NOT show annual (no false success)
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  // subscribe.tsx's S-28 focus guard; inert here.
  useFocusEffect: jest.fn(),
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(),
  getMySubscription: jest.fn(),
  listTransactions: jest.fn(),
  cancelSubscription: jest.fn(),
  resumeSubscription: jest.fn(),
  switchPlan: jest.fn(),
  createCheckout: jest.fn(),
}));

jest.mock('../../src/utils/apiErrorAlert', () => ({
  __esModule: true,
  apiErrorAlert: jest.fn(),
}));

import SubscriptionScreen from '../../app/(admin)/subscription/index';
import * as subscriptionsService from '../../src/services/subscriptions';
import { apiErrorAlert } from '../../src/utils/apiErrorAlert';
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

const monthlyPlan: subscriptionsService.ApiPlanDetail = {
  id: 'plan-m',
  stripePriceId: 'price_monthly',
  name: 'Monthly',
  description: '',
  amountCents: 799,
  currency: 'usd',
  interval: 'monthly',
  features: ['All features'],
  isRecommended: false,
};

const annualPlan: subscriptionsService.ApiPlanDetail = {
  id: 'plan-a',
  stripePriceId: 'price_annual',
  name: 'Annual',
  description: '',
  amountCents: 3999,
  currency: 'usd',
  interval: 'yearly',
  features: ['All features'],
  isRecommended: true,
};

type ApiStatus = 'trialing' | 'active' | 'canceled' | 'unpaid';

const apiSub = (
  status: ApiStatus,
  opts: { plan?: subscriptionsService.ApiPlanDetail | null; cancelAtPeriodEnd?: boolean } = {}
): subscriptionsService.ApiSubscriptionDetail => ({
  id: 'sub-1',
  plan: opts.plan === undefined ? monthlyPlan : opts.plan,
  billingInterval: (opts.plan === undefined ? monthlyPlan : opts.plan)?.interval ?? '',
  pendingPlan: null,
  pendingPlanEffectiveAt: null,
  status,
  isEntitled: status === 'trialing' || status === 'active',
  startedAt: '2026-07-20T00:00:00Z',
  trialEndsAt: status === 'trialing' ? '2026-07-27T00:00:00Z' : null,
  currentPeriodStart: '2026-07-20T00:00:00Z',
  currentPeriodEnd: '2026-08-20T00:00:00Z',
  cancelAtPeriodEnd: opts.cancelAtPeriodEnd ?? false,
  isBillingManaged: true,
  provider: 'stripe' as const,
  consentRecorded: false,
  canceledAt: status === 'canceled' ? '2026-07-21T00:00:00Z' : null,
});

function primeLoad(sub: subscriptionsService.ApiSubscriptionDetail) {
  mockedService.listPlans.mockResolvedValue([monthlyPlan, annualPlan]);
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

describe('criterion 1 — active-monthly switches to annual', () => {
  it('button → proration dialog → POST switch-plan → card shows Annual', async () => {
    primeLoad(apiSub('active'));
    mockedService.switchPlan.mockResolvedValue(apiSub('active', { plan: annualPlan }));
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Switch to Annual'));
    // Dialog copy must match the prorated immediate swap.
    expect(screen.getByText(/unused part of your current month is credited/)).toBeTruthy();
    expect(screen.getByText(/\$39\.99\/year/)).toBeTruthy();

    fireEvent.press(screen.getByText('Switch'));
    await waitFor(() =>
      expect(mockedService.switchPlan).toHaveBeenCalledWith({ planId: 'plan-a' })
    );

    // Card reflects annual from the endpoint response. Two matches = status
    // card title + the always-on comparison card (PLAN_COMPARISON_RECON);
    // one match would mean only the comparison card, i.e. no switch shown.
    await screen.findAllByText('Annual');
    expect(screen.getAllByText('Annual')).toHaveLength(2);
    expect(screen.queryByText('Switch to Annual')).toBeNull();
    expect(apiErrorAlert).not.toHaveBeenCalled();
  });
});

describe('criterion 2 — trialing switches with the trial preserved', () => {
  it('dialog promises nothing more to pay until trial end; post-switch card is still the trial card on Annual', async () => {
    primeLoad(apiSub('trialing'));
    mockedService.switchPlan.mockResolvedValue(apiSub('trialing', { plan: annualPlan }));
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Switch to Annual'));
    expect(screen.getByText(/trial runs until Jul 27, 2026 with nothing more to pay/)).toBeTruthy();

    fireEvent.press(screen.getByText('Switch'));
    await waitFor(() =>
      expect(mockedService.switchPlan).toHaveBeenCalledWith({ planId: 'plan-a' })
    );

    // Still trialing (trial_ends_at preserved server-side), now on Annual.
    // (2 matches: trial card title + the always-on comparison card.)
    await screen.findAllByText('Annual');
    expect(screen.getAllByText('Annual')).toHaveLength(2);
    expect(screen.getByText(/Trial ends in/)).toBeTruthy();
    expect(screen.queryByText('Switch to Annual')).toBeNull();
  });
});

describe('criterion 3 — display gating (upgrade-only, Resubscribe unchanged)', () => {
  it('already-annual: no switch entry', async () => {
    primeLoad(apiSub('active', { plan: annualPlan }));
    render(<SubscriptionScreen />);

    await screen.findAllByText('Annual');
    expect(screen.queryByText('Switch to Annual')).toBeNull();
  });

  it('pending-cancel monthly: Resume is the only action, no switch entry', async () => {
    primeLoad(apiSub('active', { cancelAtPeriodEnd: true }));
    render(<SubscriptionScreen />);

    await screen.findByText('Resume Subscription');
    expect(screen.queryByText('Switch to Annual')).toBeNull();
  });

  it('cancelled: Resubscribe path unchanged, no switch entry', async () => {
    primeLoad(apiSub('canceled'));
    render(<SubscriptionScreen />);

    await screen.findByText('Cancelled');
    expect(screen.queryByText('Switch to Annual')).toBeNull();
    fireEvent.press(screen.getByText('Resubscribe'));
    expect(mockPush).toHaveBeenCalledWith('/(admin)/subscription/subscribe');
  });

  it('expired: Resubscribe path unchanged, no switch entry', async () => {
    primeLoad(apiSub('unpaid'));
    render(<SubscriptionScreen />);

    await screen.findByText('Expired');
    expect(screen.queryByText('Switch to Annual')).toBeNull();
    expect(screen.getByText('Resubscribe')).toBeTruthy();
  });
});

describe('criterion 4 — never a checkout', () => {
  it('a successful switch never calls createCheckout', async () => {
    primeLoad(apiSub('active'));
    mockedService.switchPlan.mockResolvedValue(apiSub('active', { plan: annualPlan }));
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Switch to Annual'));
    fireEvent.press(screen.getByText('Switch'));
    await waitFor(() => expect(mockedService.switchPlan).toHaveBeenCalledTimes(1));

    expect(mockedService.createCheckout).not.toHaveBeenCalled();
  });
});

describe('criterion 5 — failure surfaces a real error, no false success', () => {
  it('a rejected switch → apiErrorAlert, card stays Monthly with the switch entry intact', async () => {
    primeLoad(apiSub('active'));
    const err = Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { detail: "You're already on the annual plan." } },
    });
    mockedService.switchPlan.mockRejectedValue(err);
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Switch to Annual'));
    fireEvent.press(screen.getByText('Switch'));

    await waitFor(() => expect(apiErrorAlert).toHaveBeenCalledWith(err, 'Could Not Switch Plans'));
    // No false success: still the monthly card (status title + comparison
    // card = 2 matches), switch entry still offered.
    expect(screen.getAllByText('Monthly')).toHaveLength(2);
    expect(screen.getByText('Switch to Annual')).toBeTruthy();
  });
});
