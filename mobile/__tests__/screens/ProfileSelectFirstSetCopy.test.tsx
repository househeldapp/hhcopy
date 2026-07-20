/**
 * Criterion 6 (FORCED_PIN_TOKEN_GAP fix) — the forced-PIN save failure copy
 * is honest about where it failed: a server rejection (e.g. the admin-403
 * that trapped pinless admins) must NOT tell the user to "check your
 * connection"; that copy is reserved for requests that never got a response.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('../../src/services/push', () => ({
  __esModule: true,
  shouldShowNotificationPrompt: () => false,
}));
jest.mock('../../src/services/api', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/services/api'),
  getRefreshToken: jest.fn().mockResolvedValue('still-stored-refresh-token'),
}));

import ProfileSelect from '../../app/profile-select';
import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Profile } from '../../src/types';

const pinlessAdmin = {
  id: 'admin-1',
  name: 'Mom',
  role: 'admin',
  pin: null,
  hasPinSet: false,
  avatarUrl: null,
  avatarColor: '#B39CD0',
  currentLevel: 1,
  pointsBalance: 0,
  totalXp: 0,
} as unknown as Profile;

const mockSetProfilePin = jest.fn();

function enterPin(digits: string) {
  for (const d of digits) {
    fireEvent.press(screen.getByText(d));
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ isAuthenticated: false, loading: false, user: null });
  useProfileStore.setState({
    profiles: [pinlessAdmin],
    activeProfile: null,
    household: { id: 'h1', name: 'Smith Family' } as never,
    setProfilePin: mockSetProfilePin,
  });
});

describe('forced-PIN save failure copy (criterion 6)', () => {
  it('an auth failure (403 response) shows the server-rejection copy, NOT "check your connection"', async () => {
    mockSetProfilePin.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 403'), {
        response: { status: 403, data: { code: 'admin_token_required' } },
      })
    );
    render(<ProfileSelect />);

    fireEvent.press(screen.getByText('Mom'));
    enterPin('1234');
    await screen.findByText('Confirm Your Personal PIN');
    enterPin('1234');

    await screen.findByText(
      'Could not save the new PIN. Please try again, or sign out and back in.'
    );
    expect(
      screen.queryByText('Could not save the new PIN. Check your connection and try again.')
    ).toBeNull();
  });

  it('a true network failure (no response) still shows the connection copy', async () => {
    mockSetProfilePin.mockRejectedValue(
      Object.assign(new Error('Network Error'), { isAxiosError: true })
    );
    render(<ProfileSelect />);

    fireEvent.press(screen.getByText('Mom'));
    enterPin('1234');
    await screen.findByText('Confirm Your Personal PIN');
    enterPin('1234');

    await screen.findByText('Could not save the new PIN. Check your connection and try again.');
  });
});
