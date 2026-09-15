/**
 * "Switch to Monthly" for annual subscribers — effective at period end
 * (docs/sweeps/ANNUAL_DOWNGRADE_RECON.md option (a)).
 *
 *   criterion 1: an active-annual subscriber can switch — button → confirm
 *                dialog whose copy states the PERIOD-END semantics (nothing
 *                charged or refunded today) → POST /subscriptions/switch-plan/
 *   criterion 2: once scheduled, the card says "Switching to Monthly on
 *                {date}" and the current plan stays Annual — the switch
 *                entry is gone
 *   criterion 3: reversible — "Keep Annual" calls the undo endpoint and the
 *                card returns to the plain annual state
 *   criterion 4: display gating — no entry when already monthly, when a
 *                cancel is pending, or when cancelled/expired; the trial
 *                case is offered and its copy is trial-accurate
 *   criterion 5: the switch never opens a checkout, and a failure surfaces a
 *                real error with no false success
 *   criterion 6: billingCycle hardening — an ANNUAL subscription whose plan
 *                FK is NULL still reads as annual, so it is offered the
 *                downgrade and never the (guaranteed-400) upgrade
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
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
  cancelPlanChange: jest.fn(),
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
  opts: {
    plan?: subscriptionsService.ApiPlanDetail | null;
    billingInterval?: subscriptionsService.ApiSubscriptionDetail['billingInterval'];
    cancelAtPeriodEnd?: boolean;
    pendingPlan?: subscriptionsService.ApiPlanDetail | null;
    pendingPlanEffectiveAt?: string | null;
  } = {}
): subscriptionsService.ApiSubscriptionDetail => {
  const plan = opts.plan === undefined ? annualPlan : opts.plan;
  return {
    id: 'sub-1',
    plan,
    billingInterval: opts.billingInterval ?? plan?.interval ?? '',
    pendingPlan: opts.pendingPlan ?? null,
    pendingPlanEffectiveAt: opts.pendingPlanEffectiveAt ?? null,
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
  };
};

const scheduledSub = (status: ApiStatus = 'active') =>
  apiSub(status, { pendingPlan: monthlyPlan, pendingPlanEffectiveAt: '2026-08-20T00:00:00Z' });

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

describe('criterion 1 — active-annual schedules the downgrade', () => {
  it('button → period-end dialog → POST switch-plan', async () => {
    primeLoad(apiSub('active'));
    mockedService.switchPlan.mockResolvedValue(scheduledSub());
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Switch to Monthly'));

    // The copy is the contract: they keep the paid year, and no money moves
    // today. Anything implying an immediate switch would be a lie about what
    // the SubscriptionSchedule does.
    expect(screen.getByText(/stay on the annual plan until Aug 20, 2026/)).toBeTruthy();
    expect(screen.getByText(/\$7\.99\/month/)).toBeTruthy();
    expect(screen.getByText(/Nothing is charged or refunded today/)).toBeTruthy();

    fireEvent.press(screen.getByText('Switch'));
    await waitFor(() =>
      expect(mockedService.switchPlan).toHaveBeenCalledWith({ planId: 'plan-m' })
    );
    expect(apiErrorAlert).not.toHaveBeenCalled();
  });
});

describe('criterion 2 — the scheduled state is shown, current plan stays Annual', () => {
  it('card reads "Switching to Monthly on {date}" and the switch entry is gone', async () => {
    primeLoad(scheduledSub());
    render(<SubscriptionScreen />);

    expect(await screen.findByText(/Switching to Monthly on Aug 20, 2026/)).toBeTruthy();
    expect(screen.queryByText('Switch to Monthly')).toBeNull();
    // Not an upgrade offer either — the household is still on annual.
    expect(screen.queryByText('Switch to Annual')).toBeNull();
    // Still Annual today: status card title + the comparison card = 2.
    expect(screen.getAllByText('Annual')).toHaveLength(2);
  });
});

describe('criterion 3 — reversible', () => {
  it('Keep Annual calls the undo endpoint and the card returns to plain annual', async () => {
    primeLoad(scheduledSub());
    mockedService.cancelPlanChange.mockResolvedValue(apiSub('active'));
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Keep Annual'));

    await waitFor(() => expect(mockedService.cancelPlanChange).toHaveBeenCalledTimes(1));
    // Pending note gone, downgrade offered again, still annual.
    await waitFor(() => expect(screen.queryByText(/Switching to Monthly on/)).toBeNull());
    expect(screen.getByText('Switch to Monthly')).toBeTruthy();
    expect(apiErrorAlert).not.toHaveBeenCalled();
  });

  it('a failed undo surfaces an error and keeps the pending state', async () => {
    primeLoad(scheduledSub());
    const err = Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { detail: 'No scheduled plan change to cancel.' } },
    });
    mockedService.cancelPlanChange.mockRejectedValue(err);
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Keep Annual'));

    await waitFor(() =>
      expect(apiErrorAlert).toHaveBeenCalledWith(err, 'Could Not Cancel Plan Change')
    );
    expect(screen.getByText(/Switching to Monthly on Aug 20, 2026/)).toBeTruthy();
  });
});

describe('criterion 4 — display gating', () => {
  it('already monthly: the upgrade is offered, never the downgrade', async () => {
    primeLoad(apiSub('active', { plan: monthlyPlan }));
    render(<SubscriptionScreen />);

    await screen.findByText('Switch to Annual');
    expect(screen.queryByText('Switch to Monthly')).toBeNull();
  });

  it('pending-cancel annual: Resume is the only action', async () => {
    primeLoad(apiSub('active', { cancelAtPeriodEnd: true }));
    render(<SubscriptionScreen />);

    await screen.findByText('Resume Subscription');
    expect(screen.queryByText('Switch to Monthly')).toBeNull();
  });

  it('cancelled: Resubscribe path unchanged, no switch entry', async () => {
    primeLoad(apiSub('canceled'));
    render(<SubscriptionScreen />);

    await screen.findByText('Cancelled');
    expect(screen.queryByText('Switch to Monthly')).toBeNull();
    expect(screen.getByText('Resubscribe')).toBeTruthy();
  });

  it('expired: no switch entry', async () => {
    primeLoad(apiSub('unpaid'));
    render(<SubscriptionScreen />);

    await screen.findByText('Expired');
    expect(screen.queryByText('Switch to Monthly')).toBeNull();
  });

  it('trialing annual: offered, with trial-accurate copy', async () => {
    primeLoad(apiSub('trialing'));
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Switch to Monthly'));
    expect(screen.getByText(/trial runs until Jul 27, 2026 with nothing more to pay/)).toBeTruthy();
    expect(screen.getByText(/Nothing is charged today/)).toBeTruthy();
  });
});

describe('criterion 5 — never a checkout, no false success', () => {
  it('a successful downgrade never calls createCheckout', async () => {
    primeLoad(apiSub('active'));
    mockedService.switchPlan.mockResolvedValue(scheduledSub());
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Switch to Monthly'));
    fireEvent.press(screen.getByText('Switch'));
    await waitFor(() => expect(mockedService.switchPlan).toHaveBeenCalledTimes(1));

    expect(mockedService.createCheckout).not.toHaveBeenCalled();
  });

  it('a rejected downgrade → apiErrorAlert, card stays annual with the entry intact', async () => {
    primeLoad(apiSub('active'));
    const err = Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { detail: 'Stripe is not configured on the server.' } },
    });
    mockedService.switchPlan.mockRejectedValue(err);
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Switch to Monthly'));
    fireEvent.press(screen.getByText('Switch'));

    await waitFor(() => expect(apiErrorAlert).toHaveBeenCalledWith(err, 'Could Not Switch Plans'));
    // No false success: nothing claims a scheduled change.
    expect(screen.queryByText(/Switching to Monthly on/)).toBeNull();
    expect(screen.getByText('Switch to Monthly')).toBeTruthy();
  });
});

describe('criterion 6 — billingCycle hardening (NULL plan FK)', () => {
  it('an annual sub with a NULL plan FK is offered the downgrade, not the upgrade', async () => {
    // The 2026-07-21 price-id churn shape. Before the fix this row read as
    // MONTHLY, so the household was shown "Switch to Annual" (a guaranteed
    // 400) and could never reach the downgrade at all.
    primeLoad(apiSub('active', { plan: null, billingInterval: 'yearly' }));
    render(<SubscriptionScreen />);

    expect(await screen.findByText('Switch to Monthly')).toBeTruthy();
    expect(screen.queryByText('Switch to Annual')).toBeNull();
  });

  it('the annual comparison card is marked current for that same row', async () => {
    primeLoad(apiSub('active', { plan: null, billingInterval: 'yearly' }));
    render(<SubscriptionScreen />);

    await screen.findByText('Switch to Monthly');
    // One marker, on the annual card — not on monthly.
    expect(screen.getAllByText('Current plan')).toHaveLength(1);
  });

  it('falls back to the plan FK when the server sends no interval', async () => {
    // A client running against a backend that predates billing_interval.
    primeLoad(apiSub('active', { plan: annualPlan, billingInterval: '' }));
    render(<SubscriptionScreen />);

    expect(await screen.findByText('Switch to Monthly')).toBeTruthy();
  });
});
