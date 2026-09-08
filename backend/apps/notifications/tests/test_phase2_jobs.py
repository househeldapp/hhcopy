"""Phase 2 — time-based notification jobs (Daily Check-In / Overdue / Reward Due)
plus the device-tz report endpoint and `notify_household` fan-out.

`timezone.now` is patched in `apps.notifications.scheduling` to freeze the
wall-clock the jobs read, so we can assert the local-hour gate, overdue timing,
and reward-due timing deterministically (no freezegun dependency).
"""

from __future__ import annotations

from datetime import date, datetime, time
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.core.management import call_command
from django.test import override_settings

from apps.chores.models import ChoreInstance
from apps.notifications.models import Notification
from apps.notifications.scheduling import household_checkin_hour
from apps.rewards.models import Redemption
from factories import (
    ChoreFactory,
    ChoreInstanceFactory,
    HouseholdFactory,
    ProfileFactory,
    RedemptionFactory,
)

pytestmark = pytest.mark.django_db

UTC = ZoneInfo("UTC")


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


def _at(utc_dt: datetime):
    """Freeze the wall-clock the jobs read (UTC instant)."""
    return patch("apps.notifications.scheduling.timezone.now", return_value=utc_dt)


def _instance(household, profile, *, due_date, due_time, status=ChoreInstance.Status.INCOMPLETE, name=None):
    # name=None → let ChoreFactory's unique Sequence apply (the
    # unique_active_chore_name_per_household constraint rejects dupes).
    chore = ChoreFactory(household=household, **({"name": name} if name else {}))
    return ChoreInstanceFactory(chore=chore, assigned_to=profile, due_date=due_date, due_time=due_time, status=status)


