/**
 * (admin)/subscription/subscribe — the Apple purchase path's terminal states.
 *
 * ★ This screen is the one in the App Review screenshot (rejection 7, 2.1(b))
 * and until this file existed it had NO purchase-path test at all. 1307/1307
 * mobile and 484/484 backend tests passed while it carried two critical
 * defects — the definition of a check that cannot fail for the reason it
 * exists.
 *
 * The two defects, both observed from the review logs rather than guessed:
 *
 *   D1 — `pollUntilEntitled()`'s boolean was discarded, `resultType` kept its
 *        'success' default and `activationTimedOut` was never set on this
 *        path. A purchase that never entitled rendered
 *        "Payment Confirmed! … Your subscription is active."
 *   D2 — the only failure surface was `setError`, and `error` is never read on
 *        the select step. Every Apple failure was silent. That is why six
 *        review rounds produced nothing to read: the reviewer tapped twice,
 *        55s apart, and the app said nothing either time.
 *
 * ★ Every case asserts the RENDERED SURFACE, never a state variable. D2 is
 * precisely a bug where the state was set correctly and nothing rendered — a
 * test asserting `error === '…'` would have passed throughout.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({}),
  useGlobalSearchParams: () => ({}),
}));

const mockPurchase = jest.fn(() => Promise.resolve());
const mockDrain = jest.fn();
const mockRestore = jest.fn();
// ★ `classifyPurchaseError` is kept REAL. It is the discriminator every branch
// below turns on, so stubbing it would make these tests assert the screen
// against a fiction — the D7 fix would then be untested by the very suite that
// exists to prove it.
jest.mock('../../src/services/iap', () => ({
  ...jest.requireActual('../../src/services/iap'),
  purchase: (...a: unknown[]) => mockPurchase(...(a as [])),
  syncPendingPurchases: () => mockDrain(),
  restore: () => mockRestore(),
  isIapSupported: () => true,
}));

import SubscribeScreen from '../../app/(admin)/subscription/subscribe';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';
import { useToastStore } from '../../src/stores/toastStore';

const plan = {
  id: 'plan-m',
  name: 'Monthly',
  monthlyPrice: 7.99,
  yearlyPrice: 0,
  maxMembers: 0,
  maxChoresPerWeek: 0,
  features: [],
  isRecommended: false,
};

const mockPoll = jest.fn();

const mount = () => {
  useSubscriptionStore.setState({
    plans: [plan],
    subscription: null,
    loading: false,
    loaded: true,
    error: null,
    load: jest.fn(() => Promise.resolve()),
    createCheckout: jest.fn(),
    pollUntilEntitled: mockPoll,
  });
  return render(<SubscribeScreen />);
};

const tapApple = async () => {
  const cta = await screen.findByText(/Subscribe with Apple/i);
  fireEvent.press(cta);
};

/** An error shaped like expo-iap's canonical PurchaseError (code-bearing). */
const purchaseError = (code: string, message = 'Failed to request purchase') => {
  const e = new Error(message) as Error & { code: string };
  e.code = code;
  return e;
};

beforeEach(() => {
  jest.clearAllMocks();
  useToastStore.setState({ message: '', visible: false });
  mockDrain.mockResolvedValue({ delivered: 0, failed: 0 });
  mockPoll.mockResolvedValue(false);
  mockPurchase.mockResolvedValue(undefined);
});

