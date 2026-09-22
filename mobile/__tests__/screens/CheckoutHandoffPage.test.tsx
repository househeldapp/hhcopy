/**
 * /checkout WEB branch — the forwarding page Android link-outs point at.
 *
 * ★ The mirror image of PaymentReturnWebBounce: that page bounces the parent
 * back INTO the app after Stripe, this one bounces them OUT to Stripe. It
 * inherits the same hard-won lesson — a real browser can silently block a
 * programmatic redirect, so the user-gesture button is the guarantee.
 *
 * ★ All four states are covered, including the two nobody demos: an expired
 * code and a network failure. A blank screen mid-payment is the failure this
 * page exists to prevent, so "renders nothing" must never be a passing state.
 */
import React from 'react';
import { Platform } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  Redirect: () => null,
}));

const locationStub = { replace: jest.fn() };

// The component branches on Platform.OS at MODULE scope, so the web
// environment must exist before the require below runs.
Platform.OS = 'web';
(globalThis as Record<string, unknown>).window = { location: locationStub };

afterAll(() => {
  Platform.OS = 'ios';
  delete (globalThis as Record<string, unknown>).window;
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const CheckoutHandoff = require('../../app/checkout').default;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { CHECKOUT_HANDOFF_REDEEM_URL } = require('../../src/utils/publicApiUrl');

const STRIPE_URL = 'https://checkout.stripe.com/c/pay/cs_live_a1b2c3';
const CODE = 'R7K2M9PQ4XTV3WN8';

const mockFetch = jest.fn();
globalThis.fetch = mockFetch as unknown as typeof fetch;

function respond(status: number, body: unknown = {}) {
  mockFetch.mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { c: CODE };
  locationStub.replace = jest.fn();
});

describe('resolving → forwarding', () => {
  it('redeems the code and forwards to the Stripe URL', async () => {
    respond(200, { url: STRIPE_URL });
    render(<CheckoutHandoff />);

    await waitFor(() => expect(locationStub.replace).toHaveBeenCalledWith(STRIPE_URL));

    const [url, init] = mockFetch.mock.calls[0];
    // ★ This asserts WIRING — that the page uses the shared constant — and is
    // deliberately NOT the correctness check. Comparing against the constant is
    // tautological: ablate the constant and this test still passes, because
    // both sides move together. Correctness is pinned against a literal in
    // __tests__/utils/checkoutRedeemUrl.test.ts, plus the independent
    // absolute-url assertion below. Both survived the ablation; this did not.
    expect(url).toBe(CHECKOUT_HANDOFF_REDEEM_URL);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ code: CODE });
  });

  it('★ posts to an ABSOLUTE url on the API origin, never a relative one', async () => {
    respond(200, { url: STRIPE_URL });
    render(<CheckoutHandoff />);

    await waitFor(() => expect(mockFetch).toHaveBeenCalled());

    const url = String(mockFetch.mock.calls[0][0]);
    expect(() => new URL(url)).not.toThrow();
    expect(new URL(url).pathname).toBe('/api/subscriptions/checkout-handoff/redeem/');
    expect(url).not.toContain('vercel.app');
  });

  it('shows the user-gesture button once forwarding, and it re-forwards', async () => {
    respond(200, { url: STRIPE_URL });
    render(<CheckoutHandoff />);

    const button = await screen.findByText('Continue to secure checkout');
    locationStub.replace = jest.fn();
    fireEvent.press(button);

    expect(locationStub.replace).toHaveBeenCalledWith(STRIPE_URL);
  });

  it('names Stripe while resolving, so the hand-off is never a surprise', () => {
    respond(200, { url: STRIPE_URL });
    render(<CheckoutHandoff />);

    expect(screen.getByText(/Payments are handled by Stripe/)).toBeTruthy();
  });
});

describe('expired', () => {
  it('renders a real screen on 410, not a blank one', async () => {
    respond(410, { code: 'handoff_unavailable' });
    render(<CheckoutHandoff />);

    expect(await screen.findByText('This checkout link has expired')).toBeTruthy();
    expect(screen.getByText(/tap Subscribe again/)).toBeTruthy();
  });

  it('never forwards anywhere on an expired code', async () => {
    respond(410, { code: 'handoff_unavailable' });
    render(<CheckoutHandoff />);

    await screen.findByText('This checkout link has expired');
    expect(locationStub.replace).not.toHaveBeenCalled();
  });

  it('treats a missing code the same way, without calling the API', async () => {
    mockParams = {};
    render(<CheckoutHandoff />);

    expect(await screen.findByText('This checkout link has expired')).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('offers no retry — a fresh code is the only fix', async () => {
    respond(410, { code: 'handoff_unavailable' });
    render(<CheckoutHandoff />);

    await screen.findByText('This checkout link has expired');
    expect(screen.queryByText('Try again')).toBeNull();
  });
});

describe('error', () => {
  it('renders a retry on a network failure', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    render(<CheckoutHandoff />);

    expect(await screen.findByText(/couldn.t start checkout/)).toBeTruthy();
    expect(screen.getByText('Try again')).toBeTruthy();
  });

  it('retry re-redeems and forwards — the grace window is what makes this work', async () => {
    mockFetch.mockRejectedValueOnce(new Error('offline'));
    render(<CheckoutHandoff />);

    const retry = await screen.findByText('Try again');
    respond(200, { url: STRIPE_URL });
    fireEvent.press(retry);

    await waitFor(() => expect(locationStub.replace).toHaveBeenCalledWith(STRIPE_URL));
  });

  it('a 500 is an error, not an expiry — they recover differently', async () => {
    respond(500, {});
    render(<CheckoutHandoff />);

    expect(await screen.findByText(/couldn.t start checkout/)).toBeTruthy();
    expect(screen.queryByText('This checkout link has expired')).toBeNull();
  });

  it('a 200 with no url is an error, not a silent forward to undefined', async () => {
    respond(200, {});
    render(<CheckoutHandoff />);

    expect(await screen.findByText(/couldn.t start checkout/)).toBeTruthy();
    expect(locationStub.replace).not.toHaveBeenCalled();
  });
});
