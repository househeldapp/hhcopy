/**
 * A locked-out parent's only route back in. The password reset flow has been
 * live on the backend for months (four Django routes under /accounts/), but
 * nothing in the app ever linked to it — so the practical recovery options
 * were "guess the URL" or "email support". That is also a COPPA-rights
 * problem: a parent who cannot sign in cannot export or delete their child's
 * data, or cancel a subscription they are still being billed for.
 *
 * These tests pin the affordance itself and the exact URL, because both are
 * easy to break silently: an apex-form URL 404s (only www is a Heroku custom
 * domain) and a dropped trailing slash costs a redirect hop.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import Login from '../../app/(auth)/login';
import { PASSWORD_RESET_URL_FOR_BUILD } from '../../src/utils/passwordResetUrl';
import { useProfileStore } from '../../src/stores';

const mockLogin = jest.fn();

jest.mock('../../src/stores', () => ({
  useAuthStore: (selector: (s: { login: unknown }) => unknown) => selector({ login: mockLogin }),
  useProfileStore: { getState: jest.fn() },
}));

jest.mock('../../src/utils/onboardingGate', () => ({
  nextRouteAfterAuth: () => ({ href: '/(app)', shouldStampCompletion: false }),
}));

describe('Login screen — forgot password affordance', () => {
  beforeEach(() => {
    mockLogin.mockReset().mockResolvedValue(undefined);
    (useProfileStore.getState as jest.Mock).mockReturnValue({ household: null, profiles: [] });
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true as unknown as boolean);
  });
  afterEach(() => jest.restoreAllMocks());

  it('renders a "Forgot password?" link', () => {
    render(<Login />);
    expect(screen.getByText('Forgot password?')).toBeTruthy();
  });

  it('opens the password reset URL when pressed', () => {
    render(<Login />);
    fireEvent.press(screen.getByText('Forgot password?'));
    expect(Linking.openURL).toHaveBeenCalledWith(PASSWORD_RESET_URL_FOR_BUILD);
  });

  // The URL's www + trailing-slash shape is pinned in
  // __tests__/constants/legalUrls.test.ts, next to the other site URLs.

  it('exposes the link as a link role, not a bare pressable', () => {
    render(<Login />);
    const link = screen.getByText('Forgot password?');
    expect(link).toBeTruthy();
    expect(screen.getByRole('link')).toBeTruthy();
  });

  it('leaves the normal sign-in path working', async () => {
    render(<Login />);
    fireEvent.changeText(screen.getByPlaceholderText('your@email.com'), 'parent@example.com');
    fireEvent.changeText(screen.getByPlaceholderText('Enter your password'), 'correct horse');
    fireEvent.press(screen.getByText('Log In'));
    await waitFor(() =>
      expect(mockLogin).toHaveBeenCalledWith('parent@example.com', 'correct horse')
    );
  });
});
