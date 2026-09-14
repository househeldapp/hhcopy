/**
 * Plan comparison on the subscription screen (PLAN_COMPARISON_RECON).
 *
 *   criterion 1: both plans render with prices, the annual per-month
 *                breakdown, BEST VALUE badge, and the SAVE 58% line — all
 *                from the store's existing /subscriptions/plans/ data
 *   criterion 2: the household's CURRENT plan is clearly marked (keyed on
 *                billingCycle, so it survives a NULL plan FK); the marker
 *                coexists with BEST VALUE for annual subscribers
 *   criterion 3: the comparison is informational — Switch to Annual keeps
 *                its Path B gating (#550): monthly-live only; already-annual
 *                and pending-cancel see the comparison with no switch entry
 *   criterion 4: no-subscription states still see the comparison (no
 *                current-plan marker) and their existing actions unchanged
 *   criterion 5: no hardcoded prices — a changed plan payload changes the
 *                rendered price
 *   criterion 6: the marker tracks the LIVE subscription state, not
 *                billingCycle alone — cancelling (terminal or pending)
 *                clears it, resuming restores it, switch gating unchanged
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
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

import SubscriptionScreen from '../../app/(admin)/subscription/index';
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

const monthlyPlan: subscriptionsService.ApiPlanDetail = {
  id: 'plan-m',
  stripePriceId: 'price_monthly',
  name: 'Monthly',
  description: '',
  amountCents: 799,
  currency: 'usd',
  interval: 'monthly',
  features: ['Unlimited family members'],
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
  features: ['Unlimited family members', 'SAVE 58% vs monthly'],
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

function primeLoad(
  sub: subscriptionsService.ApiSubscriptionDetail | null,
  plans: subscriptionsService.ApiPlanDetail[] = [monthlyPlan, annualPlan]
) {
  mockedService.listPlans.mockResolvedValue(plans);
  mockedService.getMySubscription.mockResolvedValue(
    sub ?? ({ id: '', plan: null, status: 'none' } as subscriptionsService.ApiSubscriptionDetail)
  );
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

describe('criterion 1 — both plans with prices, per-month math, badge, savings', () => {
  it('renders the full comparison from the plan data', async () => {
    primeLoad(apiSub('active'));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    expect(screen.getByText('$7.99/mo')).toBeTruthy();
    expect(screen.getByText('$39.99/yr')).toBeTruthy();
    expect(screen.getByText('$3.33/mo')).toBeTruthy(); // annual per-month breakdown
    expect(screen.getByText('BEST VALUE')).toBeTruthy();
    expect(screen.getByText('SAVE 58% vs monthly')).toBeTruthy();
  });
});

describe('criterion 2 — current plan clearly marked', () => {
  it('marks exactly one card current for a monthly subscriber', async () => {
    primeLoad(apiSub('active'));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    expect(screen.getAllByText('Current plan')).toHaveLength(1);
    // The switch entry proves the marked plan is the monthly one — an
    // annual-current subscriber would have no switch (criterion 3).
    expect(screen.getByText('Switch to Annual')).toBeTruthy();
  });

  it('marks the annual card current for an annual subscriber — coexisting with BEST VALUE', async () => {
    primeLoad(apiSub('active', { plan: annualPlan }));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    expect(screen.getAllByText('Current plan')).toHaveLength(1);
    expect(screen.getByText('BEST VALUE')).toBeTruthy();
  });

  it('marks current even when the live sub has a NULL plan FK (billingCycle fallback)', async () => {
    primeLoad(apiSub('active', { plan: null }));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    // NULL plan maps to billingCycle 'monthly' — the monthly card is marked.
    expect(screen.getAllByText('Current plan')).toHaveLength(1);
  });
});

describe('criterion 3 — comparison always visible, switch stays Path-B-gated', () => {
  it('already-annual: comparison shown, no switch entry', async () => {
    primeLoad(apiSub('active', { plan: annualPlan }));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    expect(screen.getByText('$7.99/mo')).toBeTruthy();
    expect(screen.queryByText('Switch to Annual')).toBeNull();
  });

  it('pending-cancel monthly: comparison shown, no switch entry', async () => {
    primeLoad(apiSub('active', { cancelAtPeriodEnd: true }));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    expect(screen.queryByText('Switch to Annual')).toBeNull();
    expect(screen.getByText('Resume Subscription')).toBeTruthy();
  });
});

describe('criterion 6 — the current marker tracks the live subscription state', () => {
  it('pending-cancel clears the current-plan marker', async () => {
    primeLoad(apiSub('active', { cancelAtPeriodEnd: true }));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    // Keyed on billingCycle ALONE, the marker survived a cancel — the blue
    // highlight sat on a plan the household is leaving (device-confirmed).
    expect(screen.queryByText('Current plan')).toBeNull();
  });

  it('cancelling clears the marker and resuming restores it', async () => {
    primeLoad(apiSub('active'));
    mockedService.cancelSubscription.mockResolvedValue(
      apiSub('active', { cancelAtPeriodEnd: true })
    );
    mockedService.resumeSubscription.mockResolvedValue(apiSub('active'));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    expect(screen.getAllByText('Current plan')).toHaveLength(1);

    // Cancel → confirm ("Cancel" is the dialog's confirm label).
    fireEvent.press(screen.getByText('Cancel Subscription'));
    fireEvent.press(screen.getByText('Cancel'));
    await waitFor(() => expect(mockedService.cancelSubscription).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Current plan')).toBeNull());

    // Resume → the marker comes back on the same plan.
    fireEvent.press(screen.getByText('Resume Subscription'));
    await waitFor(() => expect(mockedService.resumeSubscription).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getAllByText('Current plan')).toHaveLength(1));
  });

  it('switch gating is unchanged by the marker fix', async () => {
    // Monthly + live + no pending cancel is still the one state that offers
    // the Path B switch (#550) — and it is exactly the marked state.
    primeLoad(apiSub('active'));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    expect(screen.getAllByText('Current plan')).toHaveLength(1);
    expect(screen.getByText('Switch to Annual')).toBeTruthy();
  });
});

describe('criterion 4 — no-subscription states', () => {
  it('cancelled: comparison shown, NO current marker, Resubscribe unchanged', async () => {
    primeLoad(apiSub('canceled'));
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    // A cancelled sub keeps its billingCycle, so the marker used to stick to
    // a plan the household is no longer on. Terminal cancelled = not current.
    expect(screen.queryByText('Current plan')).toBeNull();
    expect(screen.getByText('Resubscribe')).toBeTruthy();
    expect(screen.queryByText('Switch to Annual')).toBeNull();
  });

  it('no subscription at all: comparison shown with NO current marker, Subscribe Now unchanged', async () => {
    primeLoad(null);
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    expect(screen.queryByText('Current plan')).toBeNull();
    expect(screen.getByText('Subscribe Now')).toBeTruthy();
  });
});

describe('criterion 5 — prices come from the plan data, not literals', () => {
  it('a changed plan payload changes the rendered price', async () => {
    primeLoad(apiSub('active'), [
      { ...monthlyPlan, amountCents: 899 },
      { ...annualPlan, amountCents: 4499 },
    ]);
    render(<SubscriptionScreen />);

    await screen.findByText('Plans');
    expect(screen.getByText('$8.99/mo')).toBeTruthy();
    expect(screen.getByText('$44.99/yr')).toBeTruthy();
    expect(screen.getByText('$3.75/mo')).toBeTruthy(); // 44.99 / 12
  });
});
