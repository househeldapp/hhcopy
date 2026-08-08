/**
 * APPLE_KIDS_1_3 §A — the exploit chain, re-walked.
 *
 * The recon traced this, call by call, in the shipped code:
 *
 *   kid signed into their own profile
 *     → taps their avatar → /profile-select
 *     → taps their OWN tile (needsVPC === true)
 *     → handleProfilePress pushed /(auth)/direct-notice with NO PIN check
 *     → two ungated link-outs + a checkbox the child ticks themselves
 *     → /(auth)/vpc-verification → presentPaymentSheet()
 *
 * Three taps from kid mode to a live Stripe card / Apple Pay sheet. These
 * tests walk that chain and assert each link is now closed, and — just as
 * importantly — that the legitimate parent path still completes.
 *
 * GAP-1 is covered here at both layers: the gate on the entry point, and the
 * route-level proof guard that stops a direct push to vpc-verification from
 * reopening it.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: mockReplace }),
  useLocalSearchParams: () => ({ profile_id: 'kid-1', name: 'Emma' }),
}));
jest.mock('expo-linear-gradient', () => {
  const { View } = jest.requireActual('react-native');
  return { LinearGradient: View };
});
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('../../src/components/notifications/PushPermissionPrompt', () => ({
  PushPermissionPrompt: () => null,
}));
jest.mock('../../src/services/push', () => ({ shouldShowNotificationPrompt: () => false }));
jest.mock('../../src/services/auth', () => ({
  __esModule: true,
  verifyProfilePin: jest.fn(),
  verifyMasterPin: jest.fn(),
}));

const mockInitiateVPC = jest.fn();
const mockInitPaymentSheet = jest.fn();
const mockPresentPaymentSheet = jest.fn();
jest.mock('../../src/services/compliance', () => ({
  initiateVPC: (...args: unknown[]) => mockInitiateVPC(...args),
  initiateVPCCheckout: jest.fn(),
  confirmVPC: jest.fn(),
}));
jest.mock('../../src/services/stripeHook', () => ({
  useStripeVpc: () => ({
    initPaymentSheet: mockInitPaymentSheet,
    presentPaymentSheet: mockPresentPaymentSheet,
  }),
}));

import ProfileSelect from '../../app/profile-select';
import VPCVerification from '../../app/(auth)/vpc-verification';
import * as auth from '../../src/services/auth';
import {
  useAuthStore,
  useProfileStore,
  useChoreStore,
  useRewardStore,
  useGamificationStore,
  useAllowanceStore,
} from '../../src/stores';
import { clearParentalGateProof, hasParentalGateProof } from '../../src/utils/parentalGate';
import type { Profile } from '../../src/types';

const mockedVerifyMasterPin = auth.verifyMasterPin as jest.Mock;

// Under-13 DOB, no COPPA verification → needsVPC() is true, which is the
// tile state the exploit chain started from.
const UNDER_13_DOB = '2018-01-01';

const mkKid = (over: Partial<Profile> = {}): Profile =>
  ({
    id: 'kid-1',
    name: 'Emma',
    role: 'member',
    avatarUrl: null,
    avatarColor: null,
    dateOfBirth: UNDER_13_DOB,
    totalXp: 0,
    currentLevel: 1,
    pointsBalance: 0,
    earnedToday: 0,
    isActive: true,
    coppaConsentGiven: false,
    coppaVerificationMethod: 'none',
    notificationsEnabled: true,
    pin: null,
    hasPinSet: false,
    ...over,
  }) as Profile;

const typePin = (digits: string) => {
  for (const d of digits) fireEvent.press(screen.getByText(d));
};

beforeEach(() => {
  jest.clearAllMocks();
  clearParentalGateProof();
  mockedVerifyMasterPin.mockResolvedValue({ valid: true });
  mockInitiateVPC.mockResolvedValue({
    payment_intent_id: 'pi_live_1',
    client_secret: 'cs_test_1',
    amount_cents: 50,
    currency: 'usd',
  });
  mockInitPaymentSheet.mockResolvedValue({});
  mockPresentPaymentSheet.mockResolvedValue({});
  useAuthStore.setState({ isAuthenticated: false });
  useProfileStore.setState({
    profiles: [mkKid()],
    activeProfile: null,
    household: null,
  });
  useChoreStore.setState({ loadFromApi: jest.fn() });
  useRewardStore.setState({ loadFromApi: jest.fn() });
  useGamificationStore.setState({ loadFromApi: jest.fn() });
  useAllowanceStore.setState({ loadFromApi: jest.fn() });
});

describe('GAP-1 link 1 — the needsVPC tile no longer walks straight to the notice', () => {
  it('tapping an unverified under-13 tile raises the parental gate instead of routing', () => {
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Emma'));

    // The chain's first link: this used to be a router.push with no check.
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByText('Parents only')).toBeTruthy();
  });

  it('the gate is named as a parental gate, not generic settings auth', () => {
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Emma'));

    expect(
      screen.getByText(
        'Verifying parental consent involves a payment card. Enter the household master PIN to continue.'
      )
    ).toBeTruthy();
  });

  it('cancelling the gate routes nowhere and mints no proof', () => {
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Emma'));
    fireEvent.press(screen.getByText('Cancel'));

    expect(mockPush).not.toHaveBeenCalled();
    expect(hasParentalGateProof()).toBe(false);
  });

  it('a WRONG master PIN routes nowhere and mints no proof', async () => {
    mockedVerifyMasterPin.mockResolvedValue({ valid: false });
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Emma'));
    typePin('1234');

    await waitFor(() => expect(screen.getByText('Incorrect PIN')).toBeTruthy());
    expect(mockPush).not.toHaveBeenCalled();
    expect(hasParentalGateProof()).toBe(false);
  });
});

describe('GAP-1 — the legitimate parent path still completes', () => {
  it('a correct master PIN routes to the notice with the child in tow, and mints the proof', async () => {
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Emma'));
    typePin('1234');

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(
        '/(auth)/direct-notice?child_ids=kid-1&child_names=Emma'
      )
    );
    expect(hasParentalGateProof()).toBe(true);
  });
});

describe('GAP-1 belt-and-braces — vpc-verification does not trust its caller', () => {
  it('WITHOUT a gate proof it refuses to initiate: no API call, no PaymentSheet, no price shown', async () => {
    render(<VPCVerification />);

    await waitFor(() => expect(screen.getByText('Parents Only')).toBeTruthy());
    // The three things a child must not reach.
    expect(mockInitiateVPC).not.toHaveBeenCalled();
    expect(mockInitPaymentSheet).not.toHaveBeenCalled();
    expect(mockPresentPaymentSheet).not.toHaveBeenCalled();
    // Not even the charge is advertised on the blocked wall.
    expect(screen.queryByText('Verify with $0.50 refunded charge')).toBeNull();
    expect(screen.queryByText('$0.50 refunded instantly')).toBeNull();
  });

  it('the blocked wall offers no retry — only a route back to the gated entry point', async () => {
    render(<VPCVerification />);

    await waitFor(() => expect(screen.getByText('Back to profiles')).toBeTruthy());
    expect(screen.queryByText('Try again')).toBeNull();
  });

  it('WITH a gate proof it prepares normally (parent path unbroken)', async () => {
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Emma'));
    typePin('1234');
    await waitFor(() => expect(hasParentalGateProof()).toBe(true));

    render(<VPCVerification />);

    await waitFor(() => expect(mockInitiateVPC).toHaveBeenCalledWith('kid-1'));
    await waitFor(() => expect(screen.getByText('Verify with $0.50 refunded charge')).toBeTruthy());
  });
});

describe('proof lifetime — it must not outlive the parent', () => {
  it('entering ANY profile clears it, so a kid session never inherits a standing proof', async () => {
    // Verified kid → no VPC branch, straight into the profile.
    useProfileStore.setState({
      profiles: [mkKid({ id: 'kid-2', name: 'Sam', coppaVerificationMethod: 'stripe_charge' })],
      setActiveProfile: jest.fn(),
    });
    render(<ProfileSelect />);

    fireEvent.press(screen.getByText('Sam'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(app)'));
    expect(hasParentalGateProof()).toBe(false);
  });
});
