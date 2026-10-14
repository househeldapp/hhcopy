/**
 * (admin)/subscription/subscribe — Path A criteria 1, 3, 6, 7
 * (docs/sweeps/PATH_A_RETURN_HANDOFF_RECON.md).
 *
 *   criterion 1: resubscribe checkout opens via the external browser with
 *                the bounce-page URLs (also retiring the https successUrl
 *                the in-app sheet could never intercept),
 *   criterion 6: THE PRE-EXISTING DEFECT — a successful resubscribe now
 *                shows the SUCCESS result (it used to render FAILURE
 *                because the https redirect only ever resolved 'dismiss'),
 *   criterion 7: cancel returns to the plan picker, usable, with the note,
 *   criterion 3: foreground abandonment recovers to the picker.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';

const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  // subscribe.tsx's S-28 focus guard; inert here.
  useFocusEffect: jest.fn(),
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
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
  features: ['All features'],
  isRecommended: false,
};

const mockCreateCheckout = jest.fn();
const mockPoll = jest.fn();
let appStateHandler: ((state: string) => void) | null = null;

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  appStateHandler = null;
  useExternalCheckoutStore.getState().reset();
  useSubscriptionStore.setState({
    plans: [monthlyPlan],
    subscription: null, // not subscribed → picker renders
    loading: false,
    load: jest.fn(() => Promise.resolve()),
    createCheckout: mockCreateCheckout as never,
    pollUntilEntitled: mockPoll as never,
  });
  mockCreateCheckout.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/cs_test_456' });
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((type: string, handler: never) => {
    appStateHandler = handler;
    return { remove: jest.fn() };
  }) as never);
});

describe('resubscribe external checkout', () => {
  it('criterion 1: opens the external browser with bounce URLs (https successUrl retired)', async () => {
    render(<SubscribeScreen />);
    fireEvent.press(await screen.findByText('Monthly'));
    fireEvent.press(screen.getByText('Subscribe on the web'));
    // ★ Hand-off interstitial before the browser opens (Apple 3.1.1).
    await passExternalCheckoutInterstitial();

    await waitFor(() =>
      expect(Linking.openURL).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/cs_test_456')
    );
    // No trialDays: trial policy is server-owned (R1) — the client must not
    // send one.
    expect(mockCreateCheckout).toHaveBeenCalledWith('plan-m', {
      successUrl:
        'https://househeld-web.vercel.app/payment-return?flow=resubscribe&status=success&session_id={CHECKOUT_SESSION_ID}',
      cancelUrl: 'https://househeld-web.vercel.app/payment-return?flow=resubscribe&status=cancel',
      // False off Android: no handoff code is minted, so this platform keeps
      // linking straight out to Stripe exactly as before.
      withHandoff: false,
    });
    expect(useExternalCheckoutStore.getState().flow).toBe('resubscribe');
  });

  it('criterion 6: a successful resubscribe return shows the SUCCESS result, not failure', async () => {
    mockParams = { externalReturn: 'success' };
    render(<SubscribeScreen />);

    await screen.findByText('Payment Confirmed!');
    expect(screen.queryByText('Checkout Not Completed')).toBeNull();
  });

  /**
   * ★ #770 — CHANGED. This used to assert "Payment Received", and the
   * assertion was the bug written down.
   *
   * `pending` means the coordinator asked the server and the server said NO
   * (`pollUntilEntitled()` returned false). The only thing claiming a payment
   * occurred is `status=success` in the bounce URL — which this app builds
   * itself and anyone can forge. We were telling someone their money had
   * moved on the strength of our own string, at the moment the server
   * declined to agree.
   *
   * The state stays (webhook lag is real and usually this customer DID pay);
   * it just stops asserting the part we cannot know.
   */
  it('★ #770: a pending return does NOT claim the payment went through', async () => {
    mockParams = { externalReturn: 'pending' };
    render(<SubscribeScreen />);

    await screen.findByText('Still Confirming');
    // Refresh must survive — it is the whole recovery path for webhook lag.
    expect(screen.getByText('Refresh')).toBeTruthy();
    // The claims that must be gone — the ASSERTIVE forms specifically. The
    // new copy still says "if a payment was taken", which is the conditional
    // and is the honest thing to say; a looser matcher here would fail on our
    // own correct wording.
    expect(screen.queryByText('Payment Received')).toBeNull();
    expect(screen.queryByText(/Your payment went through but/i)).toBeNull();
    // ...without swinging to the opposite lie.
    expect(screen.queryByText('Checkout Not Completed')).toBeNull();
    // And it must actually say the true thing, not merely omit the false one.
    // ★ No apostrophe in the matcher: `&apos;` renders as a STRAIGHT quote and
    // the source uses a curly one, so a matcher spanning it silently misses.
    expect(screen.getByText(/been able to confirm your subscription/i)).toBeTruthy();
  });

  it('★ #770: Refresh upgrades to success only when the SERVER confirms', async () => {
    mockParams = { externalReturn: 'pending' };
    mockPoll.mockResolvedValue(true);
    render(<SubscribeScreen />);

    fireEvent.press(await screen.findByText('Refresh'));

    await screen.findByText('Payment Confirmed!');
  });

  it('★ #770: Refresh that still cannot confirm stays honest rather than upgrading', async () => {
    mockParams = { externalReturn: 'pending' };
    mockPoll.mockResolvedValue(false);
    render(<SubscribeScreen />);

    fireEvent.press(await screen.findByText('Refresh'));

    await screen.findByText('Still Confirming');
    expect(screen.queryByText('Payment Confirmed!')).toBeNull();
    expect(screen.queryByText('Payment Received')).toBeNull();
  });

  /**
   * ★ The forgeable case stated as a test. The bounce URL is client-built, so
   * a hand-made deep link reaches this screen with `status=success`. It must
   * not be able to produce a payment claim.
   */
  it('★ #770: a forged success return cannot produce a payment claim', async () => {
    // What a forged `househeld://payment-return?status=success` resolves to
    // once the coordinator has asked the server and been told no.
    mockParams = { externalReturn: 'pending' };
    render(<SubscribeScreen />);

    await screen.findByText('Still Confirming');
    expect(screen.queryByText(/Your payment went through but/i)).toBeNull();
    expect(screen.queryByText('Payment Confirmed!')).toBeNull();
    expect(screen.queryByText('Payment Received')).toBeNull();
  });

  it('criterion 7: cancel return lands on the plan picker with the no-charge note', async () => {
    mockParams = { externalReturn: 'cancel' };
    render(<SubscribeScreen />);

    await screen.findByText('Checkout was cancelled — no charge was made.');
    expect(screen.getByText('Monthly')).toBeTruthy(); // picker is usable
    expect(screen.queryByText('Checkout Not Completed')).toBeNull();
  });

  it('criterion 3: foreground abandonment recovers to the picker with the gentle note', async () => {
    mockPoll.mockResolvedValue(false);
    render(<SubscribeScreen />);
    fireEvent.press(await screen.findByText('Monthly'));
    fireEvent.press(screen.getByText('Subscribe on the web'));
    // ★ Hand-off interstitial before the browser opens (Apple 3.1.1).
    await passExternalCheckoutInterstitial();
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalled());

    await act(async () => {
      appStateHandler?.('active');
    });

    await screen.findByText(
      'It looks like the payment wasn’t finished. Complete it in your browser, or try again.'
    );
    expect(screen.getByText('Subscribe on the web')).toBeTruthy(); // picker usable again
  });
});

