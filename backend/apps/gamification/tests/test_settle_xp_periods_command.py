"""XP engine — the hourly settle command.

Covers the properties the command exists for: household-local boundaries,
self-healing on repeated ticks, and level-up notification once per level.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.core.management import call_command

from apps.chores.models import ChoreInstance
from apps.gamification.models import XPTransaction
from apps.gamification.period_xp import PERIOD_XP_AWARD
from apps.notifications.models import Notification
from apps.users.models import Profile
from factories import ChoreFactory, ChoreInstanceFactory, HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db


def run(**kw):
    call_command("settle_xp_periods", **kw)


def mk(profile, *, status, due):
    chore = ChoreFactory(household=profile.household)
    return ChoreInstanceFactory(chore=chore, assigned_to=profile, status=status, due_date=due)


def xp(profile) -> int:
    return Profile.objects.get(pk=profile.pk).total_xp


# A Tuesday, so "last week" is unambiguous.
TUESDAY = datetime(2026, 8, 18, 9, 0, tzinfo=ZoneInfo("UTC"))
LAST_WEEK_MONDAY = date(2026, 8, 10)


class TestSettleCommand:
    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_settles_the_week_that_just_closed(self, _now):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=LAST_WEEK_MONDAY)
        run()
        row = XPTransaction.objects.get(profile=p, source=XPTransaction.Source.PERIOD)
        assert row.period_start == LAST_WEEK_MONDAY
        assert xp(p) == PERIOD_XP_AWARD

    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_repeated_hourly_ticks_award_once(self, _now):
        """★ The self-healing property: safe to run every hour, all week."""
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=LAST_WEEK_MONDAY)
        for _ in range(24):
            run()
        assert xp(p) == PERIOD_XP_AWARD
        assert XPTransaction.objects.filter(profile=p, source=XPTransaction.Source.PERIOD).count() == 1

    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_inactive_profiles_are_skipped(self, _now):
        p = ProfileFactory(is_active=False)
        mk(p, status=ChoreInstance.Status.APPROVED, due=LAST_WEEK_MONDAY)
        run()
        assert not XPTransaction.objects.filter(profile=p).exists()

    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_dry_run_writes_nothing(self, _now):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=LAST_WEEK_MONDAY)
        run(dry_run=True)
        assert not XPTransaction.objects.exists()
        assert xp(p) == 0

    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_profile_with_nothing_assigned_still_levels(self, _now):
        p = ProfileFactory()
        run()
        assert xp(p) == PERIOD_XP_AWARD


class TestHouseholdLocalBoundary:
    """★ The boundary is household-local, never server-local.

    `date.today()` (UTC on Heroku) would settle the wrong week for any
    household whose local date differs from the server's at that moment.
    """

    def test_two_households_in_different_zones_settle_their_own_week(self):
        # 2026-08-17 00:30 UTC is Monday in UTC but still SUNDAY 20:30 in
        # New York — so the two households are in different weeks at the same
        # instant, and must settle different periods.
        instant = datetime(2026, 8, 17, 0, 30, tzinfo=ZoneInfo("UTC"))

        utc_hh = HouseholdFactory(timezone="UTC")
        ny_hh = HouseholdFactory(timezone="America/New_York")
        utc_p = ProfileFactory(household=utc_hh)
        ny_p = ProfileFactory(household=ny_hh)

        with patch("django.utils.timezone.now", return_value=instant):
            run()

        utc_row = XPTransaction.objects.get(profile=utc_p, source=XPTransaction.Source.PERIOD)
        ny_row = XPTransaction.objects.get(profile=ny_p, source=XPTransaction.Source.PERIOD)

        # UTC household: local Monday 2026-08-17 → open week starts 08-17, so
        # the week that just closed is 08-10.
        assert utc_row.period_start == date(2026, 8, 10)
        # New York household: still local Sunday 2026-08-16 → open week began
        # 08-10, so the week that just closed is 08-03. A server-local
        # implementation would have settled 08-10 for both.
        assert ny_row.period_start == date(2026, 8, 3)
        assert utc_row.period_start != ny_row.period_start

    def test_a_malformed_timezone_does_not_crash_the_run(self):
        """One bad stored tz must not take down every household."""
        bad = HouseholdFactory(timezone="Not/AZone")
        good = HouseholdFactory(timezone="UTC")
        ProfileFactory(household=bad)
        good_p = ProfileFactory(household=good)
        with patch("django.utils.timezone.now", return_value=TUESDAY):
            run()
        assert xp(good_p) == PERIOD_XP_AWARD


class TestLevelUpNotification:
    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_level_up_notifies_once_per_level(self, _now):
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=LAST_WEEK_MONDAY)
        for _ in range(5):
            run()
        # Split across a local so the line is short enough that pre-commit's
        # pinned ruff 0.4.4 and CI's ruff 0.15.2 format it identically — they
        # disagree about assert-with-message wrapping, and CI is the gate.
        sent = Notification.objects.filter(profile=p, type=Notification.Type.LEVEL_UP).count()
        assert sent == 1, "the per-(profile, level) dedupe key collapses hourly re-runs"

    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_no_level_up_notification_without_a_level_change(self, _now):
        """A partial week that doesn't cross a level boundary stays quiet."""
        p = ProfileFactory()
        mk(p, status=ChoreInstance.Status.APPROVED, due=LAST_WEEK_MONDAY)
        mk(p, status=ChoreInstance.Status.INCOMPLETE, due=LAST_WEEK_MONDAY)
        mk(p, status=ChoreInstance.Status.INCOMPLETE, due=LAST_WEEK_MONDAY)
        mk(p, status=ChoreInstance.Status.INCOMPLETE, due=LAST_WEEK_MONDAY)
        run()
        assert xp(p) == 25
        assert not Notification.objects.filter(profile=p, type=Notification.Type.LEVEL_UP).exists()


