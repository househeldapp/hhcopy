/**
 * (setup)/payment — $1 CTA resilience on plans-fetch failure
 * (docs/sweeps/FINAL_POLISH_RECON.md §5 #3, Group C).
 *
 * The "Pay $1 to continue" button (was "Pay $1 and start trial" until the
 * StoreKit rewire — the $1 no longer starts the trial, Apple does) was
 * `disabled={!monthlyPlan}` with no
 * error state and no retry: a network blip during the plans fetch left a
 * NEW SIGNUP stranded at the money step with a permanently dead button.
 *
 *   criterion 3: plans-fetch failure → visible error + working Retry that
 *                re-fetches and re-enables the CTA
 *   criterion 4: a successful fetch keeps the normal CTA (regression)
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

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

const mockLoad = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  useSubscriptionStore.setState({
    plans: [],
    subscription: null,
    loading: false,
    load: mockLoad as never,
  } as never);
});

describe('criterion 3 — plans-fetch failure is recoverable', () => {
  it('failure → error copy + Try Again instead of a dead disabled button', async () => {
    // store.load swallows fetch errors and leaves plans empty — that IS the
    // failure signal the screen must react to once the load settles.
    mockLoad.mockResolvedValue(undefined);
    render(<SetupPayment />);

    await screen.findByText(/couldn.t load your plan/i);
    expect(screen.getByText('Try Again')).toBeTruthy();
    expect(screen.queryByText('Pay $1 to continue')).toBeNull();
  });

  it('Retry re-fetches; a successful retry re-enables the normal CTA', async () => {
    mockLoad.mockResolvedValueOnce(undefined); // initial: fails (plans stay [])
    mockLoad.mockImplementationOnce(() => {
      useSubscriptionStore.setState({ plans: [monthlyPlan] });
      return Promise.resolve();
    });
    render(<SetupPayment />);

    fireEvent.press(await screen.findByText('Try Again'));

    await screen.findByText('Pay $1 to continue');
    expect(mockLoad).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/couldn.t load your plan/i)).toBeNull();
  });
});

describe('criterion 4 — successful fetch keeps the normal CTA', () => {
  it('plans present → normal enabled CTA, no error surface', async () => {
    useSubscriptionStore.setState({ plans: [monthlyPlan] });
    mockLoad.mockResolvedValue(undefined);
    render(<SetupPayment />);

    await screen.findByText('Pay $1 to continue');
    expect(screen.queryByText('Try Again')).toBeNull();
    expect(screen.queryByText(/couldn.t load your plan/i)).toBeNull();
  });

  it('while the fetch is in flight there is no error flash', () => {
    let resolveLoad: () => void = () => {};
    mockLoad.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          resolveLoad = () => resolve();
        })
    );
    render(<SetupPayment />);

    // Unsettled fetch: still the normal (disabled) CTA — never the error.
    expect(screen.queryByText(/couldn.t load your plan/i)).toBeNull();
    expect(screen.getByText('Pay $1 to continue')).toBeTruthy();
    resolveLoad();
  });
});