# ---------------------------------------------------------------------------
# Daily Check-In
# ---------------------------------------------------------------------------
class TestDailyCheckin:
    def _run(self, household, utc_dt):
        with _at(utc_dt):
            call_command("send_daily_checkin")

    def test_zero_renders_no_chores(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        self._run(hh, datetime(2026, 6, 16, 8, 0, tzinfo=UTC))
        n = Notification.objects.get(profile=kid, type=Notification.Type.DAILY_OVERVIEW)
        assert n.title == "Daily Check-In"  # Kids 1.3: no child name on kid-bound titles
        assert n.body == "You have no chores due today."

    def test_exactly_one(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=time(9, 0))
        self._run(hh, datetime(2026, 6, 16, 8, 0, tzinfo=UTC))
        assert Notification.objects.get(profile=kid).body == "You have 1 chore due today."

    def test_many(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Ada")
        for _ in range(3):
            _instance(hh, kid, due_date=date(2026, 6, 16), due_time=time(9, 0))
        self._run(hh, datetime(2026, 6, 16, 8, 0, tzinfo=UTC))
        assert Notification.objects.get(profile=kid).body == "You have 3 chores due today."

    def test_awaiting_approval_not_counted(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(
            hh, kid, due_date=date(2026, 6, 16), due_time=time(9, 0), status=ChoreInstance.Status.AWAITING_APPROVAL
        )
        self._run(hh, datetime(2026, 6, 16, 8, 0, tzinfo=UTC))
        assert Notification.objects.get(profile=kid).body == "You have no chores due today."

    def test_before_send_hour_does_not_fire(self):
        # DATA_INTEGRITY #5: the gate is now `local hour >= send_hour`, so only
        # the pre-morning hours skip. 07:00 (< 8) must not fire.
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        self._run(hh, datetime(2026, 6, 16, 7, 0, tzinfo=UTC))  # 7am, before 8
        assert not Notification.objects.filter(profile=kid).exists()

    def test_late_tick_after_send_hour_still_fires(self):
        """DATA_INTEGRITY #5 self-heal: if the 08:00 cron tick is missed/drifts,
        the next hourly run at-or-after the send-hour still delivers that day
        (the strict `== 8` gate dropped it entirely)."""
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        self._run(hh, datetime(2026, 6, 16, 9, 0, tzinfo=UTC))  # 9am, 8am tick missed
        assert Notification.objects.filter(profile=kid, type=Notification.Type.DAILY_OVERVIEW).count() == 1

    def test_dedupe_once_per_day(self):
        # With the >= gate every hour from 8am on would fire; the per-day dedupe
        # key collapses them to one — including across different hours.
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        self._run(hh, datetime(2026, 6, 16, 8, 0, tzinfo=UTC))
        self._run(hh, datetime(2026, 6, 16, 9, 0, tzinfo=UTC))  # later same-day tick
        assert Notification.objects.filter(profile=kid, type=Notification.Type.DAILY_OVERVIEW).count() == 1

    def test_local_morning_gate_non_utc(self):
        """A New York household skips before its local 08:00 and fires at/after
        it: 07:00 EDT (11:00 UTC) skips, 08:00 EDT (12:00 UTC) fires."""
        hh = HouseholdFactory(timezone="America/New_York")
        kid = ProfileFactory(household=hh, name="Sam")
        self._run(hh, datetime(2026, 6, 16, 11, 0, tzinfo=UTC))  # 07:00 EDT — skip
        assert not Notification.objects.filter(profile=kid).exists()
        self._run(hh, datetime(2026, 6, 16, 12, 0, tzinfo=UTC))  # 08:00 EDT — fire
        assert Notification.objects.filter(profile=kid).exists()

    # ---- UR #3: per-household daily_checkin_hour --------------------------

    def test_per_household_send_hour_beats_global(self):
        """An early-riser household (hour=6) fires at local 06:00 while a
        default household (8) at the same instant stays quiet."""
        early = HouseholdFactory(timezone="UTC", daily_checkin_hour=6)
        early_kid = ProfileFactory(household=early, name="Sam")
        default = HouseholdFactory(timezone="UTC")  # daily_checkin_hour default 8
        default_kid = ProfileFactory(household=default, name="Ida")
        self._run(early, datetime(2026, 6, 16, 6, 0, tzinfo=UTC))
        assert Notification.objects.filter(profile=early_kid).exists()
        assert not Notification.objects.filter(profile=default_kid).exists()

    def test_late_send_hour_gates_past_default(self):
        """hour=10 must NOT fire at 08:00 or 09:00 (the old global would
        have); fires at 10:00. Dedupe still collapses later ticks."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=10)
        kid = ProfileFactory(household=hh, name="Sam")
        self._run(hh, datetime(2026, 6, 16, 8, 0, tzinfo=UTC))
        self._run(hh, datetime(2026, 6, 16, 9, 0, tzinfo=UTC))
        assert not Notification.objects.filter(profile=kid).exists()
        self._run(hh, datetime(2026, 6, 16, 10, 0, tzinfo=UTC))
        self._run(hh, datetime(2026, 6, 16, 11, 0, tzinfo=UTC))  # dedupe check
        assert Notification.objects.filter(profile=kid, type=Notification.Type.DAILY_OVERVIEW).count() == 1

    def test_per_household_hour_respects_timezone(self):
        """hour=7 in New York: 06:00 EDT (10:00 UTC) skips, 07:00 EDT
        (11:00 UTC) fires — per-household hour composes with household tz."""
        hh = HouseholdFactory(timezone="America/New_York", daily_checkin_hour=7)
        kid = ProfileFactory(household=hh, name="Sam")
        self._run(hh, datetime(2026, 6, 16, 10, 0, tzinfo=UTC))
        assert not Notification.objects.filter(profile=kid).exists()
        self._run(hh, datetime(2026, 6, 16, 11, 0, tzinfo=UTC))
        assert Notification.objects.filter(profile=kid).exists()


# ---------------------------------------------------------------------------
# Chore Overdue
# ---------------------------------------------------------------------------
class TestOverdueSweep:
    def _run(self, utc_dt):
        with _at(utc_dt):
            call_command("sweep_overdue_chores")

    def test_single_overdue(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=time(9, 0), name="Dishes")
        self._run(datetime(2026, 6, 16, 14, 0, tzinfo=UTC))
        n = Notification.objects.get(profile=kid, type=Notification.Type.CHORE_OVERDUE)
        assert n.title == "Missed Deadline"  # Kids 1.3: no child name on kid-bound titles
        assert n.body == '"Dishes" was due today at 9:00 AM and is now overdue.'

    def test_sentinel_excluded(self):
        hh = HouseholdFactory(timezone="UTC")
        real_kid = ProfileFactory(household=hh, name="Sam")
        sentinel_kid = ProfileFactory(household=hh, name="Ada")
        _instance(hh, real_kid, due_date=date(2026, 6, 16), due_time=time(23, 0), name="Trash")
        _instance(hh, sentinel_kid, due_date=date(2026, 6, 16), due_time=time(23, 59), name="Bed")
        self._run(datetime(2026, 6, 16, 23, 59, 59, tzinfo=UTC))
        assert Notification.objects.filter(profile=real_kid, type=Notification.Type.CHORE_OVERDUE).exists()
        assert not Notification.objects.filter(profile=sentinel_kid).exists()

    def test_many_uses_earliest_time(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=time(9, 0), name="A")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=time(9, 30), name="B")
        self._run(datetime(2026, 6, 16, 10, 0, tzinfo=UTC))
        # One visible push; earliest time; both instances marked one-shot.
        unread = Notification.objects.filter(profile=kid, type=Notification.Type.CHORE_OVERDUE, is_read=False)
        assert unread.count() == 1
        msg = unread.first()
        assert msg is not None
        assert msg.body == "2 chores were due today at 9:00 AM and are now overdue."
        assert Notification.objects.filter(profile=kid, type=Notification.Type.CHORE_OVERDUE).count() == 2

    def test_one_shot_no_renag(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=time(9, 0))
        self._run(datetime(2026, 6, 16, 14, 0, tzinfo=UTC))
        self._run(datetime(2026, 6, 16, 15, 0, tzinfo=UTC))  # next hour, still overdue
        assert Notification.objects.filter(profile=kid, type=Notification.Type.CHORE_OVERDUE).count() == 1

    def test_approved_not_overdue(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=time(9, 0), status=ChoreInstance.Status.APPROVED)
        self._run(datetime(2026, 6, 16, 14, 0, tzinfo=UTC))
        assert not Notification.objects.filter(profile=kid).exists()


# ---------------------------------------------------------------------------
# Shared send-hour resolution
# ---------------------------------------------------------------------------
class TestHouseholdCheckinHour:
    """`send_daily_checkin` and `sweep_missed_yesterday` are specified to fire
    at the SAME hour, so they resolve it through one helper. These cover the
    fallback ladder the commands themselves can't reach (the column is
    non-nullable, so a NULL row can only be simulated here)."""

    def test_household_value_wins(self):
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=6)
        assert household_checkin_hour(hh) == 6

    def test_falls_back_to_the_setting_when_unset(self):
        stub = SimpleNamespace(daily_checkin_hour=None)
        with override_settings(DAILY_CHECKIN_HOUR=9):
            assert household_checkin_hour(stub) == 9

    def test_falls_back_to_eight_when_nothing_is_configured(self):
        # DAILY_CHECKIN_HOUR is not declared in settings today, so the bottom
        # of the ladder is what actually runs in prod. Patching the module's
        # settings reference with an empty namespace pins that rung explicitly,
        # rather than relying on the real settings staying silent forever.
        stub = SimpleNamespace(daily_checkin_hour=None)
        with patch("apps.notifications.scheduling.settings", SimpleNamespace()):
            assert household_checkin_hour(stub) == 8

    def test_both_jobs_read_the_same_hour(self):
        """The invariant the helper exists for: whatever the check-in resolves
        to is what the missed-yesterday gate uses. A 6am household gets both at
        6am — neither at the 8am default."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=6)
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=time(23, 59), name="Dishes")
        with _at(datetime(2026, 6, 17, 5, 0, tzinfo=UTC)):
            call_command("send_daily_checkin")
            call_command("sweep_missed_yesterday")
        assert not Notification.objects.filter(profile=kid).exists()
        with _at(datetime(2026, 6, 17, 6, 0, tzinfo=UTC)):
            call_command("send_daily_checkin")
            call_command("sweep_missed_yesterday")
        assert Notification.objects.filter(profile=kid, type=Notification.Type.DAILY_OVERVIEW).exists()
        assert Notification.objects.filter(profile=kid, type=Notification.Type.CHORE_OVERDUE).exists()


# ---------------------------------------------------------------------------
# Missed Yesterday (the 23:59 sentinel's morning overdue notice)
# ---------------------------------------------------------------------------
class TestMissedYesterdaySweep:
    """The companion pass to TestOverdueSweep, for chores with NO explicit
    deadline. Every test here pairs its negative with a positive control, so a
    filter that silently matches nothing can't read as a pass — the whole
    finding behind this command is that the obvious one-line version of it
    delivers zero notifications in production.
    """

    SENTINEL = time(23, 59)

    def _run(self, utc_dt):
        with _at(utc_dt):
            call_command("sweep_missed_yesterday")

    def _overdue(self, profile):
        return Notification.objects.filter(profile=profile, type=Notification.Type.CHORE_OVERDUE)

    def test_fires_the_morning_after(self):
        """Positive control for the whole command: a sentinel chore missed on
        the 16th notifies at the 17th's local check-in hour, naming the chore
        and NOT naming a time (nobody chose 23:59)."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="Dishes")
        self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))
        n = self._overdue(kid).get()
        assert n.title == "Missed Deadline"
        assert n.body == '"Dishes" was due yesterday and is now overdue.'
        assert "11:59" not in n.body and "PM" not in n.body

    def test_does_not_fire_at_midnight(self):
        """The edge the same-day sweep was built to dodge. 00:00 local on the
        17th is when the chore BECOMES overdue and the worst hour to push;
        nothing may fire until the check-in hour. Positive control: the same
        instance, same local day, at 08:00."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="Dishes")
        self._run(datetime(2026, 6, 17, 0, 0, tzinfo=UTC))
        assert not self._overdue(kid).exists()
        self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))
        assert self._overdue(kid).exists()

    def test_ignores_due_dates_older_than_yesterday(self):
        """The backlog cutoff, and the reason no deploy-date constant is
        needed: a 2-day-old miss is never reported. Positive control: a
        yesterday-dated miss for the same kid in the same run does fire, so the
        run itself is provably working."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        kid = ProfileFactory(household=hh, name="Sam")
        stale = _instance(hh, kid, due_date=date(2026, 6, 10), due_time=self.SENTINEL, name="Old")
        fresh = _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="New")
        self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))
        n = self._overdue(kid).get()
        assert n.body == '"New" was due yesterday and is now overdue.'
        assert n.data["chore_instance_ids"] == [str(fresh.id)]
        assert str(stale.id) not in n.data["chore_instance_ids"]

    def test_explicit_time_chores_left_to_the_same_day_sweep(self):
        """No overlap: this pass owns 23:59 and nothing else. A chore due
        yesterday at 9am is this sweep's business to ignore — the same-day
        sweep already reported it on the day. Positive control: the sentinel
        sibling in the same household fires."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        explicit_kid = ProfileFactory(household=hh, name="Ada")
        sentinel_kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, explicit_kid, due_date=date(2026, 6, 16), due_time=time(9, 0), name="Trash")
        _instance(hh, sentinel_kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="Bed")
        self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))
        assert not self._overdue(explicit_kid).exists()
        assert self._overdue(sentinel_kid).exists()

    def test_does_not_double_notify_what_the_same_day_sweep_claimed(self):
        """★ The shared `chore_overdue:{id}` key namespace, exercised end to
        end across BOTH commands. A chore due at 9am is reported by the
        same-day sweep; a parent then edits its complete-by time to the 23:59
        default, which drops it into this sweep's filter the next morning. The
        shared key is the only thing standing between that and a second
        notification for one miss. Positive control: an untouched sentinel
        chore for the same kid does fire in that same run."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        kid = ProfileFactory(household=hh, name="Sam")
        edited = _instance(hh, kid, due_date=date(2026, 6, 16), due_time=time(9, 0), name="Trash")
        with _at(datetime(2026, 6, 16, 14, 0, tzinfo=UTC)):
            call_command("sweep_overdue_chores")
        assert self._overdue(kid).count() == 1
        # Parent edits the chore's complete-by time back to "no deadline".
        ChoreInstance.objects.filter(pk=edited.pk).update(due_time=self.SENTINEL)
        untouched = _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="Bed")

        self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))

        # Exactly one NEW notification, and it is about the untouched chore only.
        assert self._overdue(kid).count() == 2
        newest = self._overdue(kid).order_by("-created_at").first()
        assert newest is not None
        assert newest.body == '"Bed" was due yesterday and is now overdue.'
        assert newest.data["chore_instance_ids"] == [str(untouched.id)]

    def test_drifted_tick_self_heals_later_the_same_day(self):
        """The `>=` gate, not `==`. This pass is one-shot AND yesterday-only,
        so a tick that misses 08:00 has no second chance tomorrow — 11:00 must
        still deliver. Positive control: the 07:00 run before the send hour
        proves the gate is real and not just absent."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="Dishes")
        self._run(datetime(2026, 6, 17, 7, 0, tzinfo=UTC))  # before the hour
        assert not self._overdue(kid).exists()
        self._run(datetime(2026, 6, 17, 11, 0, tzinfo=UTC))  # 08:00 tick dropped
        assert self._overdue(kid).count() == 1

    def test_one_shot_no_renag_across_hourly_ticks(self):
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="Dishes")
        self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))
        self._run(datetime(2026, 6, 17, 9, 0, tzinfo=UTC))
        self._run(datetime(2026, 6, 17, 10, 0, tzinfo=UTC))
        assert self._overdue(kid).count() == 1

    def test_many_are_grouped_into_one_push(self):
        """Grouping + silent markers, same contract as the same-day sweep: one
        visible row for the group, every instance marked one-shot."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        kid = ProfileFactory(household=hh, name="Sam")
        for name in ("Bed", "Dishes", "Laundry"):
            _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name=name)
        self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))
        unread = self._overdue(kid).filter(is_read=False)
        assert unread.count() == 1
        msg = unread.first()
        assert msg is not None
        assert msg.body == "3 chores were due yesterday and are now overdue."
        assert msg.data["count"] == 3
        assert self._overdue(kid).count() == 3  # 1 visible + 2 silent markers
        # A second tick must add nothing, in either row class.
        self._run(datetime(2026, 6, 17, 9, 0, tzinfo=UTC))
        assert self._overdue(kid).count() == 3

    def test_completed_chores_are_not_overdue(self):
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        done_kid = ProfileFactory(household=hh, name="Ada")
        owed_kid = ProfileFactory(household=hh, name="Sam")
        _instance(
            hh,
            done_kid,
            due_date=date(2026, 6, 16),
            due_time=self.SENTINEL,
            status=ChoreInstance.Status.APPROVED,
            name="Done",
        )
        _instance(hh, owed_kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="Owed")
        self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))
        assert not self._overdue(done_kid).exists()
        assert self._overdue(owed_kid).exists()

    def test_send_hour_and_yesterday_are_household_local(self):
        """Both the gate and "yesterday" are household-local, not UTC. At
        11:00 UTC a New York household (07:00 EDT, hour=7) is before its send
        hour; at 12:00 UTC (08:00 EDT) it fires — and the chore it reports is
        the one dated by ITS local yesterday."""
        hh = HouseholdFactory(timezone="America/New_York", daily_checkin_hour=8)
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="Dishes")
        self._run(datetime(2026, 6, 17, 11, 0, tzinfo=UTC))
        assert not self._overdue(kid).exists()
        self._run(datetime(2026, 6, 17, 12, 0, tzinfo=UTC))
        assert self._overdue(kid).count() == 1

    @pytest.mark.django_db(transaction=True)
    def test_push_failure_leaves_the_group_intact_for_retry(self):
        """★ The deliberate divergence from sweep_overdue_chores. On a push
        failure notify() drops the deduped row so the next run can retry. If we
        wrote the silent markers anyway, the other two chores in this group
        would be flagged one-shot with no notification ever sent, and the retry
        would report only the representative. Nothing may be written.

        Positive control: the retry on the next tick sends the FULL group of 3,
        not a 1-chore message.

        ★ `transaction=True` is LOAD-BEARING here, not tidiness. Since the Expo
        send moved to `transaction.on_commit`, this contract only holds under
        autocommit — where Django runs the callback inline, so notify() still
        knows the send failed and can return None. The ordinary `django_db`
        fixture wraps each test in a transaction that never commits, so the
        callback would not run inside the test body and the sweep would write
        the markers this test forbids. Scheduled commands DO run in autocommit
        in production, so this marker is what makes the test match production
        instead of the test harness. ★ Corollary: never wrap one of these
        commands in `transaction.atomic` — it would silently strand markers.
        """
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        kid = ProfileFactory(household=hh, name="Sam")
        for name in ("Bed", "Dishes", "Laundry"):
            _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name=name)

        with patch("apps.notifications.services.send_expo_push", return_value=False):
            self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))
        assert self._overdue(kid).count() == 0, "a failed push must strand no marker rows"

        self._run(datetime(2026, 6, 17, 9, 0, tzinfo=UTC))
        visible = self._overdue(kid).filter(is_read=False).get()
        assert visible.body == "3 chores were due yesterday and are now overdue."
        assert self._overdue(kid).count() == 3

    def test_parents_are_not_notified(self):
        """Assignee-only, matching the same-day sweep. Adding parents is one
        notify_admins call — deliberately not made."""
        hh = HouseholdFactory(timezone="UTC", daily_checkin_hour=8)
        parent = ProfileFactory(household=hh, name="Pat", role="admin")
        kid = ProfileFactory(household=hh, name="Sam")
        _instance(hh, kid, due_date=date(2026, 6, 16), due_time=self.SENTINEL, name="Dishes")
        self._run(datetime(2026, 6, 17, 8, 0, tzinfo=UTC))
        assert self._overdue(kid).count() == 1
        assert not Notification.objects.filter(profile=parent).exists()


# ---------------------------------------------------------------------------
# Reward Due
# ---------------------------------------------------------------------------
class TestRewardDue:
    def _redemption(self, hh, kid, **kw):
        defaults = {
            "reward__household": hh,
            "reward__name": "Movie Night",
            "profile": kid,
            "status": Redemption.Status.APPROVED,
            "scheduled_date": date(2026, 6, 16),
            "scheduled_time": time(9, 0),
            "delivered_at": None,
        }
        defaults.update(kw)
        return RedemptionFactory(**defaults)

    def _run(self, utc_dt):
        with _at(utc_dt):
            call_command("send_due_rewards")

    def test_reached(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam", points_balance=100)
        self._redemption(hh, kid)
        self._run(datetime(2026, 6, 16, 10, 0, tzinfo=UTC))
        n = Notification.objects.get(profile=kid, type=Notification.Type.REWARD_DUE)
        assert n.title == "Reward Due"  # Kids 1.3: no child name on kid-bound titles
        assert n.body == '"Movie Night" is scheduled for now.'
        kid.refresh_from_db()
        assert kid.points_balance == 100  # reminder only — no point movement

    def test_not_before_scheduled_time(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        self._redemption(hh, kid, scheduled_time=time(12, 0))
        self._run(datetime(2026, 6, 16, 10, 0, tzinfo=UTC))
        assert not Notification.objects.filter(profile=kid).exists()

    def test_delivered_skipped(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        self._redemption(hh, kid, delivered_at=datetime(2026, 6, 16, 9, 30, tzinfo=UTC))
        self._run(datetime(2026, 6, 16, 10, 0, tzinfo=UTC))
        assert not Notification.objects.filter(profile=kid).exists()

    def test_not_approved_skipped(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        self._redemption(hh, kid, status=Redemption.Status.PENDING)
        self._run(datetime(2026, 6, 16, 10, 0, tzinfo=UTC))
        assert not Notification.objects.filter(profile=kid).exists()

    def test_auto_fulfilled_skipped(self):
        """Reward Delivery re-arch regression: a no-approval reward is created
        FULFILLED + delivered_at at purchase. Even with a scheduled_date it must
        not trigger a due reminder — the job's triple
        (status=APPROVED AND scheduled_date NOT NULL AND delivered_at NULL)
        excludes it on both the status and delivered_at clauses."""
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        self._redemption(
            hh,
            kid,
            status=Redemption.Status.FULFILLED,
            delivered_at=datetime(2026, 6, 16, 8, 0, tzinfo=UTC),
        )
        self._run(datetime(2026, 6, 16, 10, 0, tzinfo=UTC))
        assert not Notification.objects.filter(profile=kid).exists()

    def test_once_dedupe(self):
        hh = HouseholdFactory(timezone="UTC")
        kid = ProfileFactory(household=hh, name="Sam")
        self._redemption(hh, kid)
        self._run(datetime(2026, 6, 16, 10, 0, tzinfo=UTC))
        self._run(datetime(2026, 6, 16, 11, 0, tzinfo=UTC))
        assert Notification.objects.filter(profile=kid, type=Notification.Type.REWARD_DUE).count() == 1


# ---------------------------------------------------------------------------
# notify_household fan-out
# ---------------------------------------------------------------------------
class TestNotifyHousehold:
    def test_includes_parents_and_kids(self):
        from apps.notifications.services import notify_household

        hh = HouseholdFactory(timezone="UTC")
        parent = ProfileFactory(household=hh, admin=True, name="Mom")
        kid = ProfileFactory(household=hh, name="Sam")
        notify_household(hh, type=Notification.Type.CUSTOM_ALERT, title="Hi", body="Body")
        assert Notification.objects.filter(profile=parent).exists()
        assert Notification.objects.filter(profile=kid).exists()

    def test_drops_notifications_disabled(self):
        from apps.notifications.services import notify_household

        hh = HouseholdFactory(timezone="UTC")
        muted = ProfileFactory(household=hh, name="Sam", notifications_enabled=False)
        notify_household(hh, type=Notification.Type.CUSTOM_ALERT, title="Hi", body="Body")
        assert not Notification.objects.filter(profile=muted).exists()


# ---------------------------------------------------------------------------
# Device-tz report endpoint
# ---------------------------------------------------------------------------
class TestReportTimezone:
    URL = "/api/household/timezone/"

    def test_valid_tz_sets(self, auth_client, household):
        resp = auth_client.post(self.URL, {"timezone": "America/New_York"}, format="json")
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.timezone == "America/New_York"

    def test_invalid_tz_rejected(self, auth_client, household):
        resp = auth_client.post(self.URL, {"timezone": "Not/AZone"}, format="json")
        assert resp.status_code == 400
        household.refresh_from_db()
        assert household.timezone == "UTC"

    def test_missing_field_rejected(self, auth_client, household):
        resp = auth_client.post(self.URL, {}, format="json")
        assert resp.status_code == 400

    def test_requires_auth(self, api_client):
        resp = api_client.post(self.URL, {"timezone": "UTC"}, format="json")
        assert resp.status_code in (401, 403)
