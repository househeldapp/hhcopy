/**
 * (setup)/payment — the `consented` state.
 *
 * ★ The state that exists because the $1 and the subscription are now two
 * separate purchases. Consent is recorded server-side; no subscription exists
 * yet. It is reached three ways and every one of them is a real user situation,
 * not an error:
 *
 *   1. A cold launch after abandoning between the two steps.
 *   2. Returning from the browser having paid the $1 (iOS).
 *   3. Cancelling Apple's sheet.
 *
 * ★ The invariant under all three: the $1 is NEVER charged twice. The screen
 * reads `consentRecorded` from the SERVER, so a parent with no client state at
 * all — fresh install, new device — still lands here rather than back at the
 * pay button.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  }),
  useLocalSearchParams: () => ({}),
}));

const mockGetMySubscription = jest.fn();
jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(() => Promise.resolve([])),
  getMySubscription: (...a: unknown[]) => mockGetMySubscription(...a),
  listTransactions: jest.fn(() => Promise.resolve([])),
  createCheckout: jest.fn(),
  cancelSubscription: jest.fn(),
}));

jest.mock('../../src/services/iap', () => ({
  isIapSupported: () => true,
  purchase: jest.fn(() => Promise.resolve()),
}));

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

const sub = (over: Record<string, unknown> = {}) => ({
  isEntitled: false,
  consentRecorded: false,
  status: 'none',
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  useSetupStore.getState().reset();
  useAuthStore.setState({ isAuthenticated: true, user: { id: 'u1', email: 'p@e.com' } as never });
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
  });
  mockGetMySubscription.mockResolvedValue(sub());
});

describe('★ the $1 is never charged twice', () => {
  it('a cold launch with consent already recorded lands on the consented screen', async () => {
    mockGetMySubscription.mockResolvedValue(sub({ consentRecorded: true }));

    render(<SetupPayment />);

    expect(await screen.findByText('Parental consent confirmed')).toBeTruthy();
  });

  it('★ and the pay-again CTA is gone', async () => {
    mockGetMySubscription.mockResolvedValue(sub({ consentRecorded: true }));

    render(<SetupPayment />);
    await screen.findByText('Parental consent confirmed');

    expect(screen.queryByText('Pay $1 to continue')).toBeNull();
    expect(screen.getByText('Subscribe with Apple')).toBeTruthy();
  });

  it('no consent recorded keeps the normal pay screen', async () => {
    render(<SetupPayment />);

    expect(await screen.findByText('Pay $1 to continue')).toBeTruthy();
    expect(screen.queryByText('Parental consent confirmed')).toBeNull();
  });

  // ★ An entitled household leaves this screen immediately either way — that
  // was and remains the invariant. What the destination now depends on is
  // whether there is a draft for /(setup)/complete to commit. Sending a
  // draftless household there was the redirect ring: complete found nothing to
  // do, re-consulted the onboarding gate, and the gate sent it straight back
  // here, ~every 2.2s, forever. See SetupRedirectRing.test.tsx.
  it('an already-entitled household WITH a draft routes to complete (commits it)', async () => {
    mockGetMySubscription.mockResolvedValue(sub({ isEntitled: true, consentRecorded: true }));
    useSetupStore.setState({ hasDraft: () => true } as never);

    render(<SetupPayment />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/complete'));
  });

  it('an already-entitled household with NO draft routes to recovery, not complete', async () => {
    mockGetMySubscription.mockResolvedValue(sub({ isEntitled: true, consentRecorded: true }));
    useSetupStore.setState({ hasDraft: () => false } as never);

    render(<SetupPayment />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/recover'));
    expect(mockReplace).not.toHaveBeenCalledWith('/(setup)/complete');
  });
});

describe('the consented screen itself', () => {
  beforeEach(() => {
    mockGetMySubscription.mockResolvedValue(sub({ consentRecorded: true }));
  });

  it('★ shows Apple’s required disclosure — price, per-unit, auto-renew, links', async () => {
    render(<SetupPayment />);
    await screen.findByText('Parental consent confirmed');

    expect(screen.getByText('HouseHeld Family — Monthly')).toBeTruthy();
    expect(
      screen.getByText(
        '7-day trial if eligible, then $7.99 per month. Renews automatically until cancelled.'
      )
    ).toBeTruthy();
    expect(screen.getByLabelText('Privacy Policy')).toBeTruthy();
    expect(screen.getByLabelText('Terms of Use')).toBeTruthy();
  });

  it('★ offers the web escape hatch rather than a dead end', async () => {
    render(<SetupPayment />);
    await screen.findByText('Parental consent confirmed');

    expect(screen.getByLabelText('Use the web instead')).toBeTruthy();
  });

  it('the CTA does not promise a price Apple’s sheet could contradict', async () => {
    render(<SetupPayment />);
    await screen.findByText('Parental consent confirmed');

    expect(screen.getByText('Subscribe with Apple')).toBeTruthy();
    expect(screen.queryByText('Start your 7-day trial')).toBeNull();
  });

  /**
   * ★ D4. The original invariant here was only "don't promise a price". This
   * adds the second one the copy also has to satisfy: an in-app StoreKit button
   * must never claim to be leaving for the App Store. It described a link-out
   * that does not happen, on an app rejected four times under 3.1.1 — the worst
   * available reading of an in-app purchase control.
   */
  it('★ and it never claims to be opening the App Store — this is an in-app sheet', async () => {
    render(<SetupPayment />);
    await screen.findByText('Parental consent confirmed');

    // ★ Scoped to the CTA deliberately. The screen may — and must — still name
    // the App Store in its disclosures ("Subscriptions are purchased through
    // the App Store" and the Apple disclosure block): those are accurate
    // statements about where billing happens and Apple requires them. (The hero
    // paragraph used to say "then the App Store charges…" too; S-01 corrected
    // it, because that paragraph introduces the WEBSITE checkout.)
    // What must never say it is the BUTTON, because a button describes the
    // action it takes, and this one presents an in-app sheet.
    expect(screen.queryByRole('button', { name: /App Store/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Subscribe with Apple/i })).toBeTruthy();
  });

  it('★ calls nothing free — the ban holds on the new state too', async () => {
    render(<SetupPayment />);
    await screen.findByText('Parental consent confirmed');

    expect(screen.queryByText(/free/i)).toBeNull();
  });
});
