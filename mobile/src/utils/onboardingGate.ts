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

// Decides where to route a user after the auth/COPPA chain settles. The
// rules:
//   - household.onboardingCompletedAt set            → /profile-select
//   - not set, household has children under 18       → /(onboarding)/chores
//   - not set, household is adult-only               → /profile-select +
//                                                      stamp completion to
//                                                      avoid funneling them
//                                                      through onboarding
//                                                      every subsequent login
export function nextRouteAfterAuth(
  household: Household | null | undefined,
  profiles: Profile[]
): OnboardingGateResult {
  if (!household) {
    return { href: '/profile-select' as Href, shouldStampCompletion: false };
  }
  if (household.onboardingCompletedAt) {
    return { href: '/profile-select' as Href, shouldStampCompletion: false };
  }
  if (householdHasChildren(profiles)) {
    return { href: '/(onboarding)/chores' as Href, shouldStampCompletion: false };
  }
  // Adult-only — silently stamp so we never re-prompt these households.
  return { href: '/profile-select' as Href, shouldStampCompletion: true };
}
