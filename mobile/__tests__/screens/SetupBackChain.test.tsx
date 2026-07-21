/**
 * (setup) back-trap fix — deterministic step-chain back with replace
 * fallbacks (docs/sweeps/FINAL_POLISH_RECON.md §3, Group C).
 *
 * The resume path (token + 0 profiles) mounts /(setup)/payment as the ONLY
 * history entry; payment's back replaced to review; review's back was a
 * plain router.back() no-op; edge-swipe is disabled app-wide → trapped in
 * {review ⇄ account ⇄ payment} with no exit (the two-image report).
 *
 * The fix: every (setup) step's back pops real history when it exists and
 * otherwise REPLACES with its chain predecessor (goBackOrReplace) —
 * replace, not push/navigate, so a fallback hop never creates forward
 * history that could form a back-loop. Walk-up terminates at welcome
 * (which offers Log In — the clean exit).
 *
 *   criterion 1: from payment/review/account with NO history (the resume
 *                entry), back reaches the chain predecessor — never a no-op
 *   criterion 2: the Path A cancel-return funnel (externalReturn=cancel,
 *                payment as only entry) is not a dead-cluster
 *   criterion 5: the account confirmation reads as intentional content
 *   (fresh-flow regression: with real history, back still pops it)
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockCanGoBack = false;
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: mockBack,
    replace: mockReplace,
    push: mockPush,
    navigate: jest.fn(),
    canGoBack: () => mockCanGoBack,
  }),
  useLocalSearchParams: () => mockParams,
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
import SetupReview from '../../app/(setup)/review';
import SetupAccount from '../../app/(setup)/account';
import SetupAllowanceScreen from '../../app/(setup)/allowance';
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

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = false;
  mockParams = {};
  useSetupStore.getState().reset();
  useAuthStore.setState({ isAuthenticated: false, user: null });
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
  } as never);
});

const pressBack = () => fireEvent.press(screen.getByLabelText('Back'));

describe('criterion 1 — resume path (no history): back walks the chain, never a no-op', () => {
  it('payment (only entry) → back lands on review', async () => {
    render(<SetupPayment />);
    await screen.findByText('Start your trial');

    pressBack();

    expect(mockReplace).toHaveBeenCalledWith('/(setup)/review');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('review (only entry) → back lands on allowance', () => {
    render(<SetupReview />);

    pressBack();

    expect(mockReplace).toHaveBeenCalledWith('/(setup)/allowance');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('account confirmation (only entry) → back lands on review', () => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: { id: 'u1', email: 'p@example.com' } as never,
    });
    render(<SetupAccount />);

    pressBack();

    expect(mockReplace).toHaveBeenCalledWith('/(setup)/review');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('allowance (only entry) → back lands on rewards (chain continues upward)', () => {
    render(<SetupAllowanceScreen />);

    pressBack();

    expect(mockReplace).toHaveBeenCalledWith('/(setup)/rewards');
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('fresh flow regression — real history still pops', () => {
  it.each([
    ['review', () => <SetupReview />],
    ['allowance', () => <SetupAllowanceScreen />],
  ] as const)('%s with history → back() pops, no replace', (_name, element) => {
    mockCanGoBack = true;
    render(element());

    pressBack();

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('payment with history → back() pops (account was replaced away, so this is review)', async () => {
    mockCanGoBack = true;
    render(<SetupPayment />);
    await screen.findByText('Start your trial');

    pressBack();

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('criterion 2 — Path A cancel-return funnel is not a dead-cluster', () => {
  it('externalReturn=cancel on payment: note shows AND back still exits to review', async () => {
    mockParams = { externalReturn: 'cancel' };
    render(<SetupPayment />);

    await screen.findByText(/Checkout was cancelled — no charge was made/);
    pressBack();

    expect(mockReplace).toHaveBeenCalledWith('/(setup)/review');
  });
});

describe('criterion 5 — account confirmation reads as intentional content', () => {
  it('shows the check, identity, and a what-happens-next explainer', () => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: { id: 'u1', email: 'p@example.com' } as never,
    });
    render(<SetupAccount />);

    expect(screen.getByText('Account created')).toBeTruthy();
    expect(screen.getByText(/Signed in as p@example.com/)).toBeTruthy();
    // Next-step explainer card — the screen must not read as a bare/broken
    // hero after five dense setup steps.
    expect(screen.getByText(/What happens next/i)).toBeTruthy();
    expect(screen.getByText(/\$1/)).toBeTruthy();
    expect(screen.getByText(/setup is saved/i)).toBeTruthy();
    expect(screen.getByText('Continue to payment')).toBeTruthy();
  });
});
