"""Query-count regression guards for the notification scheduler jobs (PERF PR-4).

These assert the per-tick DB work does NOT scale with the number of rows the job
iterates — the guard that keeps the optimized batch lookups from regressing back
to per-row queries. We compare the query count at a small N against a larger N
and assert they're EQUAL; the absolute number can drift with unrelated changes,
but row-proportional growth is exactly the regression we care about.

`timezone.now` is patched in `apps.notifications.scheduling` (mirrors
test_phase2_jobs) so the local-hour gate is deterministic.
"""

from __future__ import annotations

from datetime import date, datetime, time
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.core.management import call_command
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.chores.models import ChoreInstance
from factories import ChoreFactory, ChoreInstanceFactory, HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db

UTC = ZoneInfo("UTC")


@pytest.fixture(autouse=True)
def _no_push():
    # The scheduler jobs send Expo push via notify(); stub the transport so the
    # query counts reflect DB work only and no real HTTP is attempted.
    with patch("apps.notifications.services.send_expo_push"):
        yield


def _at(utc_dt: datetime):
    return patch("apps.notifications.scheduling.timezone.now", return_value=utc_dt)


def _count_command(name: str, utc_dt: datetime) -> int:
    with _at(utc_dt), CaptureQueriesContext(connection) as ctx:
        call_command(name)
    return len(ctx.captured_queries)


class TestDailyCheckinReRunQueryCount:
    """#3 — after the day's check-in is delivered, a later same-day tick must
    NOT re-run a per-profile ChoreInstance.count(); the dedupe short-circuit
    makes the re-run's query count independent of profile count."""

    AT = datetime(2026, 6, 16, 8, 0, tzinfo=UTC)

    def test_rerun_after_delivery_does_not_scale_with_profile_count(self):
        hh = HouseholdFactory(timezone="UTC")
        ProfileFactory(household=hh, name="P0")

        # First tick delivers; subsequent same-day ticks should be no-ops.
        call_command_at = lambda: _count_command("send_daily_checkin", self.AT)  # noqa: E731
        with _at(self.AT):
            call_command("send_daily_checkin")
        baseline = call_command_at()

        for i in range(3):
            ProfileFactory(household=hh, name=f"P{i + 1}")
        with _at(self.AT):
            call_command("send_daily_checkin")  # deliver to the 3 new profiles
        scaled = call_command_at()

        assert scaled == baseline, (
            f"daily check-in re-run query count scaled with profiles ({baseline} → {scaled}); "
            "the per-profile count() is firing on already-delivered ticks (no dedupe short-circuit)"
        )


class TestOverdueSweepDedupeQueryCount:
    """#4 — the per-instance dedupe `.exists()` must be batched into one lookup,
    so the sweep's query count doesn't scale with the number of overdue
    instances it has to skip on a re-run."""

    def _make_overdue(self, hh, name_suffix: str):
        kid = ProfileFactory(household=hh, name=f"Kid{name_suffix}")
        chore = ChoreFactory(household=hh)
        ChoreInstanceFactory(
            chore=chore,
            assigned_to=kid,
            due_date=date(2026, 6, 16),
            due_time=time(9, 0),
            status=ChoreInstance.Status.INCOMPLETE,
        )

    def test_rerun_does_not_scale_with_overdue_instance_count(self):
        at = datetime(2026, 6, 16, 14, 0, tzinfo=UTC)
        hh = HouseholdFactory(timezone="UTC")
        self._make_overdue(hh, "0")

        # First sweep notifies (and marks one-shot); the re-run skips them all.
        with _at(at):
            call_command("sweep_overdue_chores")
        baseline = _count_command("sweep_overdue_chores", at)

        for i in range(3):
            self._make_overdue(hh, str(i + 1))
        with _at(at):
            call_command("sweep_overdue_chores")  # notify the 3 new ones
        scaled = _count_command("sweep_overdue_chores", at)

        assert scaled == baseline, (
            f"overdue sweep re-run query count scaled with overdue instances ({baseline} → {scaled}); "
            "the per-instance dedupe .exists() is not batched (N+1)"
        )
