/**
 * (setup) funnel — $1 charge disclosure, pinned across all three screens
 * that name it (intro → account → payment).
 *
 * Two invariants, both legal-facing:
 *
 *   1. The $1 is disclosed as NON-REFUNDABLE. Unlike the $0.50 VPC
 *      authorization (which the backend refunds immediately, and whose copy
 *      says so), the $1 is a real settled charge: the no-refund policy covers
 *      it and the COPPA consent model depends on it settling.
 *   2. No screen calls the first week FREE. The week costs $1. What's deferred
 *      is the RECURRING $7.99/month, not the week — so "7-day free trial" was
 *      a direct contradiction of the line above it.
 *
 * A refactor of any of these screens must not silently drop (1) or
 * reintroduce (2).
 *
 * ★ EXTENDED for the annual plan option at signup. The payment screen now has
 * two copy variants, and both invariants have to hold in each. The strings are
 * pinned as literals on purpose — asserting them off a helper the screen also
 * uses would let approved legal copy change with a green suite.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    canGoBack: () => false,
  }),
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

import {
  ANNUAL_DISCLOSURE,
  ANNUAL_TITLE,
  MONTHLY_DISCLOSURE,
  MONTHLY_TITLE,
  SubscriptionLegalDisclosure,
} from '../../src/components/subscription/SubscriptionLegalDisclosure';
import SetupIntro from '../../app/(setup)/intro';
import SetupAccount from '../../app/(setup)/account';
import SetupPayment from '../../app/(setup)/payment';
import { useAuthStore, useSetupStore } from '../../src/stores';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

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

// Annual is yearly-only on the UI shape (subscriptionStore.mapPlanToUi zeroes
// the other interval) — that zero IS the annual predicate the screens use.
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

beforeEach(() => {
  jest.clearAllMocks();
  useSetupStore.getState().reset();
  useAuthStore.setState({
    isAuthenticated: true,
    user: { id: 'u1', email: 'p@example.com' } as never,
  });
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
  });
});

describe('$1 disclosed as non-refundable', () => {
  it('payment — hero paragraph (the point of purchase)', async () => {
    render(<SetupPayment />);

    expect(
      await screen.findByText(
        "We charge a non-refundable $1 today to verify your card and confirm parental consent. It does not pay for your subscription. Your 7-day trial costs nothing more, then you're billed $7.99/month through the HouseHeld website — manage your subscription in HouseHeld."
      )
    ).toBeTruthy();
  });

  it('payment — again on the caption under the Today · $1.00 line', async () => {
    render(<SetupPayment />);

    expect(await screen.findByText('Today')).toBeTruthy();
    expect(screen.getByText('$1.00')).toBeTruthy();
    expect(
      screen.getByText('Non-refundable · parental consent only · not a subscription payment')
    ).toBeTruthy();
  });

  it('intro — the trial step that previews the charge', () => {
    render(<SetupIntro />);

    expect(
      screen.getByText(
        'A non-refundable $1 today confirms parental consent, not a subscription payment. Your 7-day trial costs nothing more, then $7.99/month.'
      )
    ).toBeTruthy();
  });

  it('account — the what-happens-next card', () => {
    render(<SetupAccount />);

    expect(
      screen.getByText(
        /Verify your card with a non-refundable \$1 charge to confirm parental consent\./
      )
    ).toBeTruthy();
  });
});

describe('no screen calls the paid first week free', () => {
  it('payment says nothing is free', async () => {
    render(<SetupPayment />);
    await screen.findByText('Today');

    expect(screen.queryByText(/free/i)).toBeNull();
  });

  it('intro says nothing is free', () => {
    render(<SetupIntro />);

    expect(screen.queryByText(/free/i)).toBeNull();
  });

  it('account defers the RECURRING price instead of promising a free week', () => {
    render(<SetupAccount />);

    expect(screen.queryByText(/free/i)).toBeNull();
    // The accurate model: the $7.99 is what waits, not the week.
    expect(
      screen.getByText(/\$7\.99\/month subscription isn.t charged until the trial ends/)
    ).toBeTruthy();
  });
});

/**
 * ★ The annual variant. Only the recurring price and its interval differ; the
 * $1, "non-refundable", the 7-day trial and the cancel path are identical
 * because the trial policy is server-owned and plan-agnostic (R1).
 */
