"""Correctness guard for Chore.status_summary across both compute paths.

PR-PERF-1 moved the list-endpoint computation onto queryset annotations
(`_next_upcoming_due` / `_latest_active_due`) for the N+1 fix, keeping a live-
query fallback for non-annotated access. These tests pin the 3-state semantics
on BOTH paths so the optimization can't silently change behavior.
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from apps.chores.models import Chore, ChoreAssignment, ChoreInstance
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _summary_from_list(client, chore_id):
    resp = client.get("/api/chores/")
    assert resp.status_code == 200, resp.content
    data = resp.json()
    rows = data["results"] if isinstance(data, dict) else data
    return next(r["status_summary"] for r in rows if r["id"] == str(chore_id))


class TestStatusSummaryListPath:
    """Annotated path (the list endpoint)."""

    def test_upcoming(self, owner_client, household):
        chore = ChoreFactory(household=household)
        ChoreInstanceFactory(
            chore=chore,
            due_date=date.today() + timedelta(days=3),
            status=ChoreInstance.Status.UPCOMING,
        )
        assert _summary_from_list(owner_client, chore.id) == {"state": "upcoming", "days_to_due": 3}

    def test_assigned_when_no_upcoming_instance(self, owner_client, household):
        chore = ChoreFactory(household=household)
        ChoreAssignment.objects.create(
            chore=chore, profile=ProfileFactory(household=household, name="Ada"), rotation_order=0
        )
        summary = _summary_from_list(owner_client, chore.id)
        assert summary == {"state": "assigned", "assignee_names": ["Ada"]}

    def test_needs_assignment_counts_overdue_from_latest_active(self, owner_client, household):
        chore = ChoreFactory(household=household)
        ChoreInstanceFactory(
            chore=chore,
            due_date=date.today() - timedelta(days=4),
            status=ChoreInstance.Status.INCOMPLETE,
        )
        assert _summary_from_list(owner_client, chore.id) == {
            "state": "needs_assignment",
            "days_overdue": 4,
        }

    def test_approved_future_instance_does_not_count_as_upcoming(self, owner_client, household):
        """An APPROVED future instance is excluded — chore with assignees should
        read 'assigned', not 'upcoming'."""
        chore = ChoreFactory(household=household)
        ChoreInstanceFactory(
            chore=chore,
            due_date=date.today() + timedelta(days=2),
            status=ChoreInstance.Status.APPROVED,
        )
        ChoreAssignment.objects.create(
            chore=chore, profile=ProfileFactory(household=household, name="Ben"), rotation_order=0
        )
        assert _summary_from_list(owner_client, chore.id) == {
            "state": "assigned",
            "assignee_names": ["Ben"],
        }

    def test_on_request_is_none(self, owner_client, household):
        chore = ChoreFactory(household=household, schedule_type=Chore.ScheduleType.ON_REQUEST)
        assert _summary_from_list(owner_client, chore.id) is None


class TestStatusSummaryFallbackPath:
    """Non-annotated path (direct model access, e.g. retrieve/shell)."""

    def test_fallback_matches_annotated_for_each_state(self, household):
        # upcoming
        c1 = ChoreFactory(household=household)
        ChoreInstanceFactory(chore=c1, due_date=date.today() + timedelta(days=5), status=ChoreInstance.Status.UPCOMING)
        # assigned
        c2 = ChoreFactory(household=household)
        ChoreAssignment.objects.create(
            chore=c2, profile=ProfileFactory(household=household, name="Cy"), rotation_order=0
        )
        # needs_assignment
        c3 = ChoreFactory(household=household)
        ChoreInstanceFactory(
            chore=c3, due_date=date.today() - timedelta(days=2), status=ChoreInstance.Status.INCOMPLETE
        )

        # Fetched WITHOUT the viewset annotations → exercises the live-query branch.
        assert Chore.objects.get(pk=c1.pk).status_summary == {"state": "upcoming", "days_to_due": 5}
        assert Chore.objects.get(pk=c2.pk).status_summary == {"state": "assigned", "assignee_names": ["Cy"]}
        assert Chore.objects.get(pk=c3.pk).status_summary == {"state": "needs_assignment", "days_overdue": 2}
