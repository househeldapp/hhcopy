/**
 * Group D §4 / B5 — VPC verification humanized errors (native surfaces).
 *
 * The COPPA/payment screen used to render raw error text: `String(err)`
 * fallbacks on the three API calls and raw Stripe `error.message` on the
 * two PaymentSheet calls. Each surface must now show humanized copy, keep
 * genuinely useful detail (backend `detail`, Stripe decline copy), and
 * never render a raw exception/status-code string.
 *
 *   surface 1 (init API, was :93):     initiateVPC failure
 *   surface 2 (init Stripe, was :84):  initPaymentSheet error
 *   surface 3 (present Stripe, :160):  presentPaymentSheet error (+ Canceled)
 *   surface 4 (confirm API, was :173): confirmVPC failure
 *   (surface 5, the web-checkout branch, lives in
 *    VpcVerificationWebErrors.test.tsx — it branches on Platform.OS at
 *    module scope.)
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ profile_id: 'prof-1', name: 'Kiddo' }),
}));

const mockInitiateVPC = jest.fn();
const mockInitiateVPCCheckout = jest.fn();
const mockConfirmVPC = jest.fn();
jest.mock('../../src/services/compliance', () => ({
  initiateVPC: (...args: unknown[]) => mockInitiateVPC(...args),
  initiateVPCCheckout: (...args: unknown[]) => mockInitiateVPCCheckout(...args),
  confirmVPC: (...args: unknown[]) => mockConfirmVPC(...args),
}));

const mockInitPaymentSheet = jest.fn();
const mockPresentPaymentSheet = jest.fn();
jest.mock('../../src/services/stripeHook', () => ({
  useStripeVpc: () => ({
    initPaymentSheet: mockInitPaymentSheet,
    presentPaymentSheet: mockPresentPaymentSheet,
  }),
}));

import VPCVerification from '../../app/(auth)/vpc-verification';
import { clearParentalGateProof, markParentalGatePassed } from '../../src/utils/parentalGate';

// Axios-shaped rejection — matches how the api client rejects in prod
// (jest's axios mock returns false from isAxiosError, so response shape is
// what extractApiErrorMessage duck-types).
const axiosLikeError = (status: number, data?: unknown): Error =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    response: { status, data },
  });

const initResponse = {
  payment_intent_id: 'pi_live_1',
  client_secret: 'cs_test_1',
  publishable_key: 'pk_test',
  amount_cents: 50,
  currency: 'usd',
};

beforeEach(() => {
  jest.clearAllMocks();
  // Apple 1.3: the screen refuses to initiate without a parental-gate proof.
  // These suites exercise the legitimate PARENT path, which reaches here only
  // via profile-select's MasterPinGate — so stand the proof up. The
  // no-proof/blocked path is covered in KidsParentalGates.test.tsx.
  clearParentalGateProof();
  markParentalGatePassed();
  mockInitiateVPC.mockResolvedValue(initResponse);
  mockInitPaymentSheet.mockResolvedValue({});
  mockPresentPaymentSheet.mockResolvedValue({});
  mockConfirmVPC.mockResolvedValue({
    id: 'prof-1',
    coppa_consent_given: true,
    coppa_consent_date: '2026-07-21T00:00:00Z',
  });
});

const renderReady = async () => {
  render(<VPCVerification />);
  await waitFor(() => expect(screen.getByText('Verify with $0.50 refunded charge')).toBeTruthy());
};

describe('surface 1 — initiateVPC failure (was String(err) at :93)', () => {
  it('opaque 500 shows humanized copy with status, never the raw axios string', async () => {
    mockInitiateVPC.mockRejectedValueOnce(axiosLikeError(500));
    render(<VPCVerification />);

    await waitFor(() =>
      expect(
        screen.getByText('Could not prepare verification. Please try again. (HTTP 500)')
      ).toBeTruthy()
    );
    expect(screen.queryByText('Request failed with status code 500')).toBeNull();
    expect(screen.queryByText(/Error:/)).toBeNull();
    expect(screen.getByText('Try again')).toBeTruthy();
  });

  it('keeps a useful backend detail message', async () => {
    mockInitiateVPC.mockRejectedValueOnce(
      axiosLikeError(409, { detail: 'Consent has already been recorded for this profile.' })
    );
    render(<VPCVerification />);

    await waitFor(() =>
      expect(screen.getByText('Consent has already been recorded for this profile.')).toBeTruthy()
    );
  });
});

describe('surface 2 — initPaymentSheet error (was raw error.message at :84)', () => {
  it('an internal Stripe message is replaced with humanized copy', async () => {
    mockInitPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Invalid client secret cs_test_1' },
    });
    render(<VPCVerification />);

    await waitFor(() =>
      expect(screen.getByText('Could not prepare verification. Please try again.')).toBeTruthy()
    );
    expect(screen.queryByText('Invalid client secret cs_test_1')).toBeNull();
  });
});

describe('surface 3 — presentPaymentSheet error (was raw error.message at :160)', () => {
  it('keeps Stripe decline copy — the useful detail', async () => {
    mockPresentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Your card was declined.' },
    });
    await renderReady();
    fireEvent.press(screen.getByText('Verify with $0.50 refunded charge'));

    await waitFor(() => expect(screen.getByText('Your card was declined.')).toBeTruthy());
  });

  it('replaces an internal Stripe message with humanized copy', async () => {
    mockPresentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'No payment sheet has been initialized yet.' },
    });
    await renderReady();
    fireEvent.press(screen.getByText('Verify with $0.50 refunded charge'));

    await waitFor(() =>
      expect(
        screen.getByText('Your payment could not be completed. Please try again.')
      ).toBeTruthy()
    );
    expect(screen.queryByText('No payment sheet has been initialized yet.')).toBeNull();
  });

  it('Canceled stays a non-error: back to ready, no message rendered', async () => {
    mockPresentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await renderReady();
    fireEvent.press(screen.getByText('Verify with $0.50 refunded charge'));

    await waitFor(() => expect(screen.getByText('Verify with $0.50 refunded charge')).toBeTruthy());
    expect(screen.queryByText('The payment has been canceled')).toBeNull();
    expect(screen.queryByText('Try again')).toBeNull();
    expect(mockConfirmVPC).not.toHaveBeenCalled();
  });
});

describe('surface 4 — confirmVPC failure (was String(err) at :173)', () => {
  it('opaque failure shows humanized copy, never the raw axios string', async () => {
    mockConfirmVPC.mockRejectedValueOnce(axiosLikeError(500));
    await renderReady();
    fireEvent.press(screen.getByText('Verify with $0.50 refunded charge'));

    await waitFor(() =>
      expect(
        screen.getByText('Could not record consent. Please try again. (HTTP 500)')
      ).toBeTruthy()
    );
    expect(screen.queryByText('Request failed with status code 500')).toBeNull();
  });

  it('keeps a useful backend detail message', async () => {
    mockConfirmVPC.mockRejectedValueOnce(
      axiosLikeError(400, { detail: 'Payment has not completed yet.' })
    );
    await renderReady();
    fireEvent.press(screen.getByText('Verify with $0.50 refunded charge'));

    await waitFor(() => expect(screen.getByText('Payment has not completed yet.')).toBeTruthy());
  });
});

describe('happy path unchanged', () => {
  it('init → present → confirm reaches the verified state', async () => {
    await renderReady();
    fireEvent.press(screen.getByText('Verify with $0.50 refunded charge'));

    await waitFor(() => expect(screen.getByText('Verification Complete')).toBeTruthy());
    expect(mockConfirmVPC).toHaveBeenCalledWith('prof-1', 'pi_live_1', false);
    expect(screen.getByText('Continue')).toBeTruthy();
  });
});
