/**
 * ★ Apple 3.1.1 — the NATIVE branch of the subscription screen.
 *
 * The third rejection read: "The in-app purchase can be purchased in the app
 * using payment mechanisms other than In-App Purchase." The cause was
 * `Switch to Annual`, which called
 * `stripe.Subscription.modify(proration_behavior="always_invoice")` and
 * charged the saved card immediately, in-app, with no browser hand-off at all.
 * `Switch to Monthly`, `Resume` and `Keep Annual` are the same class — they
 * reinstate or reschedule a charge. See
 * docs/sweeps/APPLE_311_THIRD_REJECTION_RECON.md.
 *
 * This suite is the compliance wall for that. It asserts the four controls are
 * absent on native and that the only billing affordance is a browser
 * link-out. The WEB branch — where the controls legitimately still render and
 * still execute through the same tested endpoints — is covered by
 * SubscriptionSwitchToAnnual / SwitchToMonthly / NullPlanResume, which now run
 * with Platform.OS forced to 'web'.
 *
 * Both branches matter: deleting the controls outright would have landed the
 * native link-out on a dead screen, because app/(admin)/subscription/index.tsx
 * is a single shared component that the web build also serves.
 *
 *   criterion 1: on native, none of the four charge controls render
 *   criterion 2: on native, Cancel DOES still render (it only stops a charge,
 *                which 3.1.1 does not govern) — proving the removal is
 *                targeted, not a blanket strip
 *   criterion 3: the link-out row opens the hosted web app in the real browser
 *   criterion 4: with no Stripe subscription behind the row (the seeded demo
 *                household) it renders TEXT, never a control that can only
 *                error — the exact thing a reviewer tapped
 *   criterion 5: the same states on web DO offer the controls
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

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
  cancelPlanChange: jest.fn(),
  createCheckout: jest.fn(),
}));

jest.mock('../../src/utils/apiErrorAlert', () => ({
  __esModule: true,
  apiErrorAlert: jest.fn(),
}));

import SubscriptionScreen from '../../app/(admin)/subscription/index';
import * as subscriptionsService from '../../src/services/subscriptions';
import { useSubscriptionStore } from '../../src/stores';
import { WEB_APP_SUBSCRIPTION_URL } from '../../src/utils/externalCheckout';
import { restorePlatform, setPlatform } from '../helpers/platform';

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

/** The four controls that must never render on native. */
const CHARGE_CONTROLS = [
  'Switch to Annual',
  'Switch to Monthly',
  'Resume Subscription',
  'Keep Annual',
];

const MANAGE_ROW = 'Manage subscription in your browser';
const NOT_MANAGED_TEXT = /isn.t linked to a billing account/i;

const apiSub = (opts: {
  status?: 'trialing' | 'active';
  plan?: subscriptionsService.ApiPlanDetail | null;
  cancelAtPeriodEnd?: boolean;
  isBillingManaged?: boolean;
}): subscriptionsService.ApiSubscriptionDetail => {
  const status = opts.status ?? 'active';
  const plan = opts.plan === undefined ? monthlyPlan : opts.plan;
  return {
    id: 'sub-1',
    plan,
    billingInterval: plan?.interval ?? '',
    pendingPlan: null,
    pendingPlanEffectiveAt: null,
    status,
    isEntitled: true,
    isBillingManaged: opts.isBillingManaged ?? true,
    provider: 'stripe' as const,
    consentRecorded: false,
    startedAt: '2026-08-01T00:00:00Z',
    trialEndsAt: status === 'trialing' ? '2026-08-08T00:00:00Z' : null,
    currentPeriodStart: '2026-08-01T00:00:00Z',
    currentPeriodEnd: '2026-09-01T00:00:00Z',
    cancelAtPeriodEnd: opts.cancelAtPeriodEnd ?? false,
    canceledAt: null,
  };
};

function prime(sub: subscriptionsService.ApiSubscriptionDetail) {
  mockedService.listPlans.mockResolvedValue([monthlyPlan, annualPlan]);
  mockedService.getMySubscription.mockResolvedValue(sub);
  mockedService.listTransactions.mockResolvedValue([]);
}

beforeEach(() => {
  jest.clearAllMocks();
  setPlatform('ios');
  useSubscriptionStore.setState({ subscription: null, plans: [], transactions: [] });
});

