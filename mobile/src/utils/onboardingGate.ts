import type { Href } from 'expo-router';
import type { Household, Profile } from '../types';
import { ageFrom } from './age';

// Detection: does this household have any child profile (member role + under 18)?
// Mirrors the lock from PR-N: chore/reward/allowance setup is a parent→child
// construct, so adult-only households should bypass it.
export function householdHasChildren(profiles: Profile[]): boolean {
  return profiles.some(p => p.role === 'member' && p.dateOfBirth && ageFrom(p.dateOfBirth) < 18);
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
