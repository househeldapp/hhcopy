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

jest.mock('../../src/services/playLinkOut', () => ({
  __esModule: true,
  isPlayLinkOutSupported: jest.fn(() => false),
  launchPlayLinkOut: jest.fn(),
  initPlayLinkOut: jest.fn(),
  resetPlayLinkOutConnection: jest.fn(),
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
import { isPlayLinkOutSupported, launchPlayLinkOut } from '../../src/services/playLinkOut';
import { PLAY_LINK_OUT_FALLBACK_BODY } from '../../src/constants/playLinkOutCopy';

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
  fireEvent.press(await screen.findByText('Pay $1 to continue'));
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
      // False off Android: no handoff code is minted, so this platform keeps
      // linking straight out to Stripe exactly as before.
      withHandoff: false,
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
    expect(screen.getByText('Pay $1 to continue')).toBeTruthy();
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

/**
 * Android fail-closed — the screen half of the Play external content links
 * work (docs/sweeps/PLAY_EXTERNALTRANSACTIONS_REPORTING_SCOPE.md).
 *
 * ★ The service tests prove we refuse to link out without a reporting token.
 * These prove the refusal REACHES THE PARENT. A fail-closed that renders
 * nothing is indistinguishable from a dead button, which is the one outcome
 * the design must not produce.
 */
describe('setup payment — Android link-out refused', () => {
  beforeEach(() => {
    (isPlayLinkOutSupported as jest.Mock).mockReturnValue(true);
    (launchPlayLinkOut as jest.Mock).mockResolvedValue({ ok: false, reason: 'unavailable' });
  });

  afterEach(() => {
    (isPlayLinkOutSupported as jest.Mock).mockReturnValue(false);
  });

  async function attemptCheckout() {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 to continue'));
    await passParentalGate();
    await passExternalCheckoutInterstitial();
    await waitFor(() => expect(launchPlayLinkOut).toHaveBeenCalled());
  }

  it('shows the text-only fallback instead of opening a browser', async () => {
    await attemptCheckout();

    expect(await screen.findByText(PLAY_LINK_OUT_FALLBACK_BODY)).toBeTruthy();
    // The positive control lives in criterion 1 above: on the non-Android path
    // this same flow DOES call Linking.openURL, so "not called" here cannot be
    // passing against a screen that never opens a browser at all.
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('★ does not arm the return coordinator', async () => {
    await attemptCheckout();

    // Arming it would leave the store awaiting a return that can never arrive,
    // and the AppState fallback polling for a checkout that never started.
    // Criterion 1 asserts the opposite on the success path.
    expect(useExternalCheckoutStore.getState().phase).not.toBe('awaiting');
  });
});
