/**
 * Group D §4 / B5 — Stripe PaymentSheet error humanization for the VPC path.
 *
 * Rule: Stripe's own end-user card copy is kept (it is the most specific
 * helpful message available); internals never reach the UI and fall back
 * to the call site's copy; Timeout gets its own mapping.
 */
import { stripeSheetErrorMessage } from '../../src/utils/stripeErrorMessage';

const FALLBACK = 'Could not prepare verification. Please try again.';

describe('stripeSheetErrorMessage', () => {
  it.each([
    'Your card was declined.',
    'Your card has insufficient funds.',
    'Your card has expired.',
    "Your card's security code is incorrect.",
    'Your postal code is incomplete.',
  ])('keeps Stripe user-facing decline copy: %s', message => {
    expect(stripeSheetErrorMessage({ code: 'Failed', message }, FALLBACK)).toBe(message);
  });

  it.each([
    'Invalid client secret',
    'No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`.',
    'The PaymentIntent could not be retrieved: pi_123 (api_key_expired)',
  ])('replaces internal Stripe messages with the fallback: %s', message => {
    expect(stripeSheetErrorMessage({ code: 'Failed', message }, FALLBACK)).toBe(FALLBACK);
  });

  it('maps Timeout to its own copy regardless of message', () => {
    expect(stripeSheetErrorMessage({ code: 'Timeout', message: 'Timed out.' }, FALLBACK)).toBe(
      'The payment screen timed out. Please try again.'
    );
  });

  it('falls back when the message is missing or blank', () => {
    expect(stripeSheetErrorMessage({ code: 'Failed' }, FALLBACK)).toBe(FALLBACK);
    expect(stripeSheetErrorMessage({ code: 'Failed', message: '   ' }, FALLBACK)).toBe(FALLBACK);
  });
});
