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


# Comfortably before every period any test in this file settles.
EXISTED_SINCE = datetime(2026, 7, 1, 9, 0, tzinfo=ZoneInfo("UTC"))


def aged_profile(**kw):
    """A profile that already existed when the settled period ran.

    ★ Needed because `Profile.created_at` is `auto_now_add`, so a bare
    `ProfileFactory()` is stamped with whatever the clock says at creation —
    the PATCHED instant inside a `patch` block, or the real wall clock outside
    one. Either way it lands AFTER the historical week these tests settle, and
    `settle_period` now (correctly) refuses to pay an empty period that closed
    before the profile existed.

    Using this helper keeps each test asserting the thing it is named for
    (boundaries, dedupe, notifications) instead of incidentally depending on
    retroactive settlement. Tests that are specifically ABOUT profile age set
    `created_at` themselves — see `TestProfileCreatedAfterPeriod`.
    """
    profile = ProfileFactory(**kw)
    Profile.objects.filter(pk=profile.pk).update(created_at=EXISTED_SINCE)
    return profile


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
        """The settled spec: an idle member levels anyway.

        ★ `created_at` is backdated deliberately. `auto_now_add` reads the
        PATCHED clock, so a bare `ProfileFactory()` here is created on TUESDAY —
        i.e. AFTER the period being settled. That made this test, which exists
        to assert the empty-denominator ruling for a member who was *present
        and idle*, silently also assert that a profile gets paid for a week it
        did not exist for. Those are different claims and only the first is the
        spec. See `TestProfileCreatedAfterPeriod`.
        """
        p = ProfileFactory()
        Profile.objects.filter(pk=p.pk).update(
            created_at=datetime(2026, 8, 3, 9, 0, tzinfo=ZoneInfo("UTC")),
        )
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
        utc_p = aged_profile(household=utc_hh)
        ny_p = aged_profile(household=ny_hh)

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
        aged_profile(household=bad)
        good_p = aged_profile(household=good)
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


class TestProfileCreatedAfterPeriod:
    """A period that CLOSED before the profile existed must not be settled.

    ★ This is not the empty-denominator case wearing a different hat, even
    though both produce `denominator == 0`. An empty denominator pays IN FULL
    by settled spec, so without the guard a profile created today is handed a
    whole `PERIOD_XP_AWARD` — which equals `XP_PER_LEVEL`, i.e. exactly one
    level — for a week it was not present for.

    Seen in production 2026-09-29: a profile created at 11:48Z was awarded 100
    XP at 12:00Z for the week of 2026-09-21 and rendered as **level 2 with no
    activity** on the screen immediately after onboarding.

    All three cases are here on purpose. A guard that simply refused to settle
    anything would satisfy the first test alone; the second and third are what
    stop it passing for the wrong reason.
    """

    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_profile_created_after_the_period_closed_is_not_settled(self, _now):
        profile = ProfileFactory(household=HouseholdFactory())
        # `created_at` is auto_now_add, so it ignores assignment at create time.
        Profile.objects.filter(pk=profile.pk).update(
            created_at=datetime(2026, 8, 18, 8, 0, tzinfo=ZoneInfo("UTC")),
        )

        run()

        assert not XPTransaction.objects.filter(profile=profile).exists()
        assert xp(profile) == 0
        assert Profile.objects.get(pk=profile.pk).current_level == 1

    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_profile_present_for_the_period_still_settles(self, _now):
        """The control — proves the guard blocks the right thing, not everything."""
        profile = ProfileFactory(household=HouseholdFactory())
        Profile.objects.filter(pk=profile.pk).update(
            created_at=datetime(2026, 8, 3, 9, 0, tzinfo=ZoneInfo("UTC")),
        )

        run()

        assert xp(profile) == PERIOD_XP_AWARD

    @patch("django.utils.timezone.now", return_value=TUESDAY)
    def test_profile_created_on_the_periods_last_day_still_settles(self, _now):
        """Boundary: the comparison is `<`, not `<=`.

        The closed period is 2026-08-10..2026-08-16. A profile created on the
        16th WAS there for part of it, so the empty-denominator ruling applies
        to it normally.
        """
        profile = ProfileFactory(household=HouseholdFactory())
        Profile.objects.filter(pk=profile.pk).update(
            created_at=datetime(2026, 8, 16, 12, 0, tzinfo=ZoneInfo("UTC")),
        )

        run()

        assert xp(profile) == PERIOD_XP_AWARD
