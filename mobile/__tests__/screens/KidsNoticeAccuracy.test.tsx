/**
 * APPLE_KIDS_1_3 §B4 + §A GAP-3 — notice accuracy and parental-gate framing.
 *
 * B4: the COPPA direct notice named "DigitalOcean Spaces" as the photo store.
 * Production storage is Bucketeer (AWS S3) — backend config/settings/prod.py
 * uses S3Boto3Storage with BUCKETEER_AWS_* credentials, and the app has never
 * used DigitalOcean in prod. A reviewer cross-checking the in-app notice
 * against the published privacy policy would find a named vendor that doesn't
 * exist in the stack. The vendor appeared TWICE on that screen — the processor
 * list and the consent checkbox — and both had to move together.
 *
 * GAP-3: the master-PIN screen already stood in front of every purchase
 * surface, but its copy framed it as settings auth. It now names itself as a
 * parental gate, which is what the App Review note points at.
 */
import { render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ child_ids: 'kid-1', child_names: 'Emma' }),
  useGlobalSearchParams: () => ({}),
  Stack: Object.assign(() => null, { Screen: () => null }),
}));
jest.mock('../../src/services/adminToken', () => ({ getAdminToken: jest.fn(async () => null) }));
jest.mock('../../src/components/subscription/SubscriptionLapsedBanner', () => ({
  SubscriptionLapsedBanner: () => null,
}));

import DirectNotice from '../../app/(auth)/direct-notice';
import AdminLayout from '../../app/(admin)/_layout';
import { useProfileStore } from '../../src/stores';

describe('direct notice — third-party processor accuracy (§B4)', () => {
  it('names the real photo-storage vendor', () => {
    render(<DirectNotice />);
    expect(
      screen.getByText('Bucketeer (AWS S3) — stores chore proof photos (integral to the service).')
    ).toBeTruthy();
  });

  it('does not name DigitalOcean anywhere on the screen', () => {
    render(<DirectNotice />);
    expect(screen.queryAllByText(/DigitalOcean/)).toEqual([]);
  });

  it('no longer carries a second, hand-maintained processor list', () => {
    render(<DirectNotice />);
    // The consent checkbox used to re-enumerate the processors in prose, which
    // is exactly how the two lists drifted apart. The checkbox went with the
    // $0.50 VPC flow (the attestation is captured on /(setup)/account and
    // audited at signup-lite), leaving the Section as the single list.
    expect(screen.queryByText(/processed by Bucketeer/)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('still discloses the other processors', () => {
    render(<DirectNotice />);
    expect(screen.getByText(/^Expo Push —/)).toBeTruthy();
    expect(screen.getByText(/^Sentry —/)).toBeTruthy();
    expect(screen.getByText(/^Stripe —/)).toBeTruthy();
    // Added with the content audit; the full seven-processor set is pinned in
    // DirectNoticeDisclosure.test.tsx.
    expect(screen.getByText(/^Heroku \(Salesforce\) —/)).toBeTruthy();
    expect(screen.getByText(/^Vercel —/)).toBeTruthy();
    expect(screen.getByText(/^Resend —/)).toBeTruthy();
  });
});

describe('admin master-PIN screen — parental-gate framing (GAP-3)', () => {
  beforeEach(() => {
    useProfileStore.setState({ activeProfile: null });
  });

  it('names itself as a parents-only gate over payment settings', async () => {
    render(<AdminLayout />);
    expect(await screen.findByText('Enter Master PIN')).toBeTruthy();
    expect(
      screen.getByText('Parents only — this area contains subscription and payment settings.')
    ).toBeTruthy();
  });
});
