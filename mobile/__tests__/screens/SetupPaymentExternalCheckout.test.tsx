/**
 * (setup)/payment — Path A criteria 1, 3, 4
 * (docs/sweeps/PATH_A_RETURN_HANDOFF_RECON.md).
 *
 *   criterion 1: checkout opens via the EXTERNAL browser (Linking.openURL)
 *                with the bounce-page success/cancel URLs — not the in-app
 *                openAuthSessionAsync sheet,
 *   criterion 3: abandonment — re-foreground with no payment recovers to a
 *                usable idle state with the gentle note (never stuck on
 *                'redirecting'),
 *   criterion 4: safety net — re-foreground finds entitlement (paid but the
 *                bounce failed) and proceeds to complete.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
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
import { BIRTH_YEAR_GATE_PROMPT } from '../../src/components/ui/BirthYearGate';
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

const mockCreateCheckout = jest.fn();
const mockPoll = jest.fn();
let appStateHandler: ((state: string) => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  appStateHandler = null;
  useExternalCheckoutStore.getState().reset();
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
    createCheckout: mockCreateCheckout as never,
    pollUntilEntitled: mockPoll as never,
  });
  mockCreateCheckout.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_123' });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((type: string, handler: never) => {
    appStateHandler = handler;
    return { remove: jest.fn() };
  }) as never);
});

// APPLE_KIDS_1_3 §A GAP-4: the $1 CTA raises a designated parental gate before
// it links out. This suite is about what happens AFTER the gate, so it just
// needs to get through it.
//
// ★ RETARGETED when BirthYearGate replaced the arithmetic challenge. Derived
// from the current year rather than hard-coded, so it does not start failing in
// 2044 when a pinned literal drifts out of the adult window.
async function passParentalGate() {
  await screen.findByText(BIRTH_YEAR_GATE_PROMPT);
  fireEvent.changeText(screen.getByPlaceholderText('YYYY'), String(new Date().getFullYear() - 30));
  fireEvent.press(screen.getByText('Continue'));
}

async function startCheckout() {
  render(<SetupPayment />);
  fireEvent.press(await screen.findByText('Pay $1 and start trial'));
  await passParentalGate();
  // ★ New step: acknowledge the leaving-the-app interstitial before the
  // browser opens (Apple 3.1.1 hand-off screen).
  await passExternalCheckoutInterstitial();
  await waitFor(() => expect(Linking.openURL).toHaveBeenCalled());
}

describe('setup payment external checkout', () => {
  it('criterion 1: opens Stripe in the external browser with bounce-page return URLs', async () => {
    await startCheckout();

    expect(Linking.openURL).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_123');
    expect(mockCreateCheckout).toHaveBeenCalledWith('plan-m', {
      successUrl:
        'https://househeld-web.vercel.app/payment-return?flow=setup&status=success&session_id={CHECKOUT_SESSION_ID}',
      cancelUrl: 'https://househeld-web.vercel.app/payment-return?flow=setup&status=cancel',
      trialDays: 7,
      withTrialFee: true,
    });
    // The coordinator is armed for the return.
    expect(useExternalCheckoutStore.getState().phase).toBe('awaiting');
    expect(useExternalCheckoutStore.getState().flow).toBe('setup');
  });

  it('criterion 3: abandonment — re-foreground without paying recovers to idle with the note', async () => {
    mockPoll.mockResolvedValue(false); // not entitled
    await startCheckout();

    await act(async () => {
      appStateHandler?.('active');
    });

    await screen.findByText(
      'It looks like the payment wasn’t finished. Complete it in your browser, or try again.'
    );
    // Usable again — the CTA is back to its idle label, not stuck redirecting.
    expect(screen.getByText('Pay $1 and start trial')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(useExternalCheckoutStore.getState().phase).toBe('idle'); // released
  });

  it('criterion 4: safety net — re-foreground finds entitlement and proceeds to complete', async () => {
    mockPoll.mockResolvedValue(true); // paid; bounce may have failed
    await startCheckout();

    await act(async () => {
      appStateHandler?.('active');
    });

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/complete'));
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });
});
