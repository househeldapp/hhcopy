/**
 * /payment-return WEB branch — the bounce page half of Path A criterion 2
 * (docs/sweeps/PATH_A_RETURN_HANDOFF_RECON.md §3): served by the Expo web
 * export on househeld-web.vercel.app as Stripe's redirect target. It must
 * (a) auto-attempt the househeld:// scheme and (b) render the tappable
 * "Open HouseHeld" button — the user-gesture fallback that works when the
 * auto-redirect is browser-blocked.
 */
import React from 'react';
import { Platform } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

const locationStub = { href: '' };

// The component branches on Platform.OS at MODULE scope, so the web
// environment must exist before the require below runs — not in beforeAll.
Platform.OS = 'web';
(globalThis as Record<string, unknown>).window = { location: locationStub };

afterAll(() => {
  Platform.OS = 'ios';
  delete (globalThis as Record<string, unknown>).window;
});

// Import AFTER Platform.OS is set — the component branches at module scope.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PaymentReturn = require('../../app/payment-return').default;

beforeEach(() => {
  mockParams = {};
  locationStub.href = '';
});

describe('payment-return web bounce page', () => {
  it('auto-attempts the scheme and renders the tappable Open HouseHeld fallback (success)', () => {
    mockParams = { flow: 'setup', status: 'success' };
    render(<PaymentReturn />);

    // (a) immediate scheme attempt
    expect(locationStub.href).toBe('househeld://payment-return?flow=setup&status=success');

    // (b) the user-gesture guarantee
    locationStub.href = '';
    fireEvent.press(screen.getByText('Open HouseHeld'));
    expect(locationStub.href).toBe('househeld://payment-return?flow=setup&status=success');
    expect(screen.getByText('Payment complete!')).toBeTruthy();
  });

  it('carries the cancel status through the scheme URL and shows cancel copy', () => {
    mockParams = { flow: 'resubscribe', status: 'cancel' };
    render(<PaymentReturn />);

    expect(locationStub.href).toBe('househeld://payment-return?flow=resubscribe&status=cancel');
    expect(screen.getByText('Checkout cancelled')).toBeTruthy();
    expect(screen.getByText('Open HouseHeld')).toBeTruthy();
  });
});
