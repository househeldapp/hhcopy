"""XP engine — the live in-period value, and the leaderboard timezone fix."""

from __future__ import annotations

from datetime import date, datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest

from apps.chores.models import Chore, ChoreInstance
from apps.gamification.models import XPTransaction
from apps.gamification.services import leaderboard_for_household
from apps.users.serializers import ProfileSerializer
from factories import ChoreFactory, ChoreInstanceFactory, HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db


def mk(profile, *, effort=Chore.EffortLevel.MEDIUM, status, due):
    chore = ChoreFactory(household=profile.household, effort_level=effort)
    return ChoreInstanceFactory(chore=chore, assigned_to=profile, status=status, due_date=due)


# Wednesday 2026-08-19 12:00 UTC; that week's Monday is 08-17.
WEDNESDAY = datetime(2026, 8, 19, 12, 0, tzinfo=ZoneInfo("UTC"))
THAT_MONDAY = date(2026, 8, 17)


class TestPeriodProgressField:
    @patch("django.utils.timezone.now", return_value=WEDNESDAY)
    def test_reports_numerator_denominator_and_period_start(self, _now):
        """Raw counts, not a float — the client renders "3 of 7" from these."""
        p = ProfileFactory(household=HouseholdFactory(timezone="UTC"))
        mk(p, effort=Chore.EffortLevel.HIGH, status=ChoreInstance.Status.APPROVED, due=THAT_MONDAY)
        mk(p, effort=Chore.EffortLevel.LOW, status=ChoreInstance.Status.INCOMPLETE, due=THAT_MONDAY)

        data = ProfileSerializer(p).data["period_progress"]

        assert data == {"numerator": 3, "denominator": 4, "period_start": "2026-08-17"}

    @patch("django.utils.timezone.now", return_value=WEDNESDAY)
    def test_moves_on_completion_within_the_period(self, _now):
        """★ The feedback half: this must move even though XP settles weekly."""
        p = ProfileFactory(household=HouseholdFactory(timezone="UTC"))
        a = mk(p, status=ChoreInstance.Status.INCOMPLETE, due=THAT_MONDAY)
        mk(p, status=ChoreInstance.Status.INCOMPLETE, due=THAT_MONDAY)

        before = ProfileSerializer(p).data["period_progress"]["numerator"]
        a.status = ChoreInstance.Status.APPROVED
        a.save(update_fields=["status"])
        after = ProfileSerializer(p).data["period_progress"]["numerator"]

        assert before == 0
        assert after == 2
        # And no XP has moved — the bar advances, the ledger does not.
        assert not XPTransaction.objects.filter(profile=p).exists()

    @patch("django.utils.timezone.now", return_value=WEDNESDAY)
    def test_awaiting_approval_already_counts(self, _now):
        p = ProfileFactory(household=HouseholdFactory(timezone="UTC"))
        mk(p, status=ChoreInstance.Status.AWAITING_APPROVAL, due=THAT_MONDAY)
        data = ProfileSerializer(p).data["period_progress"]
        assert data["numerator"] == data["denominator"] == 2

    @patch("django.utils.timezone.now", return_value=WEDNESDAY)
    def test_empty_window_reports_zero_over_zero(self, _now):
        """Zero denominator is legitimate — the client must handle it."""
        p = ProfileFactory(household=HouseholdFactory(timezone="UTC"))
        data = ProfileSerializer(p).data["period_progress"]
        assert data["numerator"] == 0
        assert data["denominator"] == 0

    def test_period_start_is_household_local(self):
        """Same instant, two zones, two different open periods."""
        instant = datetime(2026, 8, 17, 0, 30, tzinfo=ZoneInfo("UTC"))
        utc_p = ProfileFactory(household=HouseholdFactory(timezone="UTC"))
        ny_p = ProfileFactory(household=HouseholdFactory(timezone="America/New_York"))
        with patch("django.utils.timezone.now", return_value=instant):
            utc = ProfileSerializer(utc_p).data["period_progress"]["period_start"]
            ny = ProfileSerializer(ny_p).data["period_progress"]["period_start"]
        assert utc == "2026-08-17"  # local Monday
        assert ny == "2026-08-10"  # still local Sunday, so the prior week
        assert utc != ny


class TestLeaderboardTimezone:
    """★ `leaderboard_for_household` used `date.today()` — server-local.

    A plain defect independent of the XP engine (a household west of UTC saw
    "today" roll over mid-evening), but the engine makes it visible: a
    household-local period award landing in a server-local leaderboard week is
    wrong on its face.
    """

    def test_daily_window_is_household_local(self):
        # 2026-08-19 02:00 UTC is still 2026-08-18 22:00 in New York.
        instant = datetime(2026, 8, 19, 2, 0, tzinfo=ZoneInfo("UTC"))
        hh = HouseholdFactory(timezone="America/New_York")
        p = ProfileFactory(household=hh)
        # An XP row created at 2026-08-18 23:00 UTC — i.e. 19:00 local on the
        # 18th, which IS the household's "today" at the instant we query.
        tx = XPTransaction.objects.create(
            profile=p, amount=40, source=XPTransaction.Source.PERIOD, period_start=date(2026, 8, 17)
        )
        XPTransaction.objects.filter(pk=tx.pk).update(created_at=datetime(2026, 8, 18, 23, 0, tzinfo=ZoneInfo("UTC")))

        with patch("django.utils.timezone.now", return_value=instant):
            rows = list(leaderboard_for_household(hh, period="daily"))

        # Server-local would compute today = 2026-08-19 and miss the row.
        assert rows[0]["total_xp"] == 40

    def test_weekly_window_starts_on_the_household_local_monday(self):
        instant = datetime(2026, 8, 17, 1, 0, tzinfo=ZoneInfo("UTC"))  # Mon UTC
        hh = HouseholdFactory(timezone="America/New_York")  # still Sunday
        p = ProfileFactory(household=hh)
        tx = XPTransaction.objects.create(
            profile=p, amount=70, source=XPTransaction.Source.PERIOD, period_start=date(2026, 8, 10)
        )
        # Created Thursday 2026-08-13 — inside the household's current (local)
        # week, which began Monday 08-10 because locally it is still Sunday.
        XPTransaction.objects.filter(pk=tx.pk).update(created_at=datetime(2026, 8, 13, 12, 0, tzinfo=ZoneInfo("UTC")))

        with patch("django.utils.timezone.now", return_value=instant):
            rows = list(leaderboard_for_household(hh, period="weekly"))

        # Server-local would have rolled to the 08-17 week and returned 0.
        assert rows[0]["total_xp"] == 70

    def test_all_time_still_reads_the_denormalized_total(self):
        hh = HouseholdFactory(timezone="UTC")
        ProfileFactory(household=hh, total_xp=250)
        rows = list(leaderboard_for_household(hh, period="all"))
        assert rows[0]["total_xp"] == 250

    def test_period_award_lands_in_the_same_week_it_settles(self):
        """The consistency the fix buys: award week == leaderboard week."""
        instant = datetime(2026, 8, 19, 12, 0, tzinfo=ZoneInfo("UTC"))
        hh = HouseholdFactory(timezone="America/New_York")
        p = ProfileFactory(household=hh)
        with patch("django.utils.timezone.now", return_value=instant):
            from apps.gamification.period_award import settle_period
            from apps.gamification.period_xp import period_start_for

            local_today = instant.astimezone(ZoneInfo("America/New_York")).date()
            open_period = period_start_for(local_today)
            settle_period(p, open_period)
            rows = list(leaderboard_for_household(hh, period="weekly"))
        assert rows[0]["total_xp"] > 0, "the award must be visible in the week it settled"
