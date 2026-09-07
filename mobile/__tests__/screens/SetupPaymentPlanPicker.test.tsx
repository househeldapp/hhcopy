/**
 * (setup)/payment — monthly-or-annual plan choice at signup
 * (docs/sweeps/XP_EFFORT_DECOUPLE_RECON.md §7).
 *
 * The screen was monthly-only BY CONSTRUCTION, not by accident: it picked the
 * first plan with `monthlyPrice > 0`, and subscriptionStore maps annual to
 * `monthlyPrice: 0`. This suite pins the picker that replaced it.
 *
 * ★ The two things that actually matter here:
 *
 *   1. The BirthYearGate (Apple 1.3 GAP-4) must cover BOTH plan paths. A plan
 *      picker is exactly the kind of change that can create a second route to
 *      checkout — selecting a card must not start one, and the gate must sit in
 *      front of the annual CTA as much as the monthly one. Both are asserted.
 *   2. The selected plan's id — and no other — reaches createCheckout. The $1
 *      consent fee is appended server-side to whatever recurring price it is
 *      handed (R1, plan-agnostic), so the id is the whole contract from here.
 *
 * A monthly-only backend must still render exactly as before: no picker.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(() => Promise.resolve([])),
  getMySubscription: jest.fn(() => Promise.resolve({ isEntitled: false })),
  listTransactions: jest.fn(() => Promise.resolve([])),
  createCheckout: jest.fn(),
  cancelSubscription: jest.fn(),
}));

import SetupPayment from '../../app/(setup)/payment';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';
import { useExternalCheckoutStore } from '../../src/stores/externalCheckoutStore';
import { passExternalCheckoutInterstitial } from '../helpers/externalCheckout';

const monthlyPlan = {
  id: 'plan-m',
  name: 'Monthly',
  monthlyPrice: 7.99,
  yearlyPrice: 0,
  maxMembers: 0,
  maxChoresPerWeek: 0,
  features: [],
  isRecommended: false,
};

const annualPlan = {
  id: 'plan-y',
  name: 'Annual',
  monthlyPrice: 0,
  yearlyPrice: 39.99,
  maxMembers: 0,
  maxChoresPerWeek: 0,
  features: [],
  isRecommended: true,
};

const mockCreateCheckout = jest.fn();

/** Clears MIN_ADULT_AGE whenever this runs — never a pinned literal year. */
const ADULT_YEAR = String(new Date().getFullYear() - 30);

function seed(plans: unknown[]) {
  useSubscriptionStore.setState({
    plans: plans as never,
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
    createCheckout: mockCreateCheckout as never,
    pollUntilEntitled: jest.fn() as never,
  });
}

function passGate() {
  fireEvent.changeText(screen.getByPlaceholderText('YYYY'), ADULT_YEAR);
  fireEvent.press(screen.getByText('Continue'));
}

beforeEach(() => {
  jest.clearAllMocks();
  useExternalCheckoutStore.getState().reset();
  seed([monthlyPlan, annualPlan]);
  mockCreateCheckout.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_123' });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
});

afterEach(() => jest.restoreAllMocks());

describe('the picker itself', () => {
  it('renders both intervals with monthly selected by default', async () => {
    render(<SetupPayment />);

    expect(await screen.findByText('Choose your plan')).toBeTruthy();
    expect(screen.getByText('Monthly')).toBeTruthy();
    expect(screen.getByText('Annual')).toBeTruthy();
    // Default = monthly: the after-trial line is the monthly price.
    expect(screen.getByText('$7.99 / month')).toBeTruthy();
  });

  it('renders the annual card with its per-month equivalent', async () => {
    render(<SetupPayment />);
    await screen.findByText('Annual');

    expect(screen.getByText('$39.99/yr')).toBeTruthy();
    expect(screen.getByText('$3.33/mo')).toBeTruthy();
  });

  it('announces which plan is selected (a11y — the cards read identically otherwise)', async () => {
    render(<SetupPayment />);
    await screen.findByText('Annual');

    const cardFor = (name: string) => {
      // The Pressable is the card; the plan name Text sits inside it.
      const el = screen.getByText(name).parent;
      let node = el;
      while (node && node.props?.accessibilityState === undefined) node = node.parent;
      return node;
    };

    expect(cardFor('Monthly')?.props.accessibilityState.selected).toBe(true);
    expect(cardFor('Annual')?.props.accessibilityState.selected).toBe(false);

    fireEvent.press(screen.getByText('Annual'));

    expect(cardFor('Monthly')?.props.accessibilityState.selected).toBe(false);
    expect(cardFor('Annual')?.props.accessibilityState.selected).toBe(true);
  });

  it('a monthly-only backend renders NO picker (unchanged screen)', async () => {
    seed([monthlyPlan]);
    render(<SetupPayment />);

    await screen.findByText('Today');
    expect(screen.queryByText('Choose your plan')).toBeNull();
    expect(screen.getByText('Pay $1 and start trial')).toBeTruthy();
  });
});

