/**
 * /payment-return — Path A criteria 2 and 7
 * (docs/sweeps/PATH_A_RETURN_HANDOFF_RECON.md).
 *
 *   criterion 2: the return route is parens-free and reachable from the
 *                scheme URL (pinned against expo-router's real extractor);
 *                success → entitlement poll → the correct per-flow
 *                destination (setup → complete.tsx, which commits the
 *                persisted household draft; resubscribe → subscribe with
 *                the outcome param),
 *   criterion 7: cancel → back to the originating screen with the cancel
 *                param, no poll.
 */
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

import PaymentReturn from '../../app/payment-return';
import { useExternalCheckoutStore } from '../../src/stores/externalCheckoutStore';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

const mockPoll = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  useExternalCheckoutStore.getState().reset();
  useSubscriptionStore.setState({
    pollUntilEntitled: mockPoll as never,
  });
});

describe('payment-return route', () => {
  it('criterion 2 (routing): the scheme URL extracts to the parens-free route path', () => {
    // Pin the diagnose-confirm: this is expo-router's REAL native URL
    // extractor (not mocked). If the route ever moves into a (group), this
    // breaks loudly.
    const {
      extractExpoPathFromURL,
      // eslint-disable-next-line @typescript-eslint/no-var-requires
    } = require('expo-router/build/fork/extractPathFromURL');
    expect(extractExpoPathFromURL([], 'househeld://payment-return?flow=setup&status=success')).toBe(
      'payment-return?flow=setup&status=success'
    );
  });

  it('criterion 2 (setup success): polls entitlement then replaces to the self-sufficient complete screen', async () => {
    mockPoll.mockResolvedValue(true);
    mockParams = { flow: 'setup', status: 'success' };
    render(<PaymentReturn />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/complete'));
    expect(mockPoll).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledTimes(1); // exactly one navigation
    // Store is released for the next checkout.
    expect(useExternalCheckoutStore.getState().phase).toBe('idle');
  });

  it('criterion 2 (setup success, webhook lag): still lands on complete — its pending UI absorbs the wait', async () => {
    mockPoll.mockResolvedValue(false);
    mockParams = { flow: 'setup', status: 'success' };
    render(<PaymentReturn />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/complete'));
  });

  it('criterion 2 (resubscribe success): replaces to subscribe with the success outcome param', async () => {
    mockPoll.mockResolvedValue(true);
    mockParams = { flow: 'resubscribe', status: 'success' };
    render(<PaymentReturn />);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        '/(admin)/subscription/subscribe?externalReturn=success'
      )
    );
  });

  it('criterion 2 (resubscribe success, webhook lag): passes pending so subscribe shows the Payment Received UX', async () => {
    mockPoll.mockResolvedValue(false);
    mockParams = { flow: 'resubscribe', status: 'success' };
    render(<PaymentReturn />);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        '/(admin)/subscription/subscribe?externalReturn=pending'
      )
    );
  });

  it('criterion 7 (setup cancel): no poll, back to the payment screen with the cancel param', async () => {
    mockParams = { flow: 'setup', status: 'cancel' };
    render(<PaymentReturn />);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/(setup)/payment?externalReturn=cancel')
    );
    expect(mockPoll).not.toHaveBeenCalled();
  });

  it('criterion 7 (resubscribe cancel): back to subscribe with the cancel param, no poll', async () => {
    mockParams = { flow: 'resubscribe', status: 'cancel' };
    render(<PaymentReturn />);

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        '/(admin)/subscription/subscribe?externalReturn=cancel'
      )
    );
    expect(mockPoll).not.toHaveBeenCalled();
  });
});
