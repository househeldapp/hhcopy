"""generate_chore_instances — query-efficiency guard + behavior regression (PR-4 #2).

The set-based rewrite must (a) keep query count independent of how many chores ×
assignees the run touches (no per-row get_or_create), and (b) preserve the
existing semantics: idempotent re-runs skip duplicates, inactive profiles are
skipped, and the day-index / recurrence predicate is untouched (intentional
landmine — not exercised here beyond DAILY).
"""

from __future__ import annotations

from datetime import date, time

import pytest
from django.core.management import call_command
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.chores.models import Chore, ChoreAssignment, ChoreInstance
from factories import ChoreFactory, HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db


def _daily_chore_with_assignee(household, profile=None):
    chore = ChoreFactory(
        household=household,
        schedule_type=Chore.ScheduleType.RECURRING,
        recurrence_pattern=Chore.RecurrencePattern.DAILY,
        complete_by_time=time(9, 0),
    )
    profile = profile or ProfileFactory(household=household)
    ChoreAssignment.objects.create(chore=chore, profile=profile, rotation_order=0)
    return chore, profile


def _count_generate(target: date) -> int:
    with CaptureQueriesContext(connection) as ctx:
        call_command("generate_chore_instances", "--date", target.isoformat())
    return len(ctx.captured_queries)


class TestGenerateInstancesQueryCount:
    def test_does_not_scale_with_chore_count(self):
        hh = HouseholdFactory(timezone="UTC")
        _daily_chore_with_assignee(hh)
        # Fresh target date — every chore generates, nothing pre-exists.
        baseline = _count_generate(date(2026, 6, 16))

        for _ in range(3):
            _daily_chore_with_assignee(hh)
        # Different fresh date so all four chores generate from scratch again.
        scaled = _count_generate(date(2026, 6, 17))

        assert scaled == baseline, (
            f"generate_chore_instances query count scaled with chores ({baseline} → {scaled}); "
            "instance creation is still per-row (get_or_create N+1), not set-based"
        )


class TestGenerateInstancesBehavior:
    def test_creates_one_instance_per_assignee_per_day(self):
        hh = HouseholdFactory(timezone="UTC")
        chore, kid = _daily_chore_with_assignee(hh)
        call_command("generate_chore_instances", "--date", "2026-06-16")
        assert ChoreInstance.objects.filter(chore=chore, assigned_to=kid, due_date=date(2026, 6, 16)).count() == 1

    def test_rerun_is_idempotent(self):
        hh = HouseholdFactory(timezone="UTC")
        chore, kid = _daily_chore_with_assignee(hh)
        call_command("generate_chore_instances", "--date", "2026-06-16")
        call_command("generate_chore_instances", "--date", "2026-06-16")
        assert ChoreInstance.objects.filter(chore=chore, due_date=date(2026, 6, 16)).count() == 1

    def test_inactive_profile_skipped(self):
        hh = HouseholdFactory(timezone="UTC")
        chore, kid = _daily_chore_with_assignee(hh)
        kid.is_active = False
        kid.save(update_fields=["is_active"])
        call_command("generate_chore_instances", "--date", "2026-06-16")
        assert not ChoreInstance.objects.filter(chore=chore, assigned_to=kid).exists()

    def test_multi_day_window(self):
        hh = HouseholdFactory(timezone="UTC")
        chore, kid = _daily_chore_with_assignee(hh)
        call_command("generate_chore_instances", "--date", "2026-06-16", "--days", "3")
        assert ChoreInstance.objects.filter(chore=chore).count() == 3


class TestGenerateInstancesForChoreService:
    """The self-heal / chore-create path (generate_instances_for_chore) — same
    set-based guarantee: query count independent of the day-window size."""

    def _count_service(self, chore, start: date, end: date) -> int:
        from apps.chores.services import generate_instances_for_chore

        with CaptureQueriesContext(connection) as ctx:
            generate_instances_for_chore(chore=chore, start_date=start, end_date=end)
        return len(ctx.captured_queries)

    def test_query_count_independent_of_window(self):
        hh = HouseholdFactory(timezone="UTC")
        chore_a, _ = _daily_chore_with_assignee(hh)
        chore_b, _ = _daily_chore_with_assignee(hh)
        baseline = self._count_service(chore_a, date(2026, 6, 16), date(2026, 6, 20))  # 5 days
        scaled = self._count_service(chore_b, date(2026, 7, 1), date(2026, 7, 20))  # 20 days
        assert scaled == baseline, (
            f"generate_instances_for_chore query count scaled with the window ({baseline} → {scaled}); "
            "per-day .exists()/.create() not replaced by a batched select + bulk_create"
        )

    def test_creates_expected_instances_and_is_idempotent(self):
        from apps.chores.services import generate_instances_for_chore

        hh = HouseholdFactory(timezone="UTC")
        chore, kid = _daily_chore_with_assignee(hh)
        created, skipped = generate_instances_for_chore(
            chore=chore, start_date=date(2026, 6, 16), end_date=date(2026, 6, 18)
        )
        assert created == 3 and skipped == 0
        created2, skipped2 = generate_instances_for_chore(
            chore=chore, start_date=date(2026, 6, 16), end_date=date(2026, 6, 18)
        )
        assert created2 == 0 and skipped2 == 3
        assert ChoreInstance.objects.filter(chore=chore).count() == 3

    def test_notify_assigned_fires_for_today_only(self):
        from datetime import date as real_date

        from apps.chores.services import generate_instances_for_chore
        from apps.notifications.models import Notification

        hh = HouseholdFactory(timezone="UTC")
        chore, kid = _daily_chore_with_assignee(hh)
        today = real_date.today()
        with __import__("unittest").mock.patch("apps.chores.services.notify") as mock_notify:
            generate_instances_for_chore(chore=chore, start_date=today, end_date=today, notify_assigned=True)
        assert mock_notify.call_count == 1
        _, kwargs = mock_notify.call_args
        assert kwargs["type"] == Notification.Type.CHORE_ASSIGNED
