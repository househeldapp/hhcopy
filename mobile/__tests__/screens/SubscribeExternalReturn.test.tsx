/**
 * (admin)/subscription/subscribe — Path A criteria 1, 3, 6, 7
 * (docs/sweeps/PATH_A_RETURN_HANDOFF_RECON.md).
 *
 *   criterion 1: resubscribe checkout opens via the external browser with
 *                the bounce-page URLs (also retiring the https successUrl
 *                the in-app sheet could never intercept),
 *   criterion 6: THE PRE-EXISTING DEFECT — a successful resubscribe now
 *                shows the SUCCESS result (it used to render FAILURE
 *                because the https redirect only ever resolved 'dismiss'),
 *   criterion 7: cancel returns to the plan picker, usable, with the note,
 *   criterion 3: foreground abandonment recovers to the picker.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';

const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(() => Promise.resolve([])),
  getMySubscription: jest.fn(() =>
    Promise.resolve({ isEntitled: false, status: 'none', plan: null })
  ),
  listTransactions: jest.fn(() => Promise.resolve([])),
  createCheckout: jest.fn(),
  cancelSubscription: jest.fn(),
}));

import SubscribeScreen from '../../app/(admin)/subscription/subscribe';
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
  features: ['All features'],
  isRecommended: false,
};

const mockCreateCheckout = jest.fn();
const mockPoll = jest.fn();
let appStateHandler: ((state: string) => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  appStateHandler = null;
  useExternalCheckoutStore.getState().reset();
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null, // not subscribed → picker renders
    loading: false,
    load: jest.fn(() => Promise.resolve()),
    createCheckout: mockCreateCheckout as never,
    pollUntilEntitled: mockPoll as never,
  });
  mockCreateCheckout.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_456' });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((type: string, handler: never) => {
    appStateHandler = handler;
    return { remove: jest.fn() };
  }) as never);
});

describe('resubscribe external checkout', () => {
  it('criterion 1: opens the external browser with bounce URLs (https successUrl retired)', async () => {
    render(<SubscribeScreen />);
    fireEvent.press(await screen.findByText('Monthly'));
    fireEvent.press(screen.getByText('Subscribe on the web'));
    // ★ Hand-off interstitial before the browser opens (Apple 3.1.1).
    await passExternalCheckoutInterstitial();

    await waitFor(() =>
      expect(Linking.openURL).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_456')
    );
    // No trialDays: trial policy is server-owned (R1) — the client must not
    // send one.
    expect(mockCreateCheckout).toHaveBeenCalledWith('plan-m', {
      successUrl:
        'https://househeld-web.vercel.app/payment-return?flow=resubscribe&status=success&session_id={CHECKOUT_SESSION_ID}',
      cancelUrl: 'https://househeld-web.vercel.app/payment-return?flow=resubscribe&status=cancel',
      // False off Android: no handoff code is minted, so this platform keeps
      // linking straight out to Stripe exactly as before.
      withHandoff: false,
    });
    expect(useExternalCheckoutStore.getState().flow).toBe('resubscribe');
  });

  it('criterion 6: a successful resubscribe return shows the SUCCESS result, not failure', async () => {
    mockParams = { externalReturn: 'success' };
    render(<SubscribeScreen />);

    await screen.findByText('Payment Confirmed!');
    expect(screen.queryByText('Checkout Not Completed')).toBeNull();
  });

  it('criterion 6 (webhook lag): pending return shows the Payment Received / Refresh UX', async () => {
    mockParams = { externalReturn: 'pending' };
    render(<SubscribeScreen />);

    await screen.findByText('Payment Received');
    expect(screen.getByText('Refresh')).toBeTruthy();
    expect(screen.queryByText('Checkout Not Completed')).toBeNull();
  });

  it('criterion 7: cancel return lands on the plan picker with the no-charge note', async () => {
    mockParams = { externalReturn: 'cancel' };
    render(<SubscribeScreen />);

    await screen.findByText('Checkout was cancelled — no charge was made.');
    expect(screen.getByText('Monthly')).toBeTruthy(); // picker is usable
    expect(screen.queryByText('Checkout Not Completed')).toBeNull();
  });

  it('criterion 3: foreground abandonment recovers to the picker with the gentle note', async () => {
    mockPoll.mockResolvedValue(false);
    render(<SubscribeScreen />);
    fireEvent.press(await screen.findByText('Monthly'));
    fireEvent.press(screen.getByText('Subscribe on the web'));
    // ★ Hand-off interstitial before the browser opens (Apple 3.1.1).
    await passExternalCheckoutInterstitial();
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalled());

    await act(async () => {
      appStateHandler?.('active');
    });

    await screen.findByText(
      'It looks like the payment wasn’t finished. Complete it in your browser, or try again.'
    );
    expect(screen.getByText('Subscribe on the web')).toBeTruthy(); // picker usable again
  });
});
