/**
 * Trial-cancel gap (docs/sweeps/SUBSCRIPTION_CANCEL_PLAN_SWITCH_RECON.md §1).
 *
 * Cancel was fully wired but only surfaced on the `active` status card —
 * trialing households (every new real account's first 7 days) had NO cancel
 * affordance, while (setup)/payment.tsx promises "cancel anytime in
 * Settings → Subscription".
 *
 *   criterion 1: a trialing subscriber sees Cancel and it routes through the
 *                EXISTING cancel path (same POST /subscriptions/cancel/
 *                service call the active card uses); the cancel succeeds
 *   criterion 2: the trial confirm copy says trial ends / no charge — not the
 *                active-sub period-end copy
 *   criterion 3: after a successful cancel the card shows the pending-cancel
 *                state instead of "Renews {date}" + Cancel (both trial and
 *                active variants)
 *   criterion 4: the active-sub cancel path is UNCHANGED — same button, same
 *                period-end copy, same service call
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(),
  getMySubscription: jest.fn(),
  listTransactions: jest.fn(),
  cancelSubscription: jest.fn(),
  createCheckout: jest.fn(),
}));

import SubscriptionScreen from '../../app/(admin)/subscription/index';
import * as subscriptionsService from '../../src/services/subscriptions';
import { useSubscriptionStore } from '../../src/stores';

const apiPlan = {
  id: 'plan-m',
  stripePriceId: 'price_123',
  name: 'Monthly',
  description: '',
  amountCents: 799,
  currency: 'usd',
  interval: 'monthly' as const,
  features: ['All features'],
  isRecommended: false,
};

const apiSub = (status: 'trialing' | 'active', cancelAtPeriodEnd = false) => ({
  id: 'sub-1',
  plan: apiPlan,
  billingInterval: apiPlan.interval,
  pendingPlan: null,
  pendingPlanEffectiveAt: null,
  status,
  isEntitled: true,
  startedAt: '2026-07-14T00:00:00Z',
  trialEndsAt: status === 'trialing' ? '2026-07-27T00:00:00Z' : null,
  currentPeriodStart: '2026-07-14T00:00:00Z',
  currentPeriodEnd: status === 'trialing' ? '2026-07-27T00:00:00Z' : '2026-08-14T00:00:00Z',
  cancelAtPeriodEnd,
  isBillingManaged: true,
  provider: 'stripe' as const,
  consentRecorded: false,
  canceledAt: null,
});

const mockedService = subscriptionsService as jest.Mocked<typeof subscriptionsService>;

const TRIAL_COPY =
  "You'll keep access until your trial ends — then your subscription ends and you won't be charged.";
const ACTIVE_COPY =
  'Are you sure you want to cancel? You will still have access until your current period ends.';

function primeService(status: 'trialing' | 'active', cancelAtPeriodEnd = false) {
  mockedService.listPlans.mockResolvedValue([apiPlan]);
  mockedService.getMySubscription.mockResolvedValue(apiSub(status, cancelAtPeriodEnd));
  mockedService.listTransactions.mockResolvedValue([]);
  mockedService.cancelSubscription.mockResolvedValue(apiSub(status, true));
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

describe('trial cancel affordance', () => {
  it('criterion 1: a trialing subscriber sees Cancel and it routes through the existing cancel service', async () => {
    primeService('trialing');
    render(<SubscriptionScreen />);

    // Trial card loaded with the cancel affordance.
    const cancelButton = await screen.findByText('Cancel Subscription');
    fireEvent.press(cancelButton);

    // Confirm through the dialog → the SAME service call the active card
    // uses (POST /subscriptions/cancel/). "Cancel" is the confirm label.
    fireEvent.press(screen.getByText('Cancel'));
    await waitFor(() => expect(mockedService.cancelSubscription).toHaveBeenCalledTimes(1));
  });

  it('criterion 2: the trial confirm copy is the trial-accurate one, not the period-end copy', async () => {
    primeService('trialing');
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Cancel Subscription'));

    expect(screen.getByText(TRIAL_COPY)).toBeTruthy();
    expect(screen.queryByText(ACTIVE_COPY)).toBeNull();
  });

  it('criterion 3 (trial): after a successful cancel the card flips to the pending-cancel state', async () => {
    primeService('trialing');
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText('Cancel Subscription'));
    fireEvent.press(screen.getByText('Cancel'));

    // The cancel response carries cancelAtPeriodEnd=true → the card now says
    // the trial won't renew, and the Cancel button is gone.
    await screen.findByText(/won't renew — you won't be charged/);
    expect(screen.getByText(/Your trial ends Jul 27, 2026/)).toBeTruthy();
    expect(screen.queryByText('Cancel Subscription')).toBeNull();
    expect(screen.queryByText(/your plan continues automatically after the trial/)).toBeNull();
  });

  it('criterion 3 (active): a pending-cancel active sub shows "Cancels {date}", not "Renews" + Cancel', async () => {
    primeService('active', true);
    render(<SubscriptionScreen />);

    await screen.findByText(/Cancels Aug 14, 2026/);
    expect(screen.getByText(/you'll keep access until then/)).toBeTruthy();
    expect(screen.queryByText(/Renews/)).toBeNull();
    expect(screen.queryByText('Cancel Subscription')).toBeNull();
  });

  it('criterion 4: the active-sub cancel path is unchanged — Renews + Cancel + period-end copy + same service', async () => {
    primeService('active');
    render(<SubscriptionScreen />);

    // Pre-cancel active card renders exactly as before.
    await screen.findByText(/Renews Aug 14, 2026/);
    const cancelButton = screen.getByText('Cancel Subscription');
    fireEvent.press(cancelButton);

    // The original period-end copy, not the trial copy.
    expect(screen.getByText(ACTIVE_COPY)).toBeTruthy();
    expect(screen.queryByText(TRIAL_COPY)).toBeNull();

    fireEvent.press(screen.getByText('Cancel'));
    await waitFor(() => expect(mockedService.cancelSubscription).toHaveBeenCalledTimes(1));

    // And the post-cancel confirmation state lands here too.
    await screen.findByText(/Cancels Aug 14, 2026/);
  });
});