class TestRolloverThroughTheCommand:
    def test_late_completion_is_corrected_on_a_later_tick(self):
        """★ End-to-end: forgot it Sunday, did it Monday, level lands."""
        p = ProfileFactory(household=HouseholdFactory(timezone="UTC"))
        mk(p, status=ChoreInstance.Status.APPROVED, due=LAST_WEEK_MONDAY)
        late = mk(p, status=ChoreInstance.Status.INCOMPLETE, due=LAST_WEEK_MONDAY)

        with patch("django.utils.timezone.now", return_value=TUESDAY):
            run()
        assert xp(p) == 50
        level_at_close = Profile.objects.get(pk=p.pk).current_level

        # The child completes the forgotten chore an hour later.
        later = TUESDAY + timedelta(hours=1)
        late.status = ChoreInstance.Status.APPROVED
        late.approved_at = later
        late.save()

        with patch("django.utils.timezone.now", return_value=later):
            run()

        assert xp(p) == PERIOD_XP_AWARD
        assert Profile.objects.get(pk=p.pk).current_level == level_at_close + 1
        assert XPTransaction.objects.filter(profile=p, source=XPTransaction.Source.PERIOD_ROLLOVER).count() == 1

    def test_further_ticks_after_a_correction_change_nothing(self):
        p = ProfileFactory(household=HouseholdFactory(timezone="UTC"))
        mk(p, status=ChoreInstance.Status.APPROVED, due=LAST_WEEK_MONDAY)
        late = mk(p, status=ChoreInstance.Status.INCOMPLETE, due=LAST_WEEK_MONDAY)
        with patch("django.utils.timezone.now", return_value=TUESDAY):
            run()
        later = TUESDAY + timedelta(hours=1)
        late.status = ChoreInstance.Status.APPROVED
        late.approved_at = later
        late.save()
        with patch("django.utils.timezone.now", return_value=later):
            for _ in range(12):
                run()
        assert xp(p) == PERIOD_XP_AWARD
        assert XPTransaction.objects.filter(profile=p, source=XPTransaction.Source.PERIOD_ROLLOVER).count() == 1
