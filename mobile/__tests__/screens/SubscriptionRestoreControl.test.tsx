/**
 * (admin)/subscription/subscribe — the Restore Purchases control.
 *
 * ★ Two defects are locked out here, and the placement one is the subtle.
 *
 * 1. PLACEMENT. Apple requires a restore path for auto-renewable subscriptions
 *    and this app shipped without one — `restore()` existed with zero callers.
 *    The obvious home is the admin subscription screen, and it is the WRONG
 *    one: a customer who reinstalls is lapsed and locked out, so that screen is
 *    unreachable to exactly the people who need to restore. It belongs on the
 *    paywall, which is where a locked-out customer actually lands.
 *
 * 2. ★ A REJECTION MUST NOT READ AS "nothing to restore". That conflation is
 *    what made the sandbox-environment bug invisible from the device: the
 *    server was refusing a valid purchase and the only message the client could
 *    produce said everything was normal.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  // subscribe.tsx's S-28 focus guard; inert here.
  useFocusEffect: jest.fn(),
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({}),
  useGlobalSearchParams: () => ({}),
}));

const mockRestore = jest.fn();
let mockIapSupported = true;
jest.mock('../../src/services/iap', () => ({
  isIapSupported: () => mockIapSupported,
  purchase: jest.fn(() => Promise.resolve()),
  restore: () => mockRestore(),
}));

import SubscribeScreen from '../../app/(admin)/subscription/subscribe';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';
import { useToastStore } from '../../src/stores/toastStore';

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

const mount = () => {
  useSubscriptionStore.setState({
    plans: [basePlan],
    subscription: null,
    transactions: [],
    loading: false,
    loaded: true,
    error: null,
    load: jest.fn(() => Promise.resolve()),
    pollUntilEntitled: jest.fn(() => Promise.resolve(true)),
    createCheckout: jest.fn(),
  });
  return render(<SubscribeScreen />);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockIapSupported = true;
  useToastStore.setState({ message: '', visible: false });
});

describe('★ placement — reachable by the customer who is locked out', () => {
  it('renders Restore Purchases on the paywall', async () => {
    mount();

    expect(await screen.findByText('Restore Purchases')).toBeTruthy();
  });

  it('★ is absent on Android, where there is no StoreKit queue to restore', async () => {
    mockIapSupported = false;
    mount();

    await screen.findByText(/Continue|Subscribe/i);
    expect(screen.queryByText('Restore Purchases')).toBeNull();
  });
});

describe('★ the three outcomes are distinguishable to the customer', () => {
  it('confirms a successful restore', async () => {
    mockRestore.mockResolvedValueOnce({ status: 'restored', count: 1 });
    mount();

    fireEvent.press(await screen.findByText('Restore Purchases'));

    await waitFor(() => expect(useToastStore.getState().message).toBe('Subscription restored.'));
  });

  it('reports an empty queue without implying an error', async () => {
    mockRestore.mockResolvedValueOnce({ status: 'nothing-to-restore' });
    mount();

    fireEvent.press(await screen.findByText('Restore Purchases'));

    await waitFor(() =>
      expect(useToastStore.getState().message).toBe('No previous purchases found.')
    );
  });

  it('★ a REJECTED restore never renders the nothing-to-restore copy', async () => {
    mockRestore.mockResolvedValueOnce({ status: 'failed' });
    mount();

    fireEvent.press(await screen.findByText('Restore Purchases'));

    await waitFor(() =>
      expect(useToastStore.getState().message).toMatch(/couldn.t restore your purchase/i)
    );
    // ★ The assertions that matter. Asserting only that an error appeared would
    // still pass if the reassuring message appeared alongside it — and asserting
    // only that SOME state changed would pass against the first cut of this
    // screen, which set an `error` that is rendered exclusively inside the
    // 'result' step and so showed the customer nothing at all.
    expect(useToastStore.getState().type).toBe('error');
    expect(useToastStore.getState().visible).toBe(true);
    expect(useToastStore.getState().message).not.toBe('No previous purchases found.');
    expect(screen.queryByText('No previous purchases found.')).toBeNull();
  });
});
