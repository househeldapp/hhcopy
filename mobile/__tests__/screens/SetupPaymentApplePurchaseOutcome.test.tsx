/**
 * (setup)/payment — what happens when the Apple purchase does NOT entitle.
 *
 * ★ The defect this locks out, observed on device. `handleApplePurchase`
 * computed `const entitled = await pollUntilEntitled()` and then routed to
 * `/(setup)/complete` in BOTH branches — the boolean was discarded. A walk that
 * produced no transaction at all reported success throughout, completed setup,
 * and left the household unentitled. Server-side: `apple_original_transaction_id`
 * empty, `is_entitled` false, and no `/apple/sync/` request was ever sent.
 *
 * ★ Why the naive fix is worse than the bug. Failing on `!entitled` would strand
 * a parent whose purchase merely lagged the 15s poll window — someone who HAS
 * paid, stuck on a payment screen. So the fix has to tell the two apart.
 *
 * It can, because the poll is passive: it re-asks the server, but something must
 * PUSH the transaction there. Draining explicitly both rescues the slow case and
 * reports which case it was:
 *
 *   delivered > 0 and now entitled  → genuine success
 *   delivered > 0 or failed > 0     → a transaction exists, not yet ours → finish
 *                                     setup, say so honestly
 *   {0, 0}                          → nothing was purchased → do NOT claim success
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

// ★ Typed to the real contract: `originalTransactionId` is OPTIONAL, because
// a refused attempt has none. Letting jest infer the type from the
// happy-path value makes it required and rejects every refusal case.
type Attempt = { transactionCreated: boolean; originalTransactionId?: string };
const mockPurchase = jest.fn<Promise<Attempt>, []>(() =>
  Promise.resolve({ transactionCreated: true, originalTransactionId: 'txn-this-attempt' })
);
const mockDrain = jest.fn();
jest.mock('../../src/services/iap', () => ({
  purchase: (...a: unknown[]) => mockPurchase(...(a as [])),
  syncPendingPurchases: () => mockDrain(),
  isIapSupported: () => true,
}));

jest.mock('../../src/services/subscriptions', () => ({
  getMySubscription: jest.fn(() => Promise.resolve({ consentRecorded: true, isEntitled: false })),
}));

import SetupPayment from '../../app/(setup)/payment';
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
  return render(<SetupPayment />);
};

/** Reach the Apple CTA, which lives on the `consented` step. */
const tapApple = async () => {
  const cta = await screen.findByText(/Subscribe with Apple/i);
  fireEvent.press(cta);
};

beforeEach(() => {
  jest.clearAllMocks();
  useToastStore.setState({ message: '', visible: false });
  mockDrain.mockResolvedValue({ delivered: 0, failed: 0 });
  mockPoll.mockResolvedValue(false);
  // ★ Re-established per test on purpose. `jest.clearAllMocks()` clears CALLS
  // but not IMPLEMENTATIONS, so a `mockResolvedValue` set inside one test
  // leaks into every test after it — which silently turned the happy-path
  // cases into refusal cases once the transactionCreated=false case was added.
  mockPurchase.mockResolvedValue({
    transactionCreated: true,
    originalTransactionId: 'txn-this-attempt',
  });
});

describe('★ a purchase that never reached us must not report success', () => {
  /**
   * ★ REWRITTEN for the Rule-1 contract, and this screen is the dangerous one:
   * its branches COMPLETE ONBOARDING. Expressing "nothing happened" as an empty
   * drain was the D20 inference — a brand-new parent whose Apple ID already
   * owned the product finished setup unentitled, holding a toast that said
   * their purchase was "still confirming".
   */
  it('does NOT complete setup when StoreKit created no transaction', async () => {
    mockPurchase.mockResolvedValue({ transactionCreated: false });
    mount();

    await tapApple();

    await waitFor(() => expect(mockPurchase).toHaveBeenCalled());
    expect(mockReplace).not.toHaveBeenCalledWith('/(setup)/complete');
    // Never even reaches the drain: there was nothing to drain.
    expect(mockDrain).not.toHaveBeenCalled();
  });

  it('★ says so in words that are true whether or not they were charged', async () => {
    // ★ "Never reached us" is now stated by StoreKit (`transactionCreated:
    // false`) rather than inferred from an empty drain — see the rewritten
    // case above for why the queue count could never carry that meaning.
    mockPurchase.mockResolvedValue({ transactionCreated: false });
    mount();

    await tapApple();

    // Must not accuse a paying parent of not paying, and must not claim a
    // purchase we cannot see.
    expect(await screen.findByText(/haven.t received a purchase/i)).toBeTruthy();
    expect(screen.queryByText(/subscription is purchased/i)).toBeNull();
  });
});

describe('★ a purchase that merely lagged must NOT be stranded', () => {
  it('drains, re-checks, and completes setup when it lands', async () => {
    // The poll times out, then the explicit drain pushes it through.
    mockPoll.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    mockDrain.mockResolvedValue({ delivered: 1, failed: 0 });
    mount();

    await tapApple();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/complete'));
  });

  it('completes setup, with an honest toast, when a transaction exists but is not yet ours', async () => {
    // Delivered — but this household still is not entitled. Real case: the
    // StoreKit queue belongs to the Apple Account, so a transaction already
    // bound elsewhere delivers fine and entitles someone else.
    mockPoll.mockResolvedValue(false);
    mockDrain.mockResolvedValue({ delivered: 1, failed: 0 });
    mount();

    await tapApple();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/complete'));
    expect(useToastStore.getState().message).toMatch(/still confirming/i);
  });

  it('also completes setup when the drain reports a rejection', async () => {
    mockPoll.mockResolvedValue(false);
    mockDrain.mockResolvedValue({ delivered: 0, failed: 1 });
    mount();

    await tapApple();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/complete'));
  });
});

describe('★ the happy path is untouched', () => {
  it('completes setup immediately and never drains when the poll succeeds', async () => {
    mockPoll.mockResolvedValue(true);
    mount();

    await tapApple();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/complete'));
    // Negative control: the new drain must not run on a purchase that already
    // worked — otherwise every successful buy pays for an extra round trip.
    expect(mockDrain).not.toHaveBeenCalled();
  });
});
