"""XP engine — the effort-weighted ratio.

Pure computation: window scoping, status inclusion/exclusion, effort weighting,
and the empty-window ruling. No writes.
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from apps.chores.models import Chore, ChoreInstance
from apps.gamification.period_xp import (
    EFFORT_WEIGHT,
    PERIOD_XP_AWARD,
    PeriodRatio,
    compute_ratio,
    period_bounds,
    period_start_for,
    previous_period_start,
)
from apps.gamification.services import XP_PER_LEVEL
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db

# A Monday, so the fixtures read unambiguously.
MONDAY = date(2026, 8, 17)


def mk(profile, *, effort=Chore.EffortLevel.MEDIUM, status, due):
    chore = ChoreFactory(household=profile.household, effort_level=effort)
    return ChoreInstanceFactory(chore=chore, assigned_to=profile, status=status, due_date=due)


class TestPeriodBoundaries:
    def test_week_starts_monday(self):
        # Monday=0 (Python), matching leaderboard_for_household and
        # AllowanceConfig.day_of_week. NOT the chore evaluator's JS Sunday=0.
        assert period_start_for(MONDAY) == MONDAY
        assert period_start_for(MONDAY + timedelta(days=6)) == MONDAY  # Sunday
        assert period_start_for(MONDAY + timedelta(days=7)) == MONDAY + timedelta(days=7)

    def test_bounds_are_inclusive_seven_days(self):
        start, end = period_bounds(MONDAY)
        assert start == MONDAY
        assert end == MONDAY + timedelta(days=6)
        assert (end - start).days == 6

    def test_previous_period_is_seven_days_back(self):
        assert previous_period_start(MONDAY) == MONDAY - timedelta(days=7)


class TestEffortWeighting:
    def test_weights_are_one_two_three(self):
        assert EFFORT_WEIGHT[Chore.EffortLevel.LOW] == 1
        assert EFFORT_WEIGHT[Chore.EffortLevel.MEDIUM] == 2
        assert EFFORT_WEIGHT[Chore.EffortLevel.HIGH] == 3

    def test_effort_decides_worth_within_a_period(self):
        """A High is worth three Lows — the within-period allocation signal."""
        p = ProfileFactory()
        mk(p, effort=Chore.EffortLevel.HIGH, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        for _ in range(3):
            mk(p, effort=Chore.EffortLevel.LOW, status=ChoreInstance.Status.INCOMPLETE, due=MONDAY)
        # 3 of 6 effort done by completing the single High chore.
        assert compute_ratio(p, MONDAY) == PeriodRatio(numerator=3, denominator=6)

    def test_doing_all_the_lows_equals_doing_the_one_high(self):
        p = ProfileFactory()
        mk(p, effort=Chore.EffortLevel.HIGH, status=ChoreInstance.Status.INCOMPLETE, due=MONDAY)
        for _ in range(3):
            mk(p, effort=Chore.EffortLevel.LOW, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        assert compute_ratio(p, MONDAY).award() == 50

    def test_effort_does_not_change_the_rate_across_periods(self):
        """★ The settled reading: 100% pays one level whatever the mix.

        An all-High week and an all-Low week both award exactly PERIOD_XP_AWARD.
        Effort is an allocation signal, never a rate signal — if this test ever
        fails, normalisation has been broken.
        """
        hard = ProfileFactory()
        easy = ProfileFactory()
        for _ in range(4):
            mk(hard, effort=Chore.EffortLevel.HIGH, status=ChoreInstance.Status.APPROVED, due=MONDAY)
            mk(easy, effort=Chore.EffortLevel.LOW, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        assert compute_ratio(hard, MONDAY).award() == PERIOD_XP_AWARD
        assert compute_ratio(easy, MONDAY).award() == PERIOD_XP_AWARD

    def test_volume_does_not_change_the_rate(self):
        """A 20-chore household and a 2-chore household both pay one level."""
        busy = ProfileFactory()
        quiet = ProfileFactory()
        for _ in range(20):
            mk(busy, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        for _ in range(2):
            mk(quiet, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        assert compute_ratio(busy, MONDAY).award() == compute_ratio(quiet, MONDAY).award()


class TestStatusHandling:
    def test_awaiting_approval_counts_into_the_numerator(self):
        """★ Never penalise a child for a parent's approval latency."""
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.AWAITING_APPROVAL, due=MONDAY)
        ratio = compute_ratio(p, MONDAY)
        assert ratio.numerator == ratio.denominator
        assert ratio.award() == PERIOD_XP_AWARD

    def test_rejected_is_excluded_from_both_sides(self):
        """If REJECTED counted anywhere, rejection would be free."""
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        mk(p, status=ChoreInstance.Status.REJECTED, due=MONDAY)
        # The rejected row must not appear in the denominator (which would
        # punish the child) NOR the numerator (which would reward rejection).
        assert compute_ratio(p, MONDAY) == PeriodRatio(numerator=2, denominator=2)

    def test_pending_request_is_excluded_from_both_sides(self):
        """An unaccepted on-request chore is not assigned work yet."""
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        mk(p, status=ChoreInstance.Status.PENDING_REQUEST, due=MONDAY)
        assert compute_ratio(p, MONDAY) == PeriodRatio(numerator=2, denominator=2)

    def test_upcoming_and_incomplete_sit_in_the_denominator_only(self):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.UPCOMING, due=MONDAY)
        mk(p, status=ChoreInstance.Status.INCOMPLETE, due=MONDAY)
        assert compute_ratio(p, MONDAY) == PeriodRatio(numerator=0, denominator=4)


class TestWindowScoping:
    def test_instances_outside_the_window_are_ignored(self):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        mk(p, status=ChoreInstance.Status.APPROVED, due=MONDAY - timedelta(days=1))  # prev week
        mk(p, status=ChoreInstance.Status.APPROVED, due=MONDAY + timedelta(days=7))  # next week
        assert compute_ratio(p, MONDAY) == PeriodRatio(numerator=2, denominator=2)

    def test_another_profiles_instances_are_ignored(self):
        p = ProfileFactory()
        other = ProfileFactory(household=p.household)
        mk(p, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        for _ in range(5):
            mk(other, status=ChoreInstance.Status.APPROVED, due=MONDAY)
        assert compute_ratio(p, MONDAY) == PeriodRatio(numerator=2, denominator=2)


class TestEmptyWindow:
    def test_nothing_assigned_levels_anyway(self):
        """★ Settled: a profile with no chores assigned levels regardless.

        Also the division-by-zero guard for any empty window — a child added
        mid-week, every chore paused, the household on holiday.
        """
        p = ProfileFactory()
        ratio = compute_ratio(p, MONDAY)
        assert ratio.is_empty
        assert ratio.award() == PERIOD_XP_AWARD

    def test_a_window_of_only_excluded_statuses_is_empty(self):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.REJECTED, due=MONDAY)
        mk(p, status=ChoreInstance.Status.PENDING_REQUEST, due=MONDAY)
        assert compute_ratio(p, MONDAY).award() == PERIOD_XP_AWARD


class TestAwardScale:
    def test_full_period_is_exactly_one_level(self):
        assert PERIOD_XP_AWARD == XP_PER_LEVEL

    @pytest.mark.parametrize(
        ("num", "den", "expected"),
        [(0, 4, 0), (1, 4, 25), (2, 4, 50), (3, 4, 75), (4, 4, 100), (1, 3, 33), (2, 3, 67)],
    )
    def test_award_is_the_rounded_proportion(self, num, den, expected):
        assert PeriodRatio(numerator=num, denominator=den).award() == expected
