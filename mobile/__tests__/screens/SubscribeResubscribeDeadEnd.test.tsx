/**
 * S-28 (app sweep, 2026-10-13) — the dead end after a successful web
 * resubscribe.
 *
 * Seen on device: Subscribe on the web → paid → "Payment Confirmed!" → Return to
 * App → ‹ Back → the ORIGINAL subscribe screen, frozen on "Opening secure
 * checkout…", with no back affordance. Only killing the app escaped.
 *
 * Mechanism: a deep-link return pushes a NEW subscribe instance (with
 * `externalReturn`) on top of the one that opened the browser, and that one was
 * left on 'redirecting'. Two guards, both pinned here:
 *   1. every result state's Return to App POPS to the subscription screen
 *      (`dismissTo`), taking the stale instance with it;
 *   2. a subscribe screen that regains focus on 'redirecting' with NO checkout
 *      in flight recovers to the plan picker (e.g. Android hardware back), and
 *      one with a checkout in flight does not.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';

const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
let mockParams: Record<string, string> = {};
// The screen's focus callback, captured so a test can fire "focus" exactly when
// it wants: on the stack, this is the user coming BACK to this instance.
let mockFocusCallback: (() => void) | null = null;
jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    dismissTo: mockDismissTo,
    push: jest.fn(),
    back: jest.fn(),
  }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => {
    mockFocusCallback = cb;
  },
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

const REDIRECTING = 'Opening secure checkout…';

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockFocusCallback = null;
  useExternalCheckoutStore.getState().reset();
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
    createCheckout: jest.fn(() =>
      Promise.resolve({ url: 'https://checkout.stripe.com/c/pay/cs_test_789' })
    ) as never,
    pollUntilEntitled: jest.fn(() => Promise.resolve(true)) as never,
  });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((() => ({ remove: jest.fn() })) as never);
});

afterEach(() => jest.restoreAllMocks());

/** Drive this instance into the browser hand-off, exactly as a user does. */
async function openCheckout() {
  render(<SubscribeScreen />);
  fireEvent.press(await screen.findByText('Monthly'));
  fireEvent.press(screen.getByText('Subscribe on the web'));
  await passExternalCheckoutInterstitial();
  await waitFor(() => expect(Linking.openURL).toHaveBeenCalled());
  expect(screen.getByText(REDIRECTING)).toBeTruthy();
}

describe('S-28 — the instance that opened the browser cannot strand the user', () => {
  it('back onto it after the return was handled elsewhere → plan picker, not a frozen hand-off', async () => {
    await openCheckout();
    // The deep link was handled by the payment-return route and a NEW instance;
    // the coordinator has settled and been reset. Nothing is in flight.
    act(() => useExternalCheckoutStore.getState().reset());

    act(() => mockFocusCallback?.());

    expect(screen.queryByText(REDIRECTING)).toBeNull();
    expect(screen.getByText('Subscribe on the web')).toBeTruthy();
  });

  it('control: focus while the checkout is STILL in flight leaves the hand-off alone', async () => {
    await openCheckout();
    expect(useExternalCheckoutStore.getState().phase).toBe('awaiting');

    act(() => mockFocusCallback?.());

    // Recovering here would cancel a live checkout under the user.
    expect(screen.getByText(REDIRECTING)).toBeTruthy();
  });

  it('control: focus on a screen that is not redirecting changes nothing', async () => {
    render(<SubscribeScreen />);
    await screen.findByText('Subscribe on the web');
    act(() => mockFocusCallback?.());
    expect(screen.getByText('Subscribe on the web')).toBeTruthy();
  });
});

describe('S-28 — Return to App pops back to the subscription screen', () => {
  it.each([
    ['success', 'Payment Confirmed!'],
    ['pending', 'Still Confirming'],
  ])('externalReturn=%s → Return to App dismisses to /(admin)/subscription', async (ret, title) => {
    mockParams = { externalReturn: ret };
    useSubscriptionStore.setState({
      pollUntilEntitled: jest.fn(() => Promise.resolve(ret === 'success')) as never,
    });
    render(<SubscribeScreen />);
    await screen.findByText(title);

    fireEvent.press(screen.getAllByText('Return to App')[0]);

    expect(mockDismissTo).toHaveBeenCalledWith('/(admin)/subscription');
    // A plain replace swapped out only this instance and left the stale one
    // underneath; that was the bug.
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
