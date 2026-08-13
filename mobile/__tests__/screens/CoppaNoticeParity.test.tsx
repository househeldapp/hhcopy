/**
 * ★ THE RULE THIS FILE ENFORCES — two surfaces, two DIFFERENT contracts:
 *
 *   `/(auth)/direct-notice`  is COMPLETE. Every bullet in the shared source,
 *                            all seven processors, the retention line.
 *   `/(setup)/account`       is a deliberate SUBSET (`COPPA_SUMMARY_BULLETS`),
 *                            with the complete notice one tap away.
 *
 *   ★ NEITHER MAY BE TRIMMED. Complete does not mean "currently has a lot";
 *   subset does not mean "whatever fits". Both are floors, and both are
 *   asserted below. The same rule is written at the head of
 *   `SetupAccountCoppaNotice.test.tsx` and `src/constants/coppaNotice.ts`.
 *
 * This file used to assert the two surfaces were IDENTICAL, because they were:
 * the full notice rendered inline above the consent checkboxes. Counsel has
 * since approved a summary there, paired with a one-tap route to the complete
 * notice, on the position that the summary is defensible only BECAUSE that
 * route exists. So the account surface moved to its own contract below rather
 * than being dropped from the wall — a surface with no contract is how the
 * inline block decayed to 2 of 9 collected items in the first place.
 *
 * ★ The account contract has a NEGATIVE half, and that is its point. Counsel's
 * position comes with a revert path — if App Review objects, we go back to the
 * full text — and a revert is a decision, not a drive-by. Asserting that the
 * omitted bullets do NOT render means restoring them fails loudly here instead
 * of silently undoing an approved legal decision. If you are here because that
 * assertion failed: you are reverting counsel's summary. That may well be
 * right, but do it deliberately and update this file's intent, don't delete the
 * assertion.
 *
 * Drift is the older risk and it is still live: `KidsNoticeAccuracy.test.tsx`
 * exists because "DigitalOcean" was corrected to "Bucketeer" on one surface and
 * not the other. Both surfaces still render from `src/constants/coppaNotice.ts`
 * — the summary is a SELECTION of the same strings, not a re-typing of them.
 *
 * ★ What this wall can and cannot catch — measured, not assumed:
 *
 * Adding a bullet to a section both surfaces render CANNOT fail these tests,
 * and that is not a weakness in the assertions: the surfaces `map` over the
 * shared arrays, so a new item propagates automatically. Drift is prevented by
 * the architecture, not by this file. (Positive-controlled before the split: an
 * injected category appeared on both surfaces and all 14 tests still passed.)
 *
 * What this file DOES catch is a surface abandoning the shared source — someone
 * hand-writing notice prose into a screen again — and now also a surface
 * silently changing which contract it is under.
 *
 * The account screen's store is pinned to `isAuthenticated: false` on purpose.
 * `account.tsx` early-returns an "Account created" card that renders NO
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
  COPPA_NOTICE_INTRO,
  COPPA_NOTICE_SECTIONS,
  COPPA_POLICY_LINK_LABEL,
  COPPA_PROCESSOR_NAMES,
  COPPA_RETENTION_BULLET,
  COPPA_SUMMARY_BULLETS,
  COPPA_SUMMARY_OMITTED_BULLETS,
} from '../../src/constants/coppaNotice';
import { useAuthStore, useSetupStore } from '../../src/stores';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';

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

  it('the summary is a strict, non-empty subset of the full notice', () => {
    // Both halves matter. A summary that grew to equal the full notice makes
    // the negative assertions below vacuous; a summary that is not a subset
    // means someone hand-typed a string into it, which is the one thing
    // `coppaNotice.ts` forbids.
    expect(COPPA_SUMMARY_BULLETS.length).toBeGreaterThan(0);
    expect(COPPA_SUMMARY_OMITTED_BULLETS.length).toBeGreaterThan(0);
    for (const bullet of COPPA_SUMMARY_BULLETS) {
      expect(COPPA_NOTICE_ALL_BULLETS).toContain(bullet);
    }
  });
});

describe('/(auth)/direct-notice — the COMPLETE contract (may never be trimmed)', () => {
  it('renders EVERY bullet from the shared source', () => {
    render(<DirectNotice />);

    for (const bullet of COPPA_NOTICE_ALL_BULLETS) {
      // getByText throws with the offending string in the message, so a missing
      // item names itself.
      expect(screen.getByText(bullet)).toBeTruthy();
    }
  });

  it('names all seven processors', () => {
    render(<DirectNotice />);

    for (const name of COPPA_PROCESSOR_NAMES) {
      expect(screen.getByText(new RegExp(name.replace(/[()]/g, '\\$&')))).toBeTruthy();
    }
  });

  it('carries the retention statement byte-for-byte', () => {
    render(<DirectNotice />);

    // purge_old_data runs daily at 00:00 UTC on the Heroku Scheduler, so this
    // is accurate and must not be softened.
    expect(screen.getByText(COPPA_RETENTION_BULLET)).toBeTruthy();
  });

  it('renders all four section headings', () => {
    render(<DirectNotice />);

    for (const { title } of COPPA_NOTICE_SECTIONS) {
      expect(screen.getByText(title)).toBeTruthy();
    }
  });
});

describe('/(setup)/account — the SUBSET contract (deliberate; may never be trimmed)', () => {
  /**
   * ★ INTENT, stated so nobody has to infer it from the assertions:
   *
   * This surface carries a counsel-approved SUMMARY, not the full notice. The
   * positive assertions are the floor counsel approved; the negative assertion
   * is the ceiling. Both are deliberate. Neither is an oversight to be tidied
   * up by making this block match the direct-notice block above.
   */

  it('carries the counsel-approved summary — every bullet in the subset', () => {
    render(<SetupAccount />);

    expect(screen.getByText(COPPA_NOTICE_INTRO)).toBeTruthy();
    for (const bullet of COPPA_SUMMARY_BULLETS) {
      expect(screen.getByText(bullet)).toBeTruthy();
    }
  });

  it('names more than name-and-date-of-birth — the whole collection enumeration', () => {
    render(<SetupAccount />);

    // The specific decay this summary was scoped to avoid: the previous
    // four-sentence version named 2 of the collected items. §312.4(c)'s core
    // requirement is the enumeration, so it is present in full even here.
    for (const bullet of COPPA_NOTICE_SECTIONS[0].bullets) {
      expect(screen.getByText(bullet)).toBeTruthy();
    }
    expect(screen.getByText(COPPA_RETENTION_BULLET)).toBeTruthy();
  });

  it('★ does NOT carry the full bullet set — reverting to full text fails here', () => {
    render(<SetupAccount />);

    // The negative half of the contract. If this fails, someone restored the
    // full inline notice — which undoes an approved legal decision. That may be
    // the right call (it is the agreed revert path if App Review objects), but
    // it is a decision: update this block's intent, do not delete the check.
    for (const bullet of COPPA_SUMMARY_OMITTED_BULLETS) {
      expect(screen.queryByText(bullet)).toBeNull();
    }
  });

  it('★ does NOT name the processors — those live on the full notice', () => {
    render(<SetupAccount />);

    // Stated separately from the bullet check above because the processors are
    // the largest and most quotable thing the summary omits, and the omission
    // is precisely what makes the one-tap route load-bearing.
    for (const name of COPPA_PROCESSOR_NAMES) {
      expect(screen.queryByText(new RegExp(name.replace(/[()]/g, '\\$&')))).toBeNull();
    }
  });

  it('★ keeps BOTH routes to the fuller text — the summary rests on them', () => {
    render(<SetupAccount />);

    // Load-bearing, not decorative. Counsel approved the summary on the
    // position that the complete notice is one tap away; without these links
    // the subset above stops being defensible. §312.4(c) separately wants the
    // route to the policy. Two distinct links, so assert by label — plain
    // getByRole('link') is ambiguous, which is itself the point.
    expect(screen.getByText('Read the third-party disclosure notice →')).toBeTruthy();
    expect(screen.getByText(COPPA_POLICY_LINK_LABEL)).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('the summary precedes consent on the same screen (§312.4 ordering)', () => {
    render(<SetupAccount />);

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

  it('the authenticated branch is NOT where the notice lives (documents the trap)', () => {
    useAuthStore.setState({
      isAuthenticated: true,
      user: { id: 'u1', email: 'p@example.com' } as never,
    });
    render(<SetupAccount />);

    // Proof the vacuous-pass trap is real: this branch renders the "Account
    // created" card and none of the notice. Any future notice assertion written
    // against isAuthenticated: true is testing nothing — including, especially,
    // the negative assertions above, which would all pass against an empty
    // screen.
    expect(screen.getByText('Account created')).toBeTruthy();
    expect(screen.queryByText(COPPA_RETENTION_BULLET)).toBeNull();
  });
});
