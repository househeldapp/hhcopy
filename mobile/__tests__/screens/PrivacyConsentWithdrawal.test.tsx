/**
 * Bryson #4 — Settings → Privacy screen + consent withdrawal.
 *
 * Criterion 1: the screen shows per-child consent status/date/method (and
 * third-party disclosure state); admin gating comes from living inside the
 * (admin) group, which is covered by the layout's own gate.
 * Criterion 2: Withdraw → destructive confirm → calls the withdraw-consent
 * endpoint (the real deletion path) and refreshes; failure surfaces and
 * removes nothing locally.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack, replace: jest.fn() }),
}));
jest.mock('../../src/services/compliance', () => ({
  __esModule: true,
  withdrawConsent: jest.fn(),
}));
jest.mock('../../src/stores/profileRefresh', () => ({
  __esModule: true,
  refreshProfilesFromServer: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../src/utils/apiErrorAlert', () => ({
  __esModule: true,
  apiErrorAlert: jest.fn(),
  showAlert: jest.fn(),
}));

import PrivacySettings from '../../app/(admin)/privacy';
import { withdrawConsent } from '../../src/services/compliance';
import { refreshProfilesFromServer } from '../../src/stores/profileRefresh';
import { apiErrorAlert } from '../../src/utils/apiErrorAlert';
import { useProfileStore } from '../../src/stores';
import type { Profile } from '../../src/types';

const mockedWithdraw = withdrawConsent as jest.Mock;

const mkProfile = (over: Partial<Profile>): Profile =>
  ({
    id: 'p1',
    name: 'Emma',
    role: 'member',
    avatarUrl: null,
    avatarColor: null,
    dateOfBirth: '2018-06-01',
    totalXp: 0,
    currentLevel: 1,
    pointsBalance: 0,
    earnedToday: 0,
    isActive: true,
    coppaConsentGiven: true,
    coppaConsentDate: '2026-06-01T12:00:00Z',
    coppaVerificationMethod: 'stripe_charge',
    consentThirdPartyDisclosure: false,
    notificationsEnabled: true,
    pin: null,
    hasPinSet: false,
    ...over,
  }) as Profile;

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({
    profiles: [
      mkProfile({ id: 'a1', name: 'Dad', role: 'admin' }),
      mkProfile({ id: 'k1', name: 'Emma' }),
      mkProfile({
        id: 'k2',
        name: 'Noah',
        coppaConsentGiven: false,
        coppaConsentDate: null,
        coppaVerificationMethod: 'none',
        consentThirdPartyDisclosure: true,
      }),
    ],
    activeProfile: null,
    household: null,
  });
});

describe('PrivacySettings — criterion 1 (per-child consent status)', () => {
  it('lists children only, with consent status, date, and method', () => {
    render(<PrivacySettings />);
    expect(screen.getByText('Emma')).toBeTruthy();
    expect(screen.getByText('Noah')).toBeTruthy();
    expect(screen.queryByText('Dad')).toBeNull(); // parents have no consent row
    expect(screen.getByText('Consent on file · June 1, 2026 · Card verification')).toBeTruthy();
    expect(screen.getByText('No consent on file')).toBeTruthy();
  });

  it('shows the third-party-disclosure state per child', () => {
    render(<PrivacySettings />);
    expect(screen.getByText('Third-party sharing: Not consented')).toBeTruthy();
    expect(screen.getByText('Third-party sharing: Consented')).toBeTruthy();
  });
});

describe('PrivacySettings — criterion 2 (withdraw → real deletion path)', () => {
  it('withdraw confirm calls the endpoint then the symmetric refresh', async () => {
    mockedWithdraw.mockResolvedValue({ id: 'req1', status: 'completed' });
    render(<PrivacySettings />);

    fireEvent.press(screen.getByLabelText('Withdraw consent for Emma'));
    // Destructive confirm restates the deletion that actually happens.
    expect(
      screen.getByText(/permanently removes their profile and all of their data/)
    ).toBeTruthy();
    fireEvent.press(screen.getByText('Withdraw & Delete'));

    await waitFor(() => expect(mockedWithdraw).toHaveBeenCalledWith('k1'));
    await waitFor(() => expect(refreshProfilesFromServer).toHaveBeenCalled());
    expect(apiErrorAlert).not.toHaveBeenCalled();
  });

  it('failure surfaces an error and does not refresh (child stays)', async () => {
    mockedWithdraw.mockRejectedValue(new Error('server refused'));
    render(<PrivacySettings />);

    fireEvent.press(screen.getByLabelText('Withdraw consent for Emma'));
    fireEvent.press(screen.getByText('Withdraw & Delete'));

    await waitFor(() => expect(apiErrorAlert).toHaveBeenCalled());
    expect(refreshProfilesFromServer).not.toHaveBeenCalled();
    // Row still present — nothing removed locally.
    expect(screen.getByText('Emma')).toBeTruthy();
  });

  it('cancel closes the dialog without calling the endpoint', () => {
    render(<PrivacySettings />);
    fireEvent.press(screen.getByLabelText('Withdraw consent for Emma'));
    fireEvent.press(screen.getByText('Cancel'));
    expect(mockedWithdraw).not.toHaveBeenCalled();
  });
});
