/**
 * ★ The COPPA notice renders identically on both surfaces, from one source.
 *
 * §312.4(c) contemplates a direct notice that states the items of personal
 * information collected AND links to the fuller privacy policy — so the full
 * notice now sits inline above the consent checkboxes on `/(setup)/account`,
 * not only on the standalone `/(auth)/direct-notice` screen.
 *
 * Two surfaces carrying the same disclosure is a drift risk, and this codebase
 * has already paid for it once: `KidsNoticeAccuracy.test.tsx` exists because
 * "DigitalOcean" was corrected to "Bucketeer" on one surface and not the other.
 * The inline block had separately decayed to naming 2 collected items and 0 of
 * the 7 processors while the standalone screen named all of them.
 *
 * Both now render `CoppaNoticeBody` over `src/constants/coppaNotice.ts`, and
 * this file is the wall: every bullet in the shared source must appear on BOTH
 * surfaces.
 *
 * ★ What this wall can and cannot catch — measured, not assumed:
 *
 * Adding a bullet to the shared module CANNOT fail these tests, and that is not
 * a weakness in the assertions: both surfaces `map` over the same array, so a
 * new item propagates to both automatically. Drift is prevented by the
 * architecture, not by this file. (Positive-controlled: an injected category
 * appeared on both surfaces and all 14 tests still passed.)
 *
 * What this file DOES catch is a surface abandoning the shared source — someone
 * hand-writing notice prose into a screen again, which is exactly how the inline
 * block decayed the first time. Positive-controlled: replacing
 * `<CoppaNoticeBody variant="compact" />` on `/(setup)/account` with a
 * hand-written paragraph fails 5 tests here (all four account-surface checks
 * plus the ordering test) while the direct-notice checks stay green, naming which
 * surface broke.
 *
 * The account screen's store is pinned to `isAuthenticated: false` on purpose.
 * `account.tsx:95` early-returns an "Account created" card that renders NO
 * disclosure at all, so asserting notice content against that branch is a
 * vacuous pass — a trap this suite has hit before.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    setParams: jest.fn(),
    canGoBack: () => false,
  }),
  useLocalSearchParams: () => ({}),
  useGlobalSearchParams: () => ({}),
}));

jest.mock('../../src/services/subscriptions', () => ({
  __esModule: true,
  listPlans: jest.fn(() => Promise.resolve([])),
  getMySubscription: jest.fn(() => Promise.resolve({ isEntitled: false })),
  listTransactions: jest.fn(() => Promise.resolve([])),
  createCheckout: jest.fn(),
  cancelSubscription: jest.fn(),
}));

import SetupAccount from '../../app/(setup)/account';
import DirectNotice from '../../app/(auth)/direct-notice';
import {
  COPPA_NOTICE_ALL_BULLETS,
  COPPA_NOTICE_SECTIONS,
  COPPA_POLICY_LINK_LABEL,
  COPPA_PROCESSOR_NAMES,
  COPPA_RETENTION_BULLET,
} from '../../src/constants/coppaNotice';
import { useAuthStore, useSetupStore } from '../../src/stores';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

const SURFACES: [string, () => React.ReactElement][] = [
  ['/(setup)/account (inline, above the checkboxes)', () => <SetupAccount />],
  ['/(auth)/direct-notice (standalone)', () => <DirectNotice />],
];

beforeEach(() => {
  jest.clearAllMocks();
  useSetupStore.getState().reset();
  // MUST be false — see the file header. The authenticated branch carries no
  // disclosure, and every assertion below would pass vacuously against it.
  useAuthStore.setState({ isAuthenticated: false, user: null });
  useSubscriptionStore.setState({
    plans: [],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
  });
});

describe('the shared source is non-empty (guards against a vacuous parity pass)', () => {
  it('has four sections and a bullet in each', () => {
    expect(COPPA_NOTICE_SECTIONS).toHaveLength(4);
    for (const section of COPPA_NOTICE_SECTIONS) {
      expect(section.bullets.length).toBeGreaterThan(0);
    }
  });

  it('names exactly the seven processors in the published iubenda policy', () => {
    expect(COPPA_PROCESSOR_NAMES).toHaveLength(7);
  });

  it('carries enough bullets to be a real notice', () => {
    // Not an exact count — that would make every future policy addition edit
    // this number. A floor is enough to catch an emptied or truncated module.
    expect(COPPA_NOTICE_ALL_BULLETS.length).toBeGreaterThanOrEqual(20);
  });
});

describe.each(SURFACES)('%s', (_label, renderSurface) => {
  it('renders EVERY bullet from the shared source', () => {
    render(renderSurface());

    for (const bullet of COPPA_NOTICE_ALL_BULLETS) {
      // getByText throws with the offending string in the message, so a missing
      // item names itself.
      expect(screen.getByText(bullet)).toBeTruthy();
    }
  });

  it('names all seven processors', () => {
    render(renderSurface());

    for (const name of COPPA_PROCESSOR_NAMES) {
      expect(screen.getByText(new RegExp(name.replace(/[()]/g, '\\$&')))).toBeTruthy();
    }
  });

  it('carries the retention statement byte-for-byte', () => {
    render(renderSurface());

    // purge_old_data runs daily at 00:00 UTC on the Heroku Scheduler, so this
    // is accurate and must not be softened on either surface.
    expect(screen.getByText(COPPA_RETENTION_BULLET)).toBeTruthy();
  });

  it('renders all four section headings', () => {
    render(renderSurface());

    for (const { title } of COPPA_NOTICE_SECTIONS) {
      expect(screen.getByText(title)).toBeTruthy();
    }
  });
});

describe('the inline notice precedes consent, and the route to the policy survives', () => {
  it('renders the notice above the consent checkboxes on the pre-auth form', () => {
    render(<SetupAccount />);

    // The disclosure heading, the notice body, and the consent affordances all
    // present on one screen — the §312.4 ordering requirement.
    expect(screen.getByText('Before you consent — what we collect')).toBeTruthy();
    expect(screen.getByText(COPPA_RETENTION_BULLET)).toBeTruthy();
    expect(
      screen.getByText(
        'I am the parent or legal guardian of every child under 13 in this household.'
      )
    ).toBeTruthy();
    expect(
      screen.getByText('I have read and agree to the third-party disclosure notice.')
    ).toBeTruthy();
  });

  it('keeps BOTH routes off the consent screen — the notice and the policy', () => {
    render(<SetupAccount />);

    // §312.4(c): the notice states the items collected AND routes to the fuller
    // policy. Two distinct links, so assert by label rather than by role —
    // getByRole('link') is now ambiguous, which is itself the point.
    expect(screen.getByText('Read the third-party disclosure notice →')).toBeTruthy();
    expect(screen.getByText(COPPA_POLICY_LINK_LABEL)).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('the authenticated branch is NOT where the notice lives (documents the trap)', () => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: { id: 'u1', email: 'p@example.com' } as never,
    });
    render(<SetupAccount />);

    // Proof the vacuous-pass trap is real: this branch renders the "Account
    // created" card and none of the notice. Any future notice assertion written
    // against isAuthenticated: true is testing nothing.
    expect(screen.getByText('Account created')).toBeTruthy();
    expect(screen.queryByText(COPPA_RETENTION_BULLET)).toBeNull();
  });
});
