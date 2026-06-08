"""N+1 regression guards for the chore list endpoints (PR-PERF-1).

These assert the query count does NOT scale with the number of rows — the
guard that keeps the audited N+1s (chore `status_summary`, chore-instance
`checklist`) from creeping back when serializers are extended later. We compare
the query count at a small N against a larger N and assert they're EQUAL; the
absolute number can drift with unrelated changes, but row-proportional growth
is exactly the regression we care about.
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.chores.models import ChecklistItem, ChoreAssignment, ChoreInstance
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _count(client, url):
    with CaptureQueriesContext(connection) as ctx:
        resp = client.get(url)
        assert resp.status_code == 200, resp.content
    return len(ctx.captured_queries)


def _make_assigned_recurring_chore(household, n_assignees=2):
    """A RECURRING chore with assignees and no upcoming instance — exercises the
    `status_summary` assignee branch (a.profile.name per assignment) plus the
    latest-active lookup, i.e. the worst-case N+1 path."""
    chore = ChoreFactory(household=household)
    for i in range(n_assignees):
        ChoreAssignment.objects.create(chore=chore, profile=ProfileFactory(household=household), rotation_order=i)
    return chore


class TestChoreListQueryCount:
    def test_status_summary_does_not_scale_with_chore_count(self, owner_client, household):
        _make_assigned_recurring_chore(household)
        baseline = _count(owner_client, "/api/chores/")

        for _ in range(3):
            _make_assigned_recurring_chore(household)
        scaled = _count(owner_client, "/api/chores/")

        assert scaled == baseline, (
            f"chore list query count scaled with rows ({baseline} → {scaled}); "
            "status_summary is firing per-chore queries (N+1)"
        )


class TestChoreInstanceListQueryCount:
    def _make_instance_with_checklist(self, household, n_checklist=3):
        chore = ChoreFactory(household=household)
        for i in range(n_checklist):
            ChecklistItem.objects.create(chore=chore, description=f"step {i}", order=i)
        return ChoreInstanceFactory(
            chore=chore,
            due_date=date.today() + timedelta(days=1),
            status=ChoreInstance.Status.AWAITING_APPROVAL,
        )

    def test_checklist_does_not_scale_with_instance_count(self, owner_client, household):
        self._make_instance_with_checklist(household)
        baseline = _count(owner_client, "/api/chores/instances/")

        for _ in range(3):
            self._make_instance_with_checklist(household)
        scaled = _count(owner_client, "/api/chores/instances/")

        assert scaled == baseline, (
            f"instance list query count scaled with rows ({baseline} → {scaled}); "
            "chore.checklist_items is firing per-instance queries (N+1)"
        )
