/**
 * Group D §4 / B5 — VPC verification humanized errors, WEB branch
 * (surface 5, was String(err) at :142): the initiateVPCCheckout failure on
 * the web-checkout path must show humanized copy, never a raw axios/
 * exception string. Native surfaces live in VpcVerificationErrors.test.tsx.
 */
import React from 'react';
import { Platform } from 'react-native';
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

jest.mock('../../src/services/stripeHook', () => ({
  useStripeVpc: () => ({
    initPaymentSheet: jest.fn(),
    presentPaymentSheet: jest.fn(),
  }),
}));

// The component computes IS_WEB from Platform.OS at MODULE scope, so the
// web environment must exist before the require below runs — not in
// beforeAll (same pattern as PaymentReturnWebBounce.test.tsx). The RN jest
// env defines `window` without `location`, so handleVerify's
// window.location.origin read needs a stub or it throws before the API call.
Platform.OS = 'web';
const locationStub = { origin: 'https://test.local', href: '' };
(globalThis as Record<string, unknown>).window = { location: locationStub };

afterAll(() => {
  Platform.OS = 'ios';
  delete (globalThis as Record<string, unknown>).window;
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const VPCVerification = require('../../app/(auth)/vpc-verification').default;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { clearParentalGateProof, markParentalGatePassed } = require('../../src/utils/parentalGate');

beforeEach(() => {
  jest.clearAllMocks();
  // Apple 1.3: the parental-gate proof guards the web branch too — the
  // legitimate parent path arrives here through profile-select's gate.
  clearParentalGateProof();
  markParentalGatePassed();
});

describe('surface 5 — web checkout failure (was String(err) at :142)', () => {
  it('opaque 500 shows humanized copy with status, never the raw axios string', async () => {
    mockInitiateVPCCheckout.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 500'), {
        response: { status: 500 },
      })
    );
    render(<VPCVerification />);

    // Web branch skips PaymentSheet init and is ready immediately.
    fireEvent.press(await screen.findByText('Verify with $0.50 refunded charge'));

    await waitFor(() =>
      expect(
        screen.getByText('Could not start verification. Please try again. (HTTP 500)')
      ).toBeTruthy()
    );
    expect(screen.queryByText('Request failed with status code 500')).toBeNull();
    expect(screen.queryByText(/Error:/)).toBeNull();
    expect(screen.getByText('Try again')).toBeTruthy();
  });

  it('keeps a useful backend detail message', async () => {
    mockInitiateVPCCheckout.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 409'), {
        response: { status: 409, data: { detail: 'Consent has already been recorded.' } },
      })
    );
    render(<VPCVerification />);

    fireEvent.press(await screen.findByText('Verify with $0.50 refunded charge'));

    await waitFor(() =>
      expect(screen.getByText('Consent has already been recorded.')).toBeTruthy()
    );
  });
});
