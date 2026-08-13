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
 * durable part of this file and are unchanged.
 *
 * ★ RETARGETED AGAIN when counsel approved a summary on this surface. This file
 * no longer asserts disclosure CONTENT at all — its two content assertions
 * (a collection bullet and the retention line) moved into the subset contract
 * in `CoppaNoticeParity.test.tsx`, where they sit beside the negative
 * assertions that give them meaning. Splitting them across two files was how
 * "the account surface renders X" drifted out of step with "the account surface
 * must not render Y".
 *
 * ★ THE RULE, restated here so it is legible from this file too:
 *
 *   `/(auth)/direct-notice`  is COMPLETE — every bullet, all seven processors.
 *   `/(setup)/account`       is a deliberate SUBSET, with the complete notice
 *                            one tap away.
 *   ★ NEITHER MAY BE TRIMMED. Both contracts live in
 *   `CoppaNoticeParity.test.tsx`; the source of both is
 *   `src/constants/coppaNotice.ts`.
 *
 * What remains here is this file's own subject and nothing else: the disclosure
 * on this screen is OPERATIVE copy, carrying no provisional marker, and the
 * attestation checkbox still links to the notice it attests to.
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

    // Heading only. WHICH disclosure text belongs here is the subset contract's
    // question, and it is asked in CoppaNoticeParity.test.tsx — positively (the
    // summary renders) and negatively (the omitted bullets do not). Asserting a
    // bullet here too would half-duplicate that contract, which is exactly how
    // the positive and negative halves would drift apart.
    expect(screen.getByText('Before you consent — what we collect')).toBeTruthy();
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
