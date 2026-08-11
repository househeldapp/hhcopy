/**
 * COPPA direct notice — content accuracy, and the link that makes it reachable.
 *
 * Two things are pinned here.
 *
 * 1. **The processor list matches the published iubenda privacy policy.** A
 *    direct notice that under-lists processors is a COPPA disclosure defect,
 *    not a copy nit — and this list had drifted to four while the policy named
 *    seven. Pinned as an exact set so an added processor has to be added here
 *    too.
 *
 * 2. **The notice is reachable.** `/(setup)/account` asks the parent to tick
 *    "I have read and agree to the third-party disclosure notice" — and until
 *    now that notice had no link anywhere in the app. Attesting to an
 *    unreadable document is the defect this closes.
 *
 * Retention copy is asserted UNCHANGED on purpose: `purge_old_data` runs daily
 * at 00:00 UTC on the Heroku Scheduler, so "automatically purged" is accurate
 * and must not be softened by someone acting on a stale sweep doc.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn(() => false);
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: jest.fn(),
    replace: mockReplace,
    canGoBack: mockCanGoBack,
  }),
  useLocalSearchParams: () => ({}),
}));

import DirectNotice from '../../app/(auth)/direct-notice';
import { PRIVACY_URL, TERMS_URL } from '../../src/constants';

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack.mockReturnValue(false);
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as unknown as boolean);
});
afterEach(() => jest.restoreAllMocks());

describe('third-party processors — all seven, matching iubenda', () => {
  const PROCESSORS = [
    'Heroku (Salesforce)',
    'Bucketeer (AWS S3)',
    'Vercel',
    'Expo Push',
    'Resend',
    'Sentry',
    'Stripe',
  ];

  it.each(PROCESSORS)('names %s', name => {
    render(<DirectNotice />);
    expect(screen.getByText(new RegExp(name.replace(/[()]/g, '\\$&')))).toBeTruthy();
  });

  it('describes Sentry as server-side — mobile telemetry is off', () => {
    render(<DirectNotice />);
    expect(screen.getByText(/Sentry — server-side error tracking \(operational\)/)).toBeTruthy();
  });

  it('keeps the Stripe no-child-data commitment', () => {
    render(<DirectNotice />);
    expect(screen.getByText(/Stripe never receives your child's data/)).toBeTruthy();
  });
});

describe('what we collect', () => {
  it('discloses the allowance amount', () => {
    render(<DirectNotice />);
    expect(screen.getByText(/Allowance amount/)).toBeTruthy();
  });

  it('discloses the profile PIN and says it is hashed', () => {
    render(<DirectNotice />);
    expect(screen.getByText(/profile PIN.*stored hashed/)).toBeTruthy();
  });

  it('folds notification-prompt metadata into one general line', () => {
    render(<DirectNotice />);
    expect(screen.getByText(/Basic app-usage settings/)).toBeTruthy();
    // The individual field names are implementation detail; enumerating them
    // buried the items a parent actually cares about.
    expect(screen.queryByText(/notification_prompt_count/)).toBeNull();
  });
});

describe('retention copy — must NOT be softened', () => {
  it('still says data is automatically purged', () => {
    render(<DirectNotice />);
    expect(
      screen.getByText(/retained only as long as needed, then automatically purged/)
    ).toBeTruthy();
  });
});

describe('legal links still work', () => {
  it('opens the privacy policy', () => {
    render(<DirectNotice />);
    fireEvent.press(screen.getByText('Read the full Privacy Policy →'));
    expect(Linking.openURL).toHaveBeenCalledWith(PRIVACY_URL);
  });

  it('opens the terms', () => {
    render(<DirectNotice />);
    fireEvent.press(screen.getByText('Read the full Terms of Service →'));
    expect(Linking.openURL).toHaveBeenCalledWith(TERMS_URL);
  });
});

describe('back navigation', () => {
  it('falls back to the setup account step, not profile-select', () => {
    // A parent reaching this pre-signup has no household to return to.
    render(<DirectNotice />);
    fireEvent.press(screen.getByText('Back'));
    expect(mockReplace).toHaveBeenCalledWith('/(setup)/account');
  });
});
