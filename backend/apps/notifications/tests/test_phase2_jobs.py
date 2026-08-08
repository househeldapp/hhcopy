"""Phase 2 — time-based notification jobs (Daily Check-In / Overdue / Reward Due)
plus the device-tz report endpoint and `notify_household` fan-out.

`timezone.now` is patched in `apps.notifications.scheduling` to freeze the
wall-clock the jobs read, so we can assert the local-hour gate, overdue timing,
and reward-due timing deterministically (no freezegun dependency).
"""

from __future__ import annotations

from datetime import date, datetime, time
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.core.management import call_command

from apps.chores.models import ChoreInstance
from apps.notifications.models import Notification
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