describe('the selected plan is the one that reaches checkout', () => {
  it('default (monthly) sends the monthly plan id', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));
    passGate();
    // ★ Hand-off interstitial now sits between the gate and the browser.
    await passExternalCheckoutInterstitial();

    await waitFor(() => expect(mockCreateCheckout).toHaveBeenCalled());
    expect(mockCreateCheckout.mock.calls[0][0]).toBe('plan-m');
  });

  it('picking Annual sends the annual plan id', async () => {
    render(<SetupPayment />);
    await screen.findByText('Annual');
    fireEvent.press(screen.getByText('Annual'));
    fireEvent.press(screen.getByText('Pay $1 and start trial'));
    passGate();
    // ★ Hand-off interstitial now sits between the gate and the browser.
    await passExternalCheckoutInterstitial();

    await waitFor(() => expect(mockCreateCheckout).toHaveBeenCalled());
    expect(mockCreateCheckout.mock.calls[0][0]).toBe('plan-y');
  });

  it('switching back to Monthly after Annual sends monthly again', async () => {
    render(<SetupPayment />);
    await screen.findByText('Annual');
    fireEvent.press(screen.getByText('Annual'));
    fireEvent.press(screen.getByText('Monthly'));
    fireEvent.press(screen.getByText('Pay $1 and start trial'));
    passGate();
    // ★ Hand-off interstitial now sits between the gate and the browser.
    await passExternalCheckoutInterstitial();

    await waitFor(() => expect(mockCreateCheckout).toHaveBeenCalled());
    expect(mockCreateCheckout.mock.calls[0][0]).toBe('plan-m');
  });

  it('the annual path keeps the setup bounce URLs and the $1 trial flags', async () => {
    // ★ subscribe.tsx is the pattern this picker follows, and it builds its own
    // return URLs — copying the picker must not have dragged its URLs along.
    // The setup flow's contract is the hosted bounce page tagged flow=setup
    // (which is what redirects on to househeld://payment-return), NOT the
    // resubscribe flow and NOT a bare app-domain link.
    render(<SetupPayment />);
    await screen.findByText('Annual');
    fireEvent.press(screen.getByText('Annual'));
    fireEvent.press(screen.getByText('Pay $1 and start trial'));
    passGate();
    // ★ Hand-off interstitial now sits between the gate and the browser.
    await passExternalCheckoutInterstitial();

    await waitFor(() => expect(mockCreateCheckout).toHaveBeenCalled());
    const opts = mockCreateCheckout.mock.calls[0][1];
    expect(opts.successUrl).toContain('/payment-return');
    expect(opts.successUrl).toContain('flow=setup');
    expect(opts.cancelUrl).toContain('flow=setup');
    // The client's trial flags are ignored server-side (R1) but are still what
    // this screen has always sent; annual must not have quietly dropped them.
    expect(opts.trialDays).toBe(7);
    expect(opts.withTrialFee).toBe(true);
  });
});

describe('★ the parental gate covers BOTH plan paths', () => {
  it('selecting a plan card starts no checkout on its own', async () => {
    render(<SetupPayment />);
    await screen.findByText('Annual');
    fireEvent.press(screen.getByText('Annual'));
    fireEvent.press(screen.getByText('Monthly'));

    // No gate raised, and crucially no route around it either.
    expect(screen.queryByText('Parents only')).toBeNull();
    expect(mockCreateCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('the monthly CTA raises the gate before any checkout', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));

    expect(screen.getByText('Parents only')).toBeTruthy();
    expect(mockCreateCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('the annual CTA raises the same gate before any checkout', async () => {
    render(<SetupPayment />);
    await screen.findByText('Annual');
    fireEvent.press(screen.getByText('Annual'));
    fireEvent.press(screen.getByText('Pay $1 and start trial'));

    expect(screen.getByText('Parents only')).toBeTruthy();
    expect(mockCreateCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('cancelling the gate on the annual path starts nothing', async () => {
    render(<SetupPayment />);
    await screen.findByText('Annual');
    fireEvent.press(screen.getByText('Annual'));
    fireEvent.press(screen.getByText('Pay $1 and start trial'));
    fireEvent.press(screen.getByText('Cancel'));

    expect(mockCreateCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });
});
