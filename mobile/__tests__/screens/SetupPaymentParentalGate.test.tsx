/**
 * APPLE_KIDS_1_3 §A GAP-4 — designated parental gate before the signup $1 CTA.
 *
 * The recon's A4 walk-through is what makes this necessary: by the time a
 * reviewer reaches this screen the app has already collected a child's name and
 * date of birth and rendered their age, and the screen's own copy says the $1
 * charge exists "to confirm parental consent". A Kids-Category reviewer sees an
 * app that hands off to Safari for a purchase with nothing in front of it.
 *
 * No master PIN exists this early in signup, so MasterPinGate is unavailable.
 * It is also the only item in the batch that gives the app a gate Apple
 * recognises AS a designated gate, which is what makes the submission narrative
 * writable.
 *
 * ★ RETARGETED (not deleted) when `BirthYearGate` replaced the arithmetic
 * challenge. What this file tests is unchanged and is not about the mechanism:
 * the $1 CTA raises a gate, no checkout starts until the gate is satisfied, a
 * failed attempt starts nothing and clears the field, and cancelling starts
 * nothing. Those are the GAP-4 invariants; only the way a grown-up satisfies
 * the gate moved. Mechanism-level behaviour lives in
 * `BirthYearGateMechanism.test.tsx`.
 *
 * ★ The gate is now WEAKER than what it replaced — a child who knows a
 * parent's birth year, or who types any year more than 18 back, passes; the
 * multiplication challenge had no such shortcut. That is a known, accepted
 * property of the birth-year pattern, so do not read the "wrong answer starts
 * no checkout" test below as brute-force resistance. It is not.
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
import {
  BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE,
  BIRTH_YEAR_GATE_ERROR_UNDER_AGE,
} from '../../src/components/ui/BirthYearGate';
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

/** A birth year that clears MIN_ADULT_AGE regardless of when this runs. */
const ADULT_YEAR = String(new Date().getFullYear() - 30);
/** Inside the 18-year window — parses fine, so this is the UNDER-AGE path. */
const CHILD_YEAR = String(new Date().getFullYear() - 8);
/** Cannot be a birth year at all — the IMPLAUSIBLE path. */
const FUTURE_YEAR = String(new Date().getFullYear() + 4);

function answer(value: number | string) {
  fireEvent.changeText(screen.getByPlaceholderText('YYYY'), String(value));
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

  it('an adult birth year proceeds to checkout (parent path works)', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));
    answer(ADULT_YEAR);
    // ★ The gate now hands off to the interstitial, not straight to Safari.
    await passExternalCheckoutInterstitial();

    await waitFor(() => expect(mockCreateCheckout).toHaveBeenCalled());
    await waitFor(() =>
      expect(Linking.openURL).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_123')
    );
  });

  it('a year inside the 18-year window starts no checkout, and says so without hinting', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));
    answer(CHILD_YEAR);

    // Asserted off the exported constants, not re-typed copies — a re-typed
    // one is how this assertion would rot the next time the copy is approved.
    expect(screen.getByText(BIRTH_YEAR_GATE_ERROR_UNDER_AGE)).toBeTruthy();
    expect(screen.queryByText(BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE)).toBeNull();
    expect(mockCreateCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('an unparseable year starts no checkout and reads as a typo, not a refusal', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));
    answer(FUTURE_YEAR);

    expect(screen.getByText(BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE)).toBeTruthy();
    expect(screen.queryByText(BIRTH_YEAR_GATE_ERROR_UNDER_AGE)).toBeNull();
    expect(mockCreateCheckout).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('a failed attempt clears the field, so repeat-tapping cannot pass', async () => {
    render(<SetupPayment />);
    fireEvent.press(await screen.findByText('Pay $1 and start trial'));
    answer(CHILD_YEAR);

    // Field empty and Continue disabled again — a rejected year cannot be
    // re-submitted by hammering the button.
    expect(screen.getByPlaceholderText('YYYY').props.value).toBe('');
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
