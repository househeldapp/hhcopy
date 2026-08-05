/**
 * Security regression — the production login screen must not ship the demo
 * quick-login block. It previously carried a hardcoded DEMO_PASSWORD, five
 * tappable demo-profile avatars, and a "Reset Demo Data" button. None of that
 * may return to a kids' app shipping to the App Store.
 *
 * Also pins the normal email/password sign-in path, which the removal must
 * leave untouched.
 */
import * as fs from 'fs';
import * as path from 'path';

import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

import Login from '../../app/(auth)/login';
import { useProfileStore } from '../../src/stores';

const mockLogin = jest.fn();

jest.mock('../../src/stores', () => ({
  useAuthStore: (selector: (s: { login: unknown }) => unknown) => selector({ login: mockLogin }),
  useProfileStore: { getState: jest.fn() },
}));

jest.mock('../../src/utils/onboardingGate', () => ({
  nextRouteAfterAuth: () => ({ href: '/(app)', shouldStampCompletion: false }),
}));

describe('Login screen — demo affordance removed', () => {
  beforeEach(() => {
    mockLogin.mockReset().mockResolvedValue(undefined);
    (useProfileStore.getState as jest.Mock).mockReturnValue({ household: null, profiles: [] });
  });

  it('renders no demo divider, no demo profile buttons, and no reset button', () => {
    render(<Login />);

    expect(screen.queryByText(/quick demo login/i)).toBeNull();
    expect(screen.queryByText(/Reset Demo Data/i)).toBeNull();
    for (const name of ['Mom', 'Dad', 'Emma', 'Jack', 'Lily']) {
      expect(screen.queryByLabelText(`Log in as ${name}`)).toBeNull();
    }
  });

  it('still renders the normal email/password form and signs in with typed credentials', async () => {
    render(<Login />);

    fireEvent.changeText(screen.getByPlaceholderText('your@email.com'), 'parent@example.com');
    fireEvent.changeText(screen.getByPlaceholderText('Enter your password'), 'correct horse');
    fireEvent.press(screen.getByText('Log In'));

    await waitFor(() =>
      expect(mockLogin).toHaveBeenCalledWith('parent@example.com', 'correct horse')
    );
  });
});

/**
 * Static wall — the credentials must not come back anywhere in the shipped
 * source, not just on the login screen. A hardcoded password survives into
 * the Hermes bundle verbatim, so the only safe state is "not in the tree".
 */
describe('Demo credentials — static source scan', () => {
  const ROOT = path.resolve(__dirname, '../..');
  const SCAN_DIRS = ['app', 'src'];
  const FORBIDDEN = [/demoPassword/i, /@demo\.household/i];

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
    });

  it('has no hardcoded demo password or demo-household email under app/ or src/', () => {
    const offenders: string[] = [];
    for (const dir of SCAN_DIRS) {
      for (const file of walk(path.join(ROOT, dir))) {
        const source = fs.readFileSync(file, 'utf8');
        for (const pattern of FORBIDDEN) {
          if (pattern.test(source)) offenders.push(`${path.relative(ROOT, file)} — ${pattern}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
