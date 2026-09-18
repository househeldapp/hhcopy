import type { Href } from 'expo-router';
import type { Household, Profile } from '../types';

/**
 * "Household has children" check for the onboarding gate.
 *
 * In this app's data model, role='member' IS the child distinction — the
 * registration flow always creates the first profile as 'admin', and
 * members are only added via the add-members form which is explicitly the
 * child-profile flow.
 *
 * We do NOT check date_of_birth here. DOB is for COPPA (under-13 threshold),
 * not for onboarding-or-not. A member profile without a DOB is still a child
 * for routing purposes; downstream COPPA logic handles the under-13 case
 * separately.
 *
 * Earlier this check required `p.dateOfBirth && ageFrom(p.dateOfBirth) < 18`,
 * which silently failed when the API mapper's `?? ''` fallback produced an
 * empty DOB string — the gate then routed every household with non-empty-DOB
 * children to profile-select instead of onboarding.
 */
export function householdHasChildren(profiles: Profile[]): boolean {
  return profiles.some(p => p.role === 'member');
}

export interface OnboardingGateResult {
  href: Href;
  // True when the gate decided the household is adult-only and should be
  // stamped server-side as already-completed (so this gate never triggers
  // again on subsequent logins).
  shouldStampCompletion: boolean;
}

// Decides where to route a user after the auth/COPPA chain settles.
// Post-Phase-3, every household has onboardingCompletedAt stamped:
//   - new households: signup-and-claim stamps it at claim time (B3)
//   - legacy households: backfill migration 0009 stamps it once
// So the gate always lands on /profile-select. We keep the
// shouldStampCompletion path for any rows that somehow slip through
// (e.g. a household manually created via admin shell) so they get
// stamped on first login rather than getting stuck.
export function nextRouteAfterAuth(
  household: Household | null | undefined,
  profiles: Profile[],
  // ★ Added for the complete ⇄ payment ring fix. OPTIONAL, and defaulting to
  // `false` is the deliberate choice rather than laziness: `app/index.tsx`
  // calls this gate inside a render path (`<Redirect>`), where a subscription
  // fetch cannot be awaited, so it genuinely cannot supply this. The flag
  // therefore means "we POSITIVELY KNOW this household has paid", never "it
  // hasn't" — callers who don't know keep the pre-existing payment branch, and
  // payment.tsx breaks the ring on its own for them. Do not make this required
  // to force call sites to pass something; the something they'd pass is a guess.
  { isEntitled = false }: { isEntitled?: boolean } = {}
): OnboardingGateResult {
  if (!household) {
    return { href: '/profile-select' as Href, shouldStampCompletion: false };
  }
  // R2 resume branch: a household with ZERO profiles is mid-onboarding in the
  // new flow — signup-lite created the User + Household but no profiles exist
  // until commit-setup (the admin profile is created there).
  //
  // ★ An entitled household here has PAID and still has no admin profile —
  // a legitimate state after a reinstall (the local draft is gone, so
  // commit-setup can never run: it structurally requires one `role='admin'`
  // member, see backend CommitSetupSerializer). Sending it to payment was an
  // infinite loop, not a resume: payment bounces entitled households to
  // /(setup)/complete, complete finds no draft and re-consults this gate,
  // which sends it back to payment ~every 2.2s forever. It routes to recovery
  // instead, which collects the one thing genuinely missing — a name — and
  // commits. See __tests__/screens/SetupRedirectRing.test.tsx.
  if (profiles.length === 0) {
    return {
      href: (isEntitled ? '/(setup)/recover' : '/(setup)/payment') as Href,
      shouldStampCompletion: false,
    };
  }
  if (household.onboardingCompletedAt) {
    return { href: '/profile-select' as Href, shouldStampCompletion: false };
  }
  // Defensive: any household reaching here is missing the stamp from
  // backfill or signup-and-claim. Stamp + route to profile-select.
  // The /(onboarding)/* screens are deleted as of Phase 3 C5, so we
  // don't route to them even when the household has children.
  void householdHasChildren(profiles);
  return { href: '/profile-select' as Href, shouldStampCompletion: true };
}
