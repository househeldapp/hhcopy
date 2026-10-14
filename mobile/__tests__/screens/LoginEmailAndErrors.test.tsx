/**
 * Login screen: email input hygiene + honest failure messages
 * (BRYSON_FIVE_REPORTS_RECON §3).
 *
 * Two defects met on this screen. The email field set
 * `keyboardType="email-address"` but not `autoCapitalize="none"` — iOS's email
 * keyboard suppresses capitals as a side effect, so native never hit the
 * server's case-sensitive lookup and desktop web, with no virtual keyboard,
 * did. And a blanket catch mapped every failure, including one wrapping the
 * post-login navigation, to 'Invalid email or password.'
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

import Login from '../../app/(auth)/login';
import { useProfileStore } from '../../src/stores';

const mockLogin = jest.fn();
const mockReplace = jest.fn();

jest.mock('../../src/stores', () => ({
  useAuthStore: (selector: (s: { login: unknown }) => unknown) => selector({ login: mockLogin }),
  useProfileStore: { getState: jest.fn() },
}));

const mockRootDispatch = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useNavigation: () => ({ getParent: () => ({ dispatch: mockRootDispatch }) }),
}));

jest.mock('../../src/utils/onboardingGate', () => ({
  nextRouteAfterAuth: jest.fn(() => ({ href: '/(app)', shouldStampCompletion: false })),
}));

const signIn = (email: string, password = 'hunter2hunter') => {
  fireEvent.changeText(screen.getByPlaceholderText('your@email.com'), email);
  fireEvent.changeText(screen.getByPlaceholderText('Enter your password'), password);
  fireEvent.press(screen.getByText('Log In'));
};

describe('Login screen — email field', () => {
  beforeEach(() => {
    mockLogin.mockReset().mockResolvedValue(undefined);
    mockReplace.mockReset();
    (useProfileStore.getState as jest.Mock).mockReturnValue({ household: null, profiles: [] });
  });

  it('disables autocapitalisation and autocorrect on the email field', () => {
    render(<Login />);
    const input = screen.getByPlaceholderText('your@email.com');
    // The whole web-only bug in one assertion.
    expect(input.props.autoCapitalize).toBe('none');
    expect(input.props.autoCorrect).toBe(false);
    expect(input.props.keyboardType).toBe('email-address');
  });

  it('sends the email lowercased and trimmed', async () => {
    render(<Login />);
    signIn('  Parent@Example.COM  ');
    await waitFor(() => expect(mockLogin).toHaveBeenCalled());
    expect(mockLogin).toHaveBeenCalledWith('parent@example.com', 'hunter2hunter');
  });
});

describe('Login screen — failure messages are honest', () => {
  beforeEach(() => {
    mockLogin.mockReset();
    mockReplace.mockReset();
    (useProfileStore.getState as jest.Mock).mockReturnValue({ household: null, profiles: [] });
  });

  it('reports a connection problem as a connection problem', async () => {
    mockLogin.mockRejectedValue(new Error('Network Error'));
    render(<Login />);
    signIn('parent@example.com');
    // Was: "Invalid email or password." — which sent people off resetting a
    // password that was never wrong.
    expect(await screen.findByText(/Can't reach HouseHeld/i)).toBeTruthy();
  });

  it('reports a rate-limit as a rate-limit', async () => {
    mockLogin.mockRejectedValue({ response: { status: 429 } });
    render(<Login />);
    signIn('parent@example.com');
    expect(await screen.findByText(/Too many sign-in attempts/i)).toBeTruthy();
  });

  it('still reports bad credentials as bad credentials', async () => {
    mockLogin.mockRejectedValue({ response: { status: 401 } });
    render(<Login />);
    signIn('parent@example.com');
    expect(await screen.findByText('Invalid email or password.')).toBeTruthy();
  });

  it('does not blame credentials when the post-login gate fails', async () => {
    // Authentication SUCCEEDED; the navigation afterwards threw. The old
    // blanket catch wrapped both and told the user their password was wrong.
    mockLogin.mockResolvedValue(undefined);
    const { nextRouteAfterAuth } = jest.requireMock('../../src/utils/onboardingGate');
    (nextRouteAfterAuth as jest.Mock).mockImplementationOnce(() => {
      throw new Error('gate exploded');
    });

    render(<Login />);
    signIn('parent@example.com');

    expect(await screen.findByText(/Signed in, but something went wrong/i)).toBeTruthy();
    expect(screen.queryByText('Invalid email or password.')).toBeNull();
  });
});

// Sweep S-32 (Android): after a login, hardware Back revealed the logged-out
// Welcome screen ("Get Started" then opened the new-household wizard). Landing
// on the profile picker now resets the root stack to the picker alone.
describe('Login screen — what is left behind', () => {
  beforeEach(() => {
    mockLogin.mockReset().mockResolvedValue(undefined);
    mockReplace.mockReset();
    mockRootDispatch.mockReset();
    (useProfileStore.getState as jest.Mock).mockReturnValue({ household: null, profiles: [] });
  });

  it('makes the profile picker the only screen, so Back cannot reach Welcome', async () => {
    const { nextRouteAfterAuth } = jest.requireMock('../../src/utils/onboardingGate');
    (nextRouteAfterAuth as jest.Mock).mockReturnValueOnce({
      href: '/profile-select',
      shouldStampCompletion: false,
    });
    render(<Login />);
    signIn('parent@example.com');
    await waitFor(() => expect(mockRootDispatch).toHaveBeenCalled());
    expect(mockRootDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'RESET',
        payload: expect.objectContaining({ index: 0, routes: [{ name: 'profile-select' }] }),
      })
    );
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('still resumes an unfinished setup with a plain replace', async () => {
    const { nextRouteAfterAuth } = jest.requireMock('../../src/utils/onboardingGate');
    (nextRouteAfterAuth as jest.Mock).mockReturnValueOnce({
      href: '/(setup)/payment',
      shouldStampCompletion: false,
    });
    render(<Login />);
    signIn('parent@example.com');
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/(setup)/payment'));
    expect(mockRootDispatch).not.toHaveBeenCalled();
  });
});
