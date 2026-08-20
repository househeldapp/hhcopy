/**
 * Guard test — client half of the level-curve parity pair.
 *
 * The cases come from `src/utils/__fixtures__/levelCurve.json`, the SAME
 * fixture read by `backend/apps/gamification/tests/test_level_curve_parity.py`.
 * Neither test owns the table, so the client curve and the server curve
 * cannot drift apart without one of the two failing.
 *
 * Regression: the client used to run a triangular curve
 * (((level * (level + 1)) / 2) * 100) while the server ran a flat 100/level.
 * At 1280 XP the profile screen said level 4 and the leaderboard said 13.
 */
import curve from '../../src/utils/__fixtures__/levelCurve.json';
import {
  XP_PER_LEVEL,
  cumulativeXpForLevel,
  getLevelInfo,
  levelFromXp,
} from '../../src/utils/levels';

describe('level curve — shared fixture parity', () => {
  it('agrees with the fixture on XP per level', () => {
    expect(XP_PER_LEVEL).toBe(curve.xpPerLevel);
  });

  it.each(curve.cases)('levelFromXp($totalXp) === $level', ({ totalXp, level }) => {
    expect(levelFromXp(totalXp)).toBe(level);
  });

  it('has a non-trivial fixture (guards against an empty table passing)', () => {
    expect(curve.cases.length).toBeGreaterThanOrEqual(20);
  });

  it('rejects the old triangular curve', () => {
    // The exact divergence from the recon: 1280 XP.
    expect(levelFromXp(1280)).toBe(13);
    expect(levelFromXp(1280)).not.toBe(4);
  });
});

describe('cumulativeXpForLevel', () => {
  it('starts level 1 at zero XP', () => {
    expect(cumulativeXpForLevel(1)).toBe(0);
  });

  it('is the inverse of levelFromXp at every boundary', () => {
    for (let level = 1; level <= 60; level++) {
      const floor = cumulativeXpForLevel(level);
      expect(levelFromXp(floor)).toBe(level);
      expect(levelFromXp(floor + XP_PER_LEVEL - 1)).toBe(level);
    }
  });

  it('never returns negative XP for a bad level', () => {
    expect(cumulativeXpForLevel(0)).toBe(0);
  });
});

describe('getLevelInfo', () => {
  it('uses the server level when one is supplied', () => {
    // Server says 9 even though the client formula would also say 9 —
    // assert the supplied value is what lands, not a recomputation.
    expect(getLevelInfo(885, 9).level).toBe(9);
    expect(getLevelInfo(885, 4).level).toBe(4);
  });

  it('falls back to the mirrored formula with no server level', () => {
    expect(getLevelInfo(1280).level).toBe(13);
  });

  it('derives bar geometry from the level it was given', () => {
    const info = getLevelInfo(1280, 13);
    expect(info.totalXpForCurrentLevel).toBe(1200);
    expect(info.totalXpForNextLevel).toBe(1300);
    expect(info.currentXpInLevel).toBe(80);
    expect(info.xpForNextLevel).toBe(100);
    expect(info.progress).toBeCloseTo(0.8);
  });

  it('clamps progress when a stale server level lags totalXp', () => {
    // The approver-bonus staleness path: total_xp moved, current_level
    // did not. The bar must pin full, not overflow or go negative.
    const info = getLevelInfo(985, 9);
    expect(info.progress).toBe(1);
  });

  it('clamps progress when a server level runs ahead of totalXp', () => {
    const info = getLevelInfo(100, 9);
    expect(info.progress).toBe(0);
  });

  it('handles a zero-XP profile', () => {
    const info = getLevelInfo(0, 1);
    expect(info.level).toBe(1);
    expect(info.currentXpInLevel).toBe(0);
    expect(info.progress).toBe(0);
  });
});
