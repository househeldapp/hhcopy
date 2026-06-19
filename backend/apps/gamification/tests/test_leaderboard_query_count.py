"""leaderboard_for_household — query-efficiency guard + period correctness (PR-4 #5).

The non-`all` periods must compute window XP via ONE grouped aggregate, not a
per-profile query + Python sum (the N+1). `period="all"` stays on the
denormalized `total_xp`.
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.gamification.models import XPTransaction
from apps.gamification.services import leaderboard_for_household
from factories import HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db


def _xp(profile, amount, *, days_ago=0):
    tx = XPTransaction.objects.create(profile=profile, amount=amount, source=XPTransaction.Source.BONUS)
    if days_ago:
        # created_at is auto_now_add; bump it to land outside the period window.
        XPTransaction.objects.filter(pk=tx.pk).update(created_at=tx.created_at - timedelta(days=days_ago))
    return tx


def _count(household, period):
    with CaptureQueriesContext(connection) as ctx:
        list(leaderboard_for_household(household, period))
    return len(ctx.captured_queries)


class TestLeaderboardQueryCount:
    def test_weekly_does_not_scale_with_profile_count(self):
        hh = HouseholdFactory(timezone="UTC")
        p0 = ProfileFactory(household=hh, name="P0")
        _xp(p0, 10)
        baseline = _count(hh, "weekly")

        for i in range(3):
            p = ProfileFactory(household=hh, name=f"P{i + 1}")
            _xp(p, 10)
        scaled = _count(hh, "weekly")

        assert scaled == baseline, (
            f"weekly leaderboard query count scaled with profiles ({baseline} → {scaled}); "
            "per-profile xp_transactions sum is an N+1 — use one grouped aggregate"
        )


class TestLeaderboardPeriodCorrectness:
    def test_weekly_sums_only_in_window(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam", total_xp=999)
        _xp(kid, 30)  # this week
        _xp(kid, 100, days_ago=30)  # before this week's start — excluded
        entries = list(leaderboard_for_household(hh, "weekly"))
        sam = next(e for e in entries if e["profile_name"] == "Sam")
        assert sam["total_xp"] == 30

    def test_all_uses_denormalized_total_xp(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam", total_xp=777)
        _xp(kid, 5)  # ignored for period="all"
        entries = list(leaderboard_for_household(hh, "all"))
        sam = next(e for e in entries if e["profile_name"] == "Sam")
        assert sam["total_xp"] == 777

    def test_ranking_desc_and_zero_for_no_window_xp(self):
        hh = HouseholdFactory(timezone="UTC")
        hi = ProfileFactory(household=hh, name="Hi")
        ProfileFactory(household=hh, name="Lo")  # no in-window XP → must show 0, not be dropped
        _xp(hi, 50)
        # `lo` has no in-window XP → must appear with 0, not be dropped.
        entries = list(leaderboard_for_household(hh, "daily"))
        by_name = {e["profile_name"]: e for e in entries}
        assert by_name["Hi"]["total_xp"] == 50
        assert by_name["Lo"]["total_xp"] == 0
        assert by_name["Hi"]["rank"] == 1
        assert by_name["Lo"]["rank"] == 2

    def test_period_start_boundaries(self):
        # Sanity: a 'monthly' window includes the 1st of this month.
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        days_into_month = date.today().day - 1
        _xp(kid, 7, days_ago=days_into_month)  # the 1st of this month (in window)
        entries = list(leaderboard_for_household(hh, "monthly"))
        sam = next(e for e in entries if e["profile_name"] == "Sam")
        assert sam["total_xp"] == 7