/**
 * UI polish — the "Still Confirming" redesign. Only the layout and the
 * illustration changed; every sentence of the #770 copy must survive word for
 * word, and the new layout must not smuggle a payment claim in anywhere — not
 * in a heading, a badge, or a reassurance row.
 */
describe('UI polish: Still Confirming keeps #770 intact', () => {
  // The assertive forms, anywhere in the rendered tree (hidden nodes included).
  const PAYMENT_CLAIM =
    /payment (received|confirmed|went through|succeeded|successful)|you(?:'|’)ve been charged|subscription is active/i;

  function renderedText(json: unknown): string {
    return JSON.stringify(json);
  }

  it('renders the illustration and all three #770 sentences verbatim', async () => {
    mockParams = { externalReturn: 'pending' };
    render(<SubscribeScreen />);

    await screen.findByText('Still Confirming');
    expect(
      screen.getByTestId('still-confirming-hero', { includeHiddenElements: true })
    ).toBeTruthy();
    // No apostrophes in the matchers (see the #770 test above for why).
    expect(
      screen.getByText(
        /been able to confirm your subscription yet\. If a payment was taken, it can take a minute to reach us — tap Refresh, or come back shortly\.$/
      )
    ).toBeTruthy();
    expect(screen.getByText(/be charged twice for trying again\.$/)).toBeTruthy();
    expect(screen.getByText('Refresh')).toBeTruthy();
    expect(screen.getByText('Return to App')).toBeTruthy();
  });

  it('★ no payment claim anywhere in the pending render', async () => {
    mockParams = { externalReturn: 'pending' };
    const { toJSON } = render(<SubscribeScreen />);

    await screen.findByText('Still Confirming');
    const text = renderedText(toJSON());
    expect(text).not.toMatch(PAYMENT_CLAIM);
    // The scan really read the screen: its own copy is in the string.
    expect(text).toContain('Still Confirming');
  });

  it('positive control: the same scan DOES catch the confirmed-success screen', async () => {
    mockParams = { externalReturn: 'success' };
    const { toJSON } = render(<SubscribeScreen />);

    await screen.findByText('Payment Confirmed!');
    expect(renderedText(toJSON())).toMatch(PAYMENT_CLAIM);
  });
});
