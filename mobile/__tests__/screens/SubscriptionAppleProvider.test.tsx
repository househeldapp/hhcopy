/**
 * (admin)/subscription — per-provider branching (item 6).
 *
 * ★ The defect this prevents is the one a reviewer actually tapped once before:
 * a billing control that can only error. Every endpoint we own — cancel,
 * resume, switch-plan, cancel-plan-change — calls `stripe.Subscription.modify`
 * and RAISES on a row with no Stripe subscription. An Apple-billed subscription
 * has none.
 *
 * ★ Scope correction worth recording: only TWO surfaces needed branching, not
 * five. Switch-Annual, Switch-Monthly, Resume and Keep-Annual are already
 * hidden on native (`showInAppBillingControls` is web-only, since #698 routed
 * plan changes to the browser for 3.1.1). What still renders on native is
 * Cancel and the manage link-out.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({}),
}));

const mockOpenManage = jest.fn();
jest.mock('../../src/services/iap', () => ({
  isIapSupported: () => true,
  openManageSubscriptions: () => mockOpenManage(),
}));

import SubscriptionScreen from '../../app/(admin)/subscription/index';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

const basePlan = {
  id: 'plan-m',
  name: 'Monthly',
  monthlyPrice: 7.99,
  yearlyPrice: 0,
  maxMembers: 0,
  maxChoresPerWeek: 0,
  features: [],
  isRecommended: false,
};

const subscription = (provider: 'stripe' | 'apple') => ({
  id: 's1',
  planId: 'plan-m',
  status: 'active' as const,
  billingCycle: 'monthly' as const,
  startedAt: '2026-01-01T00:00:00Z',
  renewsAt: '2026-12-01T00:00:00Z',
  trialEndsAt: null,
  cancelledAt: null,
  cancelAtPeriodEnd: false,
  isBillingManaged: true,
  provider,
  pendingPlanName: null,
  pendingPlanEffectiveAt: null,
});

const mount = (provider: 'stripe' | 'apple') => {
  useSubscriptionStore.setState({
    plans: [basePlan],
    subscription: subscription(provider),
    transactions: [],
    loading: false,
    loaded: true,
    error: null,
    load: jest.fn(() => Promise.resolve()),
  });
  return render(<SubscriptionScreen />);
};

beforeEach(() => jest.clearAllMocks());

describe('★ an Apple-billed subscription never renders a control that would raise', () => {
  it('hides Cancel Subscription', async () => {
    mount('apple');

    expect(await screen.findByText(/billed by Apple/i)).toBeTruthy();
    expect(screen.queryByText('Cancel Subscription')).toBeNull();
  });

  it('offers the Apple deep link instead', async () => {
    mount('apple');

    expect(await screen.findByText('Manage Subscription')).toBeTruthy();
  });

  it('does not offer the web management link-out', async () => {
    // ★ That screen's controls all hit Stripe endpoints, so sending an Apple
    // customer there swaps one broken affordance for another.
    mount('apple');
    await screen.findByText(/billed by Apple/i);

    expect(screen.queryByText('Manage subscription in your browser')).toBeNull();
  });

  it('explains who bills them rather than showing a bare dead end', async () => {
    mount('apple');

    expect(
      await screen.findByText(
        'Your subscription is billed by Apple. Use Manage Subscription to change or cancel it.'
      )
    ).toBeTruthy();
  });
});

describe('★ the renew/cancel claim is not made for Apple rows', () => {
  /**
   * ★ `apple_auto_renew` is only ever written from a notification's
   * renewalInfo, and the client-sync path decodes the transaction alone
   * (`assn.py verify_signed_transaction`) — so the flag sits at its `True`
   * default forever, and zero notifications have ever arrived in production.
   * "Renews {date}" would therefore be asserted even to a customer who has
   * cancelled. The expiry IS verified, so it is shown; the claim about what
   * happens at it is not, so it is not made.
   */
  it('states the date without claiming a renewal', async () => {
    mount('apple');

    expect(await screen.findByText(/Access through/)).toBeTruthy();
    expect(screen.queryByText(/^Renews /)).toBeNull();
  });

  it('★ a Stripe row still says Renews — the claim is suppressed per provider, not globally', async () => {
    mount('stripe');

    expect(await screen.findByText(/Renews /)).toBeTruthy();
    expect(screen.queryByText(/Access through/)).toBeNull();
  });
});

describe('★ negative control — Stripe rows are untouched', () => {
  it('still renders Cancel Subscription', async () => {
    mount('stripe');

    expect(await screen.findByText('Cancel Subscription')).toBeTruthy();
  });

  it('still routes management to the browser', async () => {
    mount('stripe');

    expect(await screen.findByText('Manage subscription in your browser')).toBeTruthy();
    expect(screen.queryByText('Manage Subscription')).toBeNull();
  });
});
