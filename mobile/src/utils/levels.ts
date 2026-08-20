/**
 * XP-to-level curve — the client mirror of the SERVER curve.
 *
 * The server is authoritative: `Profile.current_level` is computed by
 * `level_for_xp` in `backend/apps/gamification/services.py` (flat
 * XP_PER_LEVEL per level) and rendered on the leaderboard, the profile
 * switcher and the level-up push copy. Screens must therefore display the
 * server's `current_level`, not a locally-recomputed number.
 *
 * This module exists for the ONE thing the API does not supply: the XP
 * bounds of a level, needed to draw the progress bar. `levelFromXp` is kept
 * as the pinned mirror of the server formula (and as a fallback when a
 * profile hasn't loaded), NOT as the display path.
 *
 * A previous client-only triangular curve — ((level * (level + 1)) / 2) *
 * 100 — disagreed with the server: at 1280 XP the profile screen said level
 * 4 while the leaderboard said 13. `__fixtures__/levelCurve.json` is the
 * shared fixture pinning both sides against the same table; changing the
 * curve here without changing the server (or vice versa) fails a test.
 */

export interface LevelInfo {
  level: number;
  currentXpInLevel: number;
  xpForNextLevel: number;
  progress: number; // 0-1
  totalXpForCurrentLevel: number;
  totalXpForNextLevel: number;
}

/** Flat XP per level. Mirrors the server's XP_PER_LEVEL. */
export const XP_PER_LEVEL = 100;

/**
 * Mirror of the server formula. Prefer the API's `current_level` for
 * display — this is the pinned reference and the no-profile fallback.
 */
export function levelFromXp(totalXp: number): number {
  return Math.max(1, Math.floor(totalXp / XP_PER_LEVEL) + 1);
}

/** Cumulative XP required to reach `level`. Level 1 starts at 0. */
export function cumulativeXpForLevel(level: number): number {
  return Math.max(0, level - 1) * XP_PER_LEVEL;
}

/**
 * Progress-bar geometry for a profile.
 *
 * `level` should be the server's `current_level`. Passing it keeps the
 * number on screen and the bar around it derived from the SAME level, so
 * the card stays internally consistent even when the server's denormalized
 * value lags `totalXp` (it is only recomputed on chore approval, and never
 * decreases). Omit it only when no profile is loaded.
 */
export function getLevelInfo(totalXp: number, level?: number): LevelInfo {
  const resolvedLevel = level ?? levelFromXp(totalXp);
  const totalXpForCurrentLevel = cumulativeXpForLevel(resolvedLevel);
  const totalXpForNextLevel = cumulativeXpForLevel(resolvedLevel + 1);
  const xpInRange = totalXpForNextLevel - totalXpForCurrentLevel;
  const currentXpInLevel = totalXp - totalXpForCurrentLevel;
  const progress = xpInRange > 0 ? Math.min(1, Math.max(0, currentXpInLevel / xpInRange)) : 0;

  return {
    level: resolvedLevel,
    currentXpInLevel,
    xpForNextLevel: xpInRange,
    progress,
    totalXpForCurrentLevel,
    totalXpForNextLevel,
  };
}
