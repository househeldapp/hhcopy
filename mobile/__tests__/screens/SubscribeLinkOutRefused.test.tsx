/**
 * S-40, the screen half: a refused or timed-out Play link-out on the resubscribe
 * screen ends on the screen's existing failure state, not on "Opening secure
 * checkout…".
 *
 * Found while scoping the time limit: `handleContinue` set `error` and stayed on
 * 'redirecting', and `error` renders only in the 'result' step. So even an
 * INSTANT refusal left the parent on the spinner with no way to learn why. The
 * time limit alone would have changed nothing on this screen.
 *
 * The control (a link-out that opens) proves the failure state isn't simply
 * where every tap ends up.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Platform } from 'react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: jest.fn(),
    dismissTo: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
  }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));

jest.mock('../../src/services/playLinkOut', () => ({
  __esModule: true,
  isPlayLinkOutSupported: jest.fn(() => true),
  launchPlayLinkOut: jest.fn(),
  initPlayLinkOut: jest.fn(),
  resetPlayLinkOutConnection: jest.fn(),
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
import { launchPlayLinkOut } from '../../src/services/playLinkOut';
import { PLAY_LINK_OUT_FALLBACK_BODY } from '../../src/constants/playLinkOutCopy';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';
import { useExternalCheckoutStore } from '../../src/stores/externalCheckoutStore';
import { passExternalCheckoutInterstitial } from '../helpers/externalCheckout';

const REDIRECTING = 'Opening secure checkout…';
const FAILED = 'Checkout Not Completed';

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

const originalOS = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'android';
  useExternalCheckoutStore.getState().reset();
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
    createCheckout: jest.fn(() =>
      Promise.resolve({ url: 'https://checkout.stripe.com/c/pay/cs_test_1', handoffCode: 'h1' })
    ) as never,
  });
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((() => ({ remove: jest.fn() })) as never);
});

afterEach(() => {
  Platform.OS = originalOS;
  jest.restoreAllMocks();
});

async function tapSubscribe() {
  render(<SubscribeScreen />);
  fireEvent.press(await screen.findByText('Monthly'));
  // The Android CTA label; "Subscribe on the web" is the iOS one.
  fireEvent.press(screen.getByText('Continue'));
  await passExternalCheckoutInterstitial();
  await waitFor(() => expect(launchPlayLinkOut).toHaveBeenCalled());
}

describe.each(['timed-out', 'unavailable', 'token-not-stored'] as const)(
  'Play link-out refused (%s)',
  reason => {
    it('ends on the failure state with the fallback copy, not the spinner', async () => {
      (launchPlayLinkOut as jest.Mock).mockResolvedValue({ ok: false, reason });
      await tapSubscribe();

      expect(await screen.findByText(FAILED)).toBeTruthy();
      expect(screen.getByText(PLAY_LINK_OUT_FALLBACK_BODY)).toBeTruthy();
      expect(screen.queryByText(REDIRECTING)).toBeNull();
      // Nothing is waiting on a browser that never opened.
      expect(useExternalCheckoutStore.getState().phase).toBe('idle');
    });
  }
);

it('Try Again goes back to the plan picker', async () => {
  (launchPlayLinkOut as jest.Mock).mockResolvedValue({ ok: false, reason: 'timed-out' });
  await tapSubscribe();

  fireEvent.press(await screen.findByText('Try Again'));
  expect(await screen.findByText('Choose a Plan')).toBeTruthy();
  expect(screen.queryByText(FAILED)).toBeNull();
});

it('control: a link-out that opens waits on the browser, with no failure shown', async () => {
  (launchPlayLinkOut as jest.Mock).mockResolvedValue({ ok: true });
  await tapSubscribe();

  expect(await screen.findByText(REDIRECTING)).toBeTruthy();
  expect(screen.queryByText(FAILED)).toBeNull();
  expect(useExternalCheckoutStore.getState().phase).toBe('awaiting');
});
