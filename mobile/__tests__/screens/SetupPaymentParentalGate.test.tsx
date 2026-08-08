/**
 * APPLE_KIDS_1_3 §A GAP-4 — designated parental gate before the signup $1 CTA.
 *
 * The recon's A4 walk-through is what makes this necessary: by the time a
 * reviewer reaches this screen the app has already collected a child's name and
 * date of birth and rendered their age, and the screen's own copy says the $1
 * charge exists "to confirm parental consent". A Kids-Category reviewer sees an
 * app that hands off to Safari for a purchase with nothing in front of it.
 *
 * No master PIN exists this early in signup, so MasterPinGate is unavailable —
 * this is the arithmetic challenge instead. It is also the only item in the
 * batch that gives the app a gate Apple recognises AS a designated gate, which
 * is what makes the submission narrative writable.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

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
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';
import { useExternalCheckoutStore } from '../../src/stores/externalCheckoutStore';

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

/** Read the randomised question off the screen and return its operands. */
function readChallenge(): [number, number] {
  const question = screen.getByText(/^What is \d+ × \d+\?$/);
  const [left, right] = String(question.props.children).match(/\d+/g)!.map(Number);
  return [left, right];
}

function answer(value: number | string) {
  fireEvent.changeText(screen.getByPlaceholderText('Answer'), String(value));
  fireEvent.press(screen.getByText('Continue'));
}

beforeEach(() => {
  jest.clearAllMocks();
  useExternalCheckoutStore.getState().reset();
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
    createCheckout: mockCreateCheckout as never,
    pollUntilEntitled: jest.fn() as never,
  });
  mockCreateCheckout.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_123' });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
});

afterEach(() => jest.restoreAllMocks());

describe('GAP-4 — the $1 CTA no longer links out unguarded', () => {
  it('tapping Pay raises the gate and starts NO checkout', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));

    expect(screen.getByText('Parents only')).toBeTruthy();
    expect(
      screen.getByText('This next step takes a payment. Answer this to confirm a grown-up is here.')
    ).toBeTruthy();
    expect(mockCreateCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('a correct answer proceeds to checkout (parent path works)', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));
    const [left, right] = readChallenge();
    answer(left * right);

    await waitFor(() => expect(mockCreateCheckout).toHaveBeenCalled());
    await waitFor(() =>
      expect(Linking.openURL).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_123')
    );
  });

  it('a wrong answer starts no checkout and re-rolls the question', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));
    const [left, right] = readChallenge();
    answer(left * right + 1);

    expect(screen.getByText('That’s not right — here’s a new question.')).toBeTruthy();
    expect(mockCreateCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('re-rolling clears the previous answer, so blind repeat-tapping cannot pass', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));
    const [left, right] = readChallenge();
    answer(left * right + 1);

    // The field is empty again and Continue is disabled — a child cannot just
    // keep hammering one number against a re-rolled question.
    expect(screen.getByPlaceholderText('Answer').props.value).toBe('');
    expect(mockCreateCheckout).not.toHaveBeenCalled();
  });

  it('cancelling the gate starts no checkout', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));
    fireEvent.press(screen.getByText('Cancel'));

    expect(mockCreateCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });
});