afterEach(() => restorePlatform());

describe('subscription screen — native (criteria 1-4)', () => {
  it.each([
    ['active monthly', { status: 'active' as const, plan: monthlyPlan }],
    ['active annual', { status: 'active' as const, plan: annualPlan }],
    ['trialing monthly', { status: 'trialing' as const, plan: monthlyPlan }],
    ['pending cancel', { status: 'active' as const, cancelAtPeriodEnd: true }],
  ])('criterion 1: %s renders none of the four charge controls', async (_label, opts) => {
    prime(apiSub(opts));
    render(<SubscriptionScreen />);

    // Wait for the card to settle before asserting absence, or the assertion
    // passes trivially against an unrendered screen (a vacuous pass).
    await waitFor(() => expect(mockedService.getMySubscription).toHaveBeenCalled());
    await screen.findByText(MANAGE_ROW);

    for (const label of CHARGE_CONTROLS) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });

  it('criterion 2: Cancel Subscription DOES still render on native', async () => {
    // Targeted removal, not a blanket strip: cancel only STOPS a charge, so
    // 3.1.1 does not reach it and taking it away would be a UX regression
    // (and arguably an App Review problem of its own).
    prime(apiSub({ status: 'active' }));
    render(<SubscriptionScreen />);

    expect(await screen.findByText('Cancel Subscription')).toBeTruthy();
  });

  it('criterion 3: the link-out row opens the hosted web app in the real browser', async () => {
    prime(apiSub({ status: 'active' }));
    render(<SubscriptionScreen />);

    fireEvent.press(await screen.findByText(MANAGE_ROW));

    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledWith(WEB_APP_SUBSCRIPTION_URL));
    // No in-app billing call may fire from this row.
    expect(mockedService.switchPlan).not.toHaveBeenCalled();
    expect(mockedService.resumeSubscription).not.toHaveBeenCalled();
  });

  it('criterion 3b: the row carries the approved external-checkout disclosure', async () => {
    prime(apiSub({ status: 'active' }));
    render(<SubscriptionScreen />);

    await screen.findByText(MANAGE_ROW);
    // The asymmetry that made the old screen indefensible was that the
    // checkout link-outs disclosed the hand-off and the in-app charge actions
    // disclosed nothing. Every billing affordance now carries it.
    expect(screen.getByText(/this is not an App Store purchase/i)).toBeTruthy();
  });

  it('criterion 4: no Stripe subscription behind the row renders TEXT, not a control', async () => {
    // ★ The demo household: seeded ACTIVE with no plan FK and no Stripe ids.
    // resolveBillingCycle used to default it to 'monthly', so a priced
    // "Switch to Annual" button rendered and could only 500 — which is what a
    // reviewer tapped. Now the flag suppresses every affordance.
    prime(apiSub({ status: 'active', plan: null, isBillingManaged: false }));
    render(<SubscriptionScreen />);

    expect(await screen.findByText(NOT_MANAGED_TEXT)).toBeTruthy();
    expect(screen.queryByText(MANAGE_ROW)).toBeNull();
    for (const label of CHARGE_CONTROLS) {
      expect(screen.queryByText(label)).toBeNull();
    }
    expect(Linking.openURL).not.toHaveBeenCalled();
  });
});

describe('subscription screen — web still offers the controls (criterion 5)', () => {
  beforeEach(() => setPlatform('web'));

  it('an active monthly subscriber is offered Switch to Annual on web', async () => {
    // The other half of the gate. If this ever fails, the native link-out is
    // pointing at a screen with nothing to do — the failure mode that made
    // deleting the controls outright the wrong fix.
    prime(apiSub({ status: 'active', plan: monthlyPlan }));
    render(<SubscriptionScreen />);

    expect(await screen.findByText('Switch to Annual')).toBeTruthy();
    expect(screen.queryByText(MANAGE_ROW)).toBeNull();
  });

  it('a pending-cancel subscriber is offered Resume on web', async () => {
    prime(apiSub({ status: 'active', cancelAtPeriodEnd: true }));
    render(<SubscriptionScreen />);

    expect(await screen.findByText('Resume Subscription')).toBeTruthy();
  });
});
