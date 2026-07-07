import { captureException } from '../services/telemetry';
import { useAuthStore } from './authStore';
import { useProfileStore } from './profileStore';

const SYNC_TAGS = { area: 'background-sync', store: 'profileRefresh' } as const;

// Shared post-action profile refresh (Cluster B, symmetric-refresh fix).
//
// The per-store predecessors (rewardStore/allowanceStore `refreshProfile`,
// choreStore `refreshActiveProfileIfMatch`) early-returned unless the
// affected profile WAS the active profile — but parent surfaces read kid
// balances from profileStore.profiles, so a parent denying a kid's
// redemption (or paying allowance / adjusting points) never saw the new
// balance: the backend moved the points, the number on screen didn't.
//
// There is no per-profile fetch endpoint — checkStoredAuth()'s /auth/me/
// refreshes the whole household's profiles in one call — so "refresh the
// affected profile" is one unconditional refetch. The active-profile check
// survives only where it belongs: gating the activeProfile re-point, since
// loadFromApiUser replaces `profiles` but leaves the detached activeProfile
// object stale. Re-pointing runs for whoever is active (parent included),
// so approver-side XP bonuses freshen too.
//
// Callers decide WHEN a refresh is warranted (i.e. the action moved points
// or XP); this helper never no-ops on its own. Errors are swallowed: the
// mutation already succeeded server-side, a failed refresh must not fail
// the action — the next focus/auth check reconciles.
export async function refreshProfilesFromServer(): Promise<void> {
  try {
    await useAuthStore.getState().checkStoredAuth();
    const { activeProfile, profiles, setActiveProfile } = useProfileStore.getState();
    if (!activeProfile) return;
    const updated = profiles.find(p => p.id === activeProfile.id);
    if (updated) setActiveProfile(updated);
  } catch (err) {
    captureException(err, { level: 'warning', tags: SYNC_TAGS });
  }
}
