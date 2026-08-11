/**
 * APPLE_KIDS_1_3 §A (GAP-1) — the exploit chain, now closed by REMOVAL.
 *
 * The original chain, traced call-by-call in the shipped code:
 *
 *   kid signed into their own profile
 *     → taps their avatar → /profile-select
 *     → taps their OWN tile (needsVPC === true)
 *     → handleProfilePress pushed /(auth)/direct-notice with NO PIN check
 *     → two ungated link-outs + a checkbox the child ticks themselves
 *     → /(auth)/vpc-verification → presentPaymentSheet()
 *
 * Three taps from kid mode to a live Stripe card / Apple Pay sheet.
 *
 * That was first fixed with a MasterPinGate in front of the entry point. This
 * suite used to test that gate. The $0.50 VPC flow has since been retired
 * outright, which closes the chain more strongly than any gate could: there is
 * no consent tile, no branch, no verification screen, and no client call.
 *
 * Retargeted rather than deleted — the risk now is regression by
 * reintroduction, so every link in the old chain gets an assertion that it
 * stays absent. Where a gate assertion still means something (proof lifetime),
 * it is kept.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: mockReplace }),
  useLocalSearchParams: () => ({}),
  Href: {},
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

import ProfileSelect from '../../app/profile-select';
import DirectNotice from '../../app/(auth)/direct-notice';
import * as complianceService from '../../src/services/compliance';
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

// The exact profile shape the old needsVPC() returned true for: under 13, no
// COPPA verification. It must now be an entirely ordinary tile.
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

beforeEach(() => {
  jest.clearAllMocks();
  clearParentalGateProof();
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

describe('GAP-1 link 1 — the consent tile state no longer exists', () => {
  it('an unverified under-13 tile renders no consent affordance', () => {
    render(<ProfileSelect />);

    expect(screen.getByText('Emma')).toBeTruthy();
    expect(screen.queryByText('Tap to verify')).toBeNull();
    expect(screen.queryByLabelText('Needs parental consent verification')).toBeNull();
  });

  it('tapping that tile never routes toward the notice or a verification screen', () => {
    render(<ProfileSelect />);

    fireEvent.press(screen.getByText('Emma'));

    const routed = [...mockPush.mock.calls, ...mockReplace.mock.calls].flat().join(' ');
    expect(routed).not.toContain('direct-notice');
    expect(routed).not.toContain('vpc-verification');
  });

  it('no "Parents only" consent gate is rendered at all', () => {
    render(<ProfileSelect />);
    expect(screen.queryByText('Parents only')).toBeNull();
  });
});

describe('GAP-1 link 2 — the notice is read-only', () => {
  it('collects nothing: no checkboxes and no continue-to-payment button', () => {
    render(<DirectNotice />);

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText('Continue to verification')).toBeNull();
  });

  it('shows no charge copy — there is no per-child charge to describe', () => {
    render(<DirectNotice />);
    expect(screen.queryByText(/\$0\.50/)).toBeNull();
  });

  it('still renders the disclosure itself — removal must not gut the notice', () => {
    render(<DirectNotice />);

    expect(screen.getByText('Parent Notice Required')).toBeTruthy();
    expect(screen.getByText('What we collect')).toBeTruthy();
    expect(screen.getByText('How we use it')).toBeTruthy();
    expect(screen.getByText('Third parties that process this data')).toBeTruthy();
    expect(screen.getByText('Your rights as parent')).toBeTruthy();
    expect(screen.getByText('Read the full Privacy Policy →')).toBeTruthy();
    expect(screen.getByText('Read the full Terms of Service →')).toBeTruthy();
  });

  it('carries no child PII — it is shown before any child profile exists', () => {
    render(<DirectNotice />);
    expect(screen.queryByText(/Emma/)).toBeNull();
  });
});

describe('GAP-1 link 3 — the payment surface and its client calls are gone', () => {
  it('the vpc-verification route module no longer exists', () => {
    expect(() => require('../../app/(auth)/vpc-verification')).toThrow();
  });

  it('the vpc-complete route module no longer exists', () => {
    expect(() => require('../../app/(auth)/vpc-complete')).toThrow();
  });

  it('the compliance client exposes no VPC calls', () => {
    expect(complianceService).not.toHaveProperty('initiateVPC');
    expect(complianceService).not.toHaveProperty('initiateVPCCheckout');
    expect(complianceService).not.toHaveProperty('confirmVPC');
  });

  it('parent data rights survive on the same client — this was a removal, not a rewrite', () => {
    expect(complianceService).toHaveProperty('withdrawConsent');
    expect(complianceService).toHaveProperty('deleteAccount');
    expect(complianceService).toHaveProperty('deleteProfileData');
  });
});

describe('proof lifetime — still cleared when a profile session begins', () => {
  it('no proof is standing on a fresh profile-select render', () => {
    render(<ProfileSelect />);
    expect(hasParentalGateProof()).toBe(false);
  });
});
