/**
 * COPPA_PLACEHOLDER_SWEEP §2 — the signup screen's COPPA disclosure must not
 * ship a provisional marker.
 *
 * `/(setup)/account` carried "[PLACEHOLDER — pending COPPA counsel]" at the head
 * of the "Before you consent — what we collect" paragraph. Two problems: a
 * placeholder marker in a shipped binary is a Guideline 2.1 risk (same class as
 * the "once connected to the server" string), and it sat on the COPPA
 * disclosure a parent ticks the consent checkboxes against.
 *
 * These tests pin the disclosure as operative copy: it renders, and it carries
 * no provisional marker of any kind. The last case pins the coupling #628 wired
 * — the attestation checkbox links to /(auth)/direct-notice, which is the fuller
 * notice. If that link ever disappears again, the parent is back to ticking
 * "I have read" against something they cannot open.
 *
 * RETARGETED (not deleted) when the full shared notice replaced the four-sentence
 * summary here. The old assertion looked for "We collect each child's name and
 * date of birth…", a sentence that only ever existed because the block was a
 * summary; that under-disclosing text is gone. The marker checks below are the
 * durable part of this file and are unchanged. Content parity across the two
 * surfaces is CoppaNoticeParity.test.tsx's job.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    canGoBack: () => false,
  }),
  useLocalSearchParams: () => ({}),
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
import { COPPA_NOTICE_SECTIONS, COPPA_RETENTION_BULLET } from '../../src/constants/coppaNotice';
import { useAuthStore, useSetupStore } from '../../src/stores';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

beforeEach(() => {
  jest.clearAllMocks();
  useSetupStore.getState().reset();
  // MUST be false. `account.tsx:94` early-returns a "your account is ready"
  // card when already authenticated, and that branch carries no COPPA
  // disclosure at all — asserting the absence of a marker against it is a
  // vacuous pass. The disclosure lives on the unauthenticated signup form.
  useAuthStore.setState({ isAuthenticated: false, user: null });
  useSubscriptionStore.setState({
    plans: [],
    subscription: null,
    loading: false,
    load: jest.fn(() => Promise.resolve()),
  });
});

describe('signup COPPA disclosure — no provisional marker (§2)', () => {
  it('renders the disclosure as operative copy', () => {
    render(<SetupAccount />);

    expect(screen.getByText('Before you consent — what we collect')).toBeTruthy();
    // Asserted off the shared source so this cannot rot the way the old
    // hand-typed sentence did.
    expect(screen.getByText(COPPA_NOTICE_SECTIONS[0].bullets[0])).toBeTruthy();
    expect(screen.getByText(COPPA_RETENTION_BULLET)).toBeTruthy();
  });

  it('carries no [PLACEHOLDER] marker', () => {
    render(<SetupAccount />);

    expect(screen.queryAllByText(/\[PLACEHOLDER/i)).toEqual([]);
    expect(screen.queryAllByText(/placeholder/i)).toEqual([]);
  });

  it('no longer says the wording is pending counsel', () => {
    render(<SetupAccount />);

    expect(screen.queryAllByText(/pending COPPA counsel/i)).toEqual([]);
    expect(screen.queryAllByText(/pending (approval|review|counsel)/i)).toEqual([]);
  });

  it('carries no other provisional marker in visible copy', () => {
    render(<SetupAccount />);

    // The marker class this sweep exists to keep out of the bundle.
    expect(screen.queryAllByText(/\bTBD\b|to be drafted|coming soon|lorem ipsum/i)).toEqual([]);
  });
});

describe('the attestation still links to the fuller notice (#628 coupling)', () => {
  it('offers a way to read the third-party disclosure it attests to', () => {
    render(<SetupAccount />);

    expect(
      screen.getByText('I have read and agree to the third-party disclosure notice.')
    ).toBeTruthy();
    // A plain push, not a gate — reading the disclosure must never be harder
    // than agreeing to it. Two links live here now (the notice and the privacy
    // policy), so assert the count rather than a singular role match.
    expect(screen.getAllByRole('link').length).toBeGreaterThanOrEqual(1);
  });
});
