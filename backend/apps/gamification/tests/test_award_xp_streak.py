"""T-1 Phase B (P2) — gamification XP / streak / badge math.

`award_for_chore_completion` is the core product loop (chore approval →
XP + streak + badge tiers + level-up). Previously asserted only indirectly.
"""

from __future__ import annotations

from datetime import date

import pytest

from apps.gamification.models import BadgeAward, ChoreProgress, XPTransaction
from apps.gamification.services import award_for_chore_completion
from factories import ChoreFactory, ProfileFactory

pytestmark = pytest.mark.django_db


def _award(profile, chore, *, xp=10, on):
    return award_for_chore_completion(profile, chore, xp, on)


class TestXPTransaction:
    def test_logs_xp_transaction_from_chore_source(self):
        p = ProfileFactory()
        c = ChoreFactory(household=p.household)
        result = _award(p, c, xp=15, on=date(2026, 6, 1))
        assert result["xp_awarded"] == 15
        tx = XPTransaction.objects.get(profile=p)
        assert tx.amount == 15
        assert tx.source == XPTransaction.Source.CHORE


class TestStreak:
    def test_first_completion_starts_streak_at_one(self):
        p = ProfileFactory()
        c = ChoreFactory(household=p.household)
        result = _award(p, c, on=date(2026, 6, 1))
        prog = ChoreProgress.objects.get(profile=p, chore=c)
        assert prog.current_streak == 1
        assert prog.longest_streak == 1
        assert result["current_streak"] == 1

    def test_consecutive_day_increments_streak(self):
        p = ProfileFactory()
        c = ChoreFactory(household=p.household)
        _award(p, c, on=date(2026, 6, 1))
        result = _award(p, c, on=date(2026, 6, 2))
        assert result["current_streak"] == 2

    def test_same_day_completion_does_not_change_streak(self):
        p = ProfileFactory()
        c = ChoreFactory(household=p.household)
        _award(p, c, on=date(2026, 6, 1))
        result = _award(p, c, on=date(2026, 6, 1))
        prog = ChoreProgress.objects.get(profile=p, chore=c)
        assert result["current_streak"] == 1
        assert prog.completion_count == 2  # count still advances

    def test_gap_resets_current_streak_but_keeps_longest(self):
        p = ProfileFactory()
        c = ChoreFactory(household=p.household)
        _award(p, c, on=date(2026, 6, 1))
        _award(p, c, on=date(2026, 6, 2))
        _award(p, c, on=date(2026, 6, 3))  # streak now 3
        result = _award(p, c, on=date(2026, 6, 10))  # gap → reset
        prog = ChoreProgress.objects.get(profile=p, chore=c)
        assert result["current_streak"] == 1
        assert prog.longest_streak == 3


class TestBadgeTiers:
    def test_first_completion_awards_tier_one(self):
        p = ProfileFactory()
        c = ChoreFactory(household=p.household)
        result = _award(p, c, on=date(2026, 6, 1))
        assert result["tier_reached"] == 1
        assert BadgeAward.objects.filter(profile=p, chore=c, tier=1).exists()

    def test_crossing_threshold_awards_next_tier(self):
        p = ProfileFactory()
        c = ChoreFactory(household=p.household)
        # Pre-seed 9 completions at tier 1; the 10th crosses into tier 2.
        ChoreProgress.objects.create(profile=p, chore=c, completion_count=9, current_tier=1)
        result = _award(p, c, on=date(2026, 6, 1))
        assert result["tier_reached"] == 2
        assert BadgeAward.objects.filter(profile=p, chore=c, tier=2).exists()

    def test_multi_tier_jump_awards_every_intermediate_tier(self):
        p = ProfileFactory()
        c = ChoreFactory(household=p.household)
        # Sitting at 24 completions with no tiers awarded yet; the 25th lands
        # at tier 3 — the loop must award tiers 1, 2 AND 3.
        ChoreProgress.objects.create(profile=p, chore=c, completion_count=24, current_tier=0)
        _award(p, c, on=date(2026, 6, 1))
        tiers = set(BadgeAward.objects.filter(profile=p, chore=c).values_list("tier", flat=True))
        assert tiers == {1, 2, 3}


class TestLevelUp:
    def test_levels_up_when_total_xp_crosses_hundred(self):
        p = ProfileFactory(total_xp=100, current_level=1)
        c = ChoreFactory(household=p.household)
        result = _award(p, c, on=date(2026, 6, 1))
        assert result["level_up"] is True
        assert result["new_level"] == 2
        p.refresh_from_db()
        assert p.current_level == 2

    def test_no_level_up_below_threshold(self):
        p = ProfileFactory(total_xp=50, current_level=1)
        c = ChoreFactory(household=p.household)
        result = _award(p, c, on=date(2026, 6, 1))
        assert result["level_up"] is False
        assert result["new_level"] == 1
