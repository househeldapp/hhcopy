"""Guard test — server half of the level-curve parity pair.

The cases come from `mobile/src/utils/__fixtures__/levelCurve.json`, the SAME
fixture read by `mobile/__tests__/utils/levels.test.ts`. Neither test owns the
table, so the server curve and the client curve cannot drift apart without one
of the two failing.

Regression this locks down: the mobile app ran a triangular curve
(((level * (level + 1)) / 2) * 100) while the server ran a flat 100/level. At
1280 XP the profile screen showed level 4 and the leaderboard showed 13.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from apps.gamification.services import XP_PER_LEVEL, level_for_xp

# backend/apps/gamification/tests/ -> repo root is 4 parents up.
FIXTURE = Path(__file__).resolve().parents[4] / "mobile" / "src" / "utils" / "__fixtures__" / "levelCurve.json"


def _curve() -> dict:
    assert FIXTURE.exists(), (
        f"Shared level-curve fixture missing at {FIXTURE}. It is the single source "
        "for both this test and the mobile guard test — restore it rather than "
        "inlining the table here."
    )
    curve: dict = json.loads(FIXTURE.read_text())
    return curve


CURVE = _curve()
CASES = [(c["totalXp"], c["level"]) for c in CURVE["cases"]]


class TestLevelCurveParity:
    def test_xp_per_level_matches_fixture(self):
        assert CURVE["xpPerLevel"] == XP_PER_LEVEL

    @pytest.mark.parametrize(("total_xp", "expected_level"), CASES)
    def test_level_for_xp_matches_fixture(self, total_xp, expected_level):
        assert level_for_xp(total_xp) == expected_level

    def test_fixture_is_non_trivial(self):
        """An emptied fixture must not make the parametrized test vacuously pass."""
        assert len(CASES) >= 20

    def test_rejects_the_old_triangular_curve(self):
        # The exact divergence from the recon.
        assert level_for_xp(1280) == 13
        assert level_for_xp(1280) != 4

    def test_levels_are_one_based_and_monotonic(self):
        assert level_for_xp(0) == 1
        assert level_for_xp(-50) == 1  # defensive: total_xp is unsigned in the model
        previous = 0
        for total_xp in range(0, 3000, 25):
            level = level_for_xp(total_xp)
            assert level >= previous
            previous = level

    def test_prod_demo_household_rows_are_consistent(self):
        """The only five prod profiles with non-zero XP, verified read-only
        against `househeld-prod-api` — stored current_level matched the
        formula for all five, so no backfill was needed. Pinned here so a
        curve change surfaces as "this would have required a backfill"."""
        stored = {1280: 13, 895: 9, 885: 9, 350: 4, 195: 2}
        for total_xp, current_level in stored.items():
            assert level_for_xp(total_xp) == current_level
