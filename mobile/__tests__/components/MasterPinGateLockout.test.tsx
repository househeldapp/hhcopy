/**
 * T-1 Phase B (Mobile P0) — MasterPinGate S1b guard coverage.
 *
 * The security guarantee (MasterPinGate.handleComplete): a server-side
 * brute-force lockout (HTTP 429 → PinLockoutError) must NOT degrade to local
 * PIN validation. Local validation succeeding during a server lockout would
 * defeat the backend's failure-based throttle — the whole point of S1b.
 *
 * Non-429 failures (e.g. offline / network error) DO fall back to local
 * validation by design; that path is covered too so the guard is shown to be
 * specific to the lockout, not "swallow every error".
 */
import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

// Drive the PIN entry through a stand-in that fires onComplete on press and
// echoes the current error string — we're testing the gate's logic, not the
// keypad UI.
jest.mock('../../src/components/ui/PinInput', () => ({
  PinInput: ({ onComplete, error }: { onComplete: (p: string) => void; error?: string }) => {
    const ReactActual = jest.requireActual('react');
    const { Pressable, Text } = jest.requireActual('react-native');
    return ReactActual.createElement(
      Pressable,
      { testID: 'pin-submit', onPress: () => onComplete('1234') },
      ReactActual.createElement(Text, { testID: 'pin-error' }, error ?? '')
    );
  },
}));

// Modal → passthrough children when visible (the real RN Modal opens a
// separate native window that doesn't resolve in jsdom).
jest.mock('../../src/components/ui/Modal', () => ({
  Modal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? children : null,
}));

jest.mock('../../src/services/auth', () => ({
  verifyMasterPin: jest.fn(),
}));

import { MasterPinGate } from '../../src/components/ui/MasterPinGate';
import * as auth from '../../src/services/auth';
import { useProfileStore } from '../../src/stores';
import { PinLockoutError } from '../../src/utils/pinLockout';

const verifyMasterPin = auth.verifyMasterPin as jest.Mock;

const renderGate = () => {
  const onSuccess = jest.fn();
  const onCancel = jest.fn();
  const utils = render(<MasterPinGate visible onSuccess={onSuccess} onCancel={onCancel} />);
  return { onSuccess, onCancel, ...utils };
};

let validateMasterPin: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  validateMasterPin = jest.fn().mockReturnValue(true);
  useProfileStore.setState({ validateMasterPin });
});

describe('MasterPinGate — S1b 429 no-local-fallback guard', () => {
  it('does NOT fall back to local validation on a 429 lockout', async () => {
    verifyMasterPin.mockRejectedValue(new PinLockoutError(300));
    const { getByTestId, onSuccess } = renderGate();

    fireEvent.press(getByTestId('pin-submit'));

    await waitFor(() =>
      expect(getByTestId('pin-error').props.children).toMatch(/Try again in 5 minutes/i)
    );
    expect(validateMasterPin).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('surfaces the lockout window even when the local PIN would have been correct', async () => {
    // Local store would say "valid" — the guard must still refuse during lockout.
    validateMasterPin.mockReturnValue(true);
    verifyMasterPin.mockRejectedValue(new PinLockoutError(45));
    const { getByTestId, onSuccess } = renderGate();

    fireEvent.press(getByTestId('pin-submit'));

    await waitFor(() =>
      expect(getByTestId('pin-error').props.children).toMatch(/Try again in 45 seconds/i)
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe('MasterPinGate — non-lockout paths', () => {
  it('calls onSuccess when the server validates the master PIN', async () => {
    verifyMasterPin.mockResolvedValue({ valid: true });
    const { getByTestId, onSuccess } = renderGate();

    fireEvent.press(getByTestId('pin-submit'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(validateMasterPin).not.toHaveBeenCalled();
  });

  it('shows "Incorrect PIN" when the server rejects the PIN (valid:false)', async () => {
    verifyMasterPin.mockResolvedValue({ valid: false });
    const { getByTestId, onSuccess } = renderGate();

    fireEvent.press(getByTestId('pin-submit'));

    await waitFor(() => expect(getByTestId('pin-error').props.children).toBe('Incorrect PIN'));
    expect(onSuccess).not.toHaveBeenCalled();
    expect(validateMasterPin).not.toHaveBeenCalled();
  });

  it('falls back to local validation on a non-429 error (offline support)', async () => {
    verifyMasterPin.mockRejectedValue(new Error('Network Error'));
    validateMasterPin.mockReturnValue(true);
    const { getByTestId, onSuccess } = renderGate();

    fireEvent.press(getByTestId('pin-submit'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(validateMasterPin).toHaveBeenCalledWith('1234');
  });

  it('shows "Incorrect PIN" when the offline fallback also rejects', async () => {
    verifyMasterPin.mockRejectedValue(new Error('Network Error'));
    validateMasterPin.mockReturnValue(false);
    const { getByTestId, onSuccess } = renderGate();

    fireEvent.press(getByTestId('pin-submit'));

    await waitFor(() => expect(getByTestId('pin-error').props.children).toBe('Incorrect PIN'));
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