describe('subscribe — Apple purchase terminal states', () => {
  it('case 1: purchase succeeds and entitles → success surface', async () => {
    mockPoll.mockResolvedValue(true);
    mount();
    await tapApple();

    expect(await screen.findByText(/Payment Confirmed/i)).toBeTruthy();
  });

  /**
   * ★ THE D1 REGRESSION TEST. Demonstrated failing against pre-fix code before
   * the fix was written: the pre-fix screen rendered "Payment Confirmed!" here
   * because `pollUntilEntitled()`'s `false` was discarded and `resultType`
   * still held its 'success' default.
   */
  it('case 2: purchase succeeds, never entitles, drain finds nothing → NOT success', async () => {
    mockPoll.mockResolvedValue(false);
    mockDrain.mockResolvedValue({ delivered: 0, failed: 0 });
    mount();
    await tapApple();

    await waitFor(() => expect(mockDrain).toHaveBeenCalled());
    // The lie this test exists to stop.
    expect(screen.queryByText(/Payment Confirmed/i)).toBeNull();
    expect(screen.queryByText(/Your subscription is active/i)).toBeNull();
    expect(await screen.findByText(/you haven’t been charged/i)).toBeTruthy();
  });

  it('case 3: entitlement arrives only after the drain → success, not a premature failure', async () => {
    // Slow-but-real: first poll misses the window, the drain pushes it, re-poll wins.
    mockPoll.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    mockDrain.mockResolvedValue({ delivered: 1, failed: 0 });
    mount();
    await tapApple();

    expect(await screen.findByText(/Payment Confirmed/i)).toBeTruthy();
  });

  /**
   * ★ The realistic shape: `purchase()` resolves (StoreKit is happy), and the
   * refusal surfaces from the DRAIN. A refused transaction is never finished,
   * so it stays in `getAvailablePurchases()` and is re-presented there — which
   * is the only point in the flow with both the error and a screen to show it.
   */
  it('case 4: server 409 already-bound → the server recovery copy is on screen, verbatim', async () => {
    const serverCopy =
      'This Apple subscription is already active on another HouseHeld account. ' +
      'If that account is yours, sign in to it to keep using your subscription — ' +
      'you will not be charged twice. If you need help getting back in, contact support.';
    mockPoll.mockResolvedValue(false);
    mockDrain.mockResolvedValue({
      delivered: 0,
      failed: 1,
      lastError: { code: 'apple_subscription_already_bound', message: serverCopy },
    });
    mount();
    await tapApple();

    expect(await screen.findByText(/already active on another HouseHeld account/i)).toBeTruthy();
    // Never the generic string in place of the server's own words.
    expect(screen.queryByText(/We couldn.t reach the App Store/i)).toBeNull();
  });

  it('case 5: user cancels → stays on the picker, no error surface at all', async () => {
    mockPurchase.mockRejectedValue(purchaseError('user-cancelled', 'Failed to request purchase'));
    mount();
    await tapApple();

    // Still on the select step, and the CTA is usable again.
    expect(await screen.findByText(/Subscribe with Apple/i)).toBeTruthy();
    expect(screen.queryByText(/Checkout Not Completed/i)).toBeNull();
    expect(screen.queryByText(/We couldn.t reach the App Store/i)).toBeNull();
    expect(useToastStore.getState().visible).toBe(false);
  });

  /**
   * ★ D8. Classified on `code`, and the message is deliberately the unhelpful
   * upstream fallback ('Failed to request purchase') to prove the branch does
   * not depend on message text — D7's whole point.
   */
  it('case 6: deferred / Ask-to-Buy → its own branch, neither failure nor success', async () => {
    mockPurchase.mockRejectedValue(purchaseError('deferred-payment', 'Failed to request purchase'));
    mount();
    await tapApple();

    expect(await screen.findByText(/waiting for approval/i)).toBeTruthy();
    expect(screen.queryByText(/Payment Confirmed/i)).toBeNull();
    expect(screen.queryByText(/Checkout Not Completed/i)).toBeNull();
  });

  it('case 7: restore in the 409 state → recovery copy, not the generic toast', async () => {
    mockRestore.mockResolvedValue({
      status: 'failed',
      code: 'apple_subscription_already_bound',
      message:
        'This Apple subscription is already active on another HouseHeld account. ' +
        'If that account is yours, sign in to it to keep using your subscription — ' +
        'you will not be charged twice. If you need help getting back in, contact support.',
    });
    mount();
    fireEvent.press(await screen.findByText(/Restore Purchases/i));

    await waitFor(() => expect(useToastStore.getState().visible).toBe(true));
    expect(useToastStore.getState().message).toMatch(
      /already active on another HouseHeld account/i
    );
    expect(useToastStore.getState().message).not.toMatch(/We couldn.t restore your purchase/i);
  });

  /**
   * ★ D16. Closes candidate (b) outright rather than only making it readable:
   * if StoreKit has no products for our SKUs, say so instead of calling
   * `requestPurchase` and rendering nothing.
   */
  /**
   * ★ D16. The preflight itself lives in `purchase()` (one place, so both
   * screens inherit it) and is unit-tested at the service seam in
   * `__tests__/services/iap.test.ts`. What this case pins is the SCREEN's half:
   * that `products-unavailable` gets a distinct, visible terminal state rather
   * than being folded into the generic "couldn't reach the App Store".
   */
  it('case 8: products unavailable → its own visible terminal state', async () => {
    mockPurchase.mockRejectedValue(purchaseError('products-unavailable', 'no products'));
    mount();
    await tapApple();

    expect(await screen.findByText(/couldn’t load subscriptions from the App Store/i)).toBeTruthy();
    expect(screen.queryByText(/Payment Confirmed/i)).toBeNull();
    // Distinct from the generic failure — the two must not collapse.
    expect(screen.queryByText(/We couldn’t reach the App Store/i)).toBeNull();
  });
});
