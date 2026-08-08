/**
 * Parental-gate session proof (APPLE_KIDS_1_3 §A GAP-1 belt-and-braces).
 *
 * This module is what stands between a direct push to
 * /(auth)/vpc-verification and a live Stripe PaymentSheet, so its default
 * state and its expiry are both load-bearing: a proof that defaults to true,
 * or one that never expires, silently reopens the gap.
 */
import {
  clearParentalGateProof,
  hasParentalGateProof,
  markParentalGatePassed,
} from '../../src/utils/parentalGate';

afterEach(() => {
  clearParentalGateProof();
  jest.useRealTimers();
});

describe('parentalGate proof', () => {
  it('defaults to NO proof — fail closed', () => {
    expect(hasParentalGateProof()).toBe(false);
  });

  it('marking a pass grants a proof', () => {
    markParentalGatePassed();
    expect(hasParentalGateProof()).toBe(true);
  });

  it('clearing revokes it', () => {
    markParentalGatePassed();
    clearParentalGateProof();
    expect(hasParentalGateProof()).toBe(false);
  });

  it('expires after the 30-minute window', () => {
    jest.useFakeTimers();
    markParentalGatePassed();

    jest.advanceTimersByTime(29 * 60 * 1000);
    expect(hasParentalGateProof()).toBe(true);

    // Long enough for a parent to verify several children in one sitting,
    // short enough that a phone handed to a kid an hour later is not still
    // carrying an open door.
    jest.advanceTimersByTime(2 * 60 * 1000);
    expect(hasParentalGateProof()).toBe(false);
  });

  it('stays revoked after expiry — no flip back', () => {
    jest.useFakeTimers();
    markParentalGatePassed();
    jest.advanceTimersByTime(31 * 60 * 1000);

    expect(hasParentalGateProof()).toBe(false);
    expect(hasParentalGateProof()).toBe(false);
  });
});