describe('annual variant — same two invariants, different recurring price', () => {
  const selectAnnual = () => fireEvent.press(screen.getByText('Annual'));

  beforeEach(() => {
    useSubscriptionStore.setState({ plans: [monthlyPlan, annualPlan] });
  });

  it('payment — monthly stays the default, with its copy untouched', async () => {
    render(<SetupPayment />);

    expect(
      await screen.findByText(
        "We charge a non-refundable $1 today to verify your card and confirm parental consent. It does not pay for your subscription. Your 7-day trial costs nothing more, then you're billed $7.99/month through the HouseHeld website — manage your subscription in HouseHeld."
      )
    ).toBeTruthy();
    expect(screen.getByText('$7.99 / month')).toBeTruthy();
  });

  it('payment — picking Annual swaps the hero to the yearly price', async () => {
    render(<SetupPayment />);
    await screen.findByText('Today');
    selectAnnual();

    expect(
      screen.getByText(
        "We charge a non-refundable $1 today to verify your card and confirm parental consent. It does not pay for your subscription. Your 7-day trial costs nothing more, then you're billed $39.99/year through the HouseHeld website — manage your subscription in HouseHeld."
      )
    ).toBeTruthy();
  });

  it('payment — the Today · $1.00 line and its non-refundable caption are unchanged on annual', async () => {
    render(<SetupPayment />);
    await screen.findByText('Today');
    selectAnnual();

    expect(screen.getByText('$1.00')).toBeTruthy();
    expect(
      screen.getByText('Non-refundable · parental consent only · not a subscription payment')
    ).toBeTruthy();
  });

  it('payment — the after-trial line names the yearly price, not the monthly one', async () => {
    render(<SetupPayment />);
    await screen.findByText('Today');
    selectAnnual();

    expect(screen.getByText('After day 7')).toBeTruthy();
    expect(screen.getByText('$39.99 / year')).toBeTruthy();
    expect(screen.queryByText('$7.99 / month')).toBeNull();
  });

  it('payment — annual does not call the paid first week free either', async () => {
    render(<SetupPayment />);
    await screen.findByText('Today');
    selectAnnual();

    expect(screen.queryByText(/free/i)).toBeNull();
  });
});

/**
 * ★ The App Store subscription disclosure — pinned byte-exact, same as the four
 * $1 literals above and for the same reason: Apple requires title, length,
 * price, price-per-unit, auto-renew and functional legal links ON THE SCREEN
 * THAT SELLS THE SUBSCRIPTION, and this is legal copy that has been approved.
 *
 * ★ Asserted against the exported constants rather than by rendering the
 * `consented` screen. Reaching that state needs a server round-trip
 * (`consentRecorded`) plus a browser return, and a render test for it would be
 * asserting the state machine, not the copy. These strings are what must not
 * drift; SetupPaymentConsentedState.test.tsx covers the state that shows them.
 */
describe('App Store subscription disclosure', () => {
  it('monthly states price and auto-renew', () => {
    expect(MONTHLY_TITLE).toBe('HouseHeld Family — Monthly');
    expect(MONTHLY_DISCLOSURE).toBe(
      '7-day trial if eligible, then $7.99 per month. Renews automatically until cancelled.'
    );
  });

  it('★ annual states price AND price-per-unit, because they differ', () => {
    expect(ANNUAL_TITLE).toBe('HouseHeld Family — Annual');
    expect(ANNUAL_DISCLOSURE).toBe(
      '7-day trial if eligible, then $39.99 per year ($3.33 per month). Renews automatically until cancelled.'
    );
  });

  it('★ neither mentions managing the subscription in Settings', () => {
    // Post-purchase guidance reads oddly on the screen that SELLS the thing —
    // nothing exists to manage yet. That copy lives on the management screen.
    for (const copy of [MONTHLY_DISCLOSURE, ANNUAL_DISCLOSURE]) {
      expect(copy).not.toMatch(/settings/i);
      expect(copy).not.toMatch(/manage/i);
    }
  });

  it('★ neither calls anything free — the ban extends to the new copy', () => {
    for (const copy of [MONTHLY_TITLE, ANNUAL_TITLE, MONTHLY_DISCLOSURE, ANNUAL_DISCLOSURE]) {
      expect(copy).not.toMatch(/free/i);
    }
  });

  it('renders both legal links, which Apple requires to be functional here', () => {
    render(<SubscriptionLegalDisclosure interval="monthly" />);

    expect(screen.getByLabelText('Privacy Policy')).toBeTruthy();
    expect(screen.getByLabelText('Terms of Use')).toBeTruthy();
  });
});

/**
 * S-01 (app sweep, 2026-10-13). The hero paragraph introduces the WEBSITE $1
 * checkout, which creates a Stripe subscription managed in HouseHeld. It used to
 * say the App Store bills it and that it's managed in Settings: true of neither.
 */
describe('S-01 — the website checkout names the billing system it actually uses', () => {
  it('names the website and HouseHeld, never the App Store or Settings', async () => {
    render(<SetupPayment />);
    const hero = await screen.findByText(/It does not pay for your subscription\./);
    const copy = String(hero.props.children);
    expect(copy).toContain('through the HouseHeld website');
    expect(copy).toContain('manage your subscription in HouseHeld');
    expect(copy).not.toMatch(/App Store/);
    expect(copy).not.toMatch(/Settings/);
  });
});

/**
 * D-6 (app sweep). The Apple disclosure is also shown to RETURNING households,
 * and Apple decides who gets the introductory trial. It must not promise one.
 */
describe('D-6 — the Apple disclosure conditions the trial on eligibility', () => {
  it.each([
    ['monthly', MONTHLY_DISCLOSURE],
    ['annual', ANNUAL_DISCLOSURE],
  ])('%s says "if eligible"', (_label, copy) => {
    expect(copy).toMatch(/^7-day trial if eligible, then /);
  });
});
