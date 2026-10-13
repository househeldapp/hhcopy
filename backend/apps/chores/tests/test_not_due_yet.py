"""D-5 / sweep S-30 — a chore can't be completed before its day.

The Chore Chart let a parent tap a dot four days ahead: complete → 200,
auto-approved, points credited now, and tapping again → mark-incomplete 400
(approved is final). Every completion path now refuses a scheduled instance
whose due date is after the household's local today.
"""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone

from apps.chores.models import Chore, ChoreInstance
from apps.users.admin_token import issue_admin_token
from factories import ChoreFactory, ChoreInstanceFactory, HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture()
def parent(owner_client, household):
    HouseholdSubscriptionFactory(household=household, active=True)
    owner_client.credentials(HTTP_X_ADMIN_TOKEN=issue_admin_token(household)[0])
    return owner_client


def _instance(household, *, days_ahead: int, on_request: bool = False):
    chore = ChoreFactory(
        household=household,
        requires_approval=False,
        reward_points=10,
        schedule_type=Chore.ScheduleType.ON_REQUEST if on_request else Chore.ScheduleType.RECURRING,
    )
    kid = ProfileFactory(household=household, points_balance=0)
    return ChoreInstanceFactory(
        chore=chore, assigned_to=kid, due_date=timezone.now().date() + timedelta(days=days_ahead)
    )


def test_completing_a_future_chore_is_refused_and_credits_nothing(owner_client, household):
    inst = _instance(household, days_ahead=4)
    resp = owner_client.post(f"/api/chores/instances/{inst.id}/complete/", {}, format="json")
    assert resp.status_code == 400
    assert "Not due yet" in str(resp.json())
    inst.refresh_from_db()
    assert inst.status != ChoreInstance.Status.APPROVED
    inst.assigned_to.refresh_from_db()
    assert inst.assigned_to.points_balance == 0


def test_todays_chore_still_completes(owner_client, household):
    inst = _instance(household, days_ahead=0)
    resp = owner_client.post(f"/api/chores/instances/{inst.id}/complete/", {}, format="json")
    assert resp.status_code == 200, resp.content


def test_an_overdue_chore_still_completes(owner_client, household):
    inst = _instance(household, days_ahead=-3)
    resp = owner_client.post(f"/api/chores/instances/{inst.id}/complete/", {}, format="json")
    assert resp.status_code == 200, resp.content


def test_an_on_request_chore_can_be_finished_before_its_deadline(owner_client, household):
    inst = _instance(household, days_ahead=2, on_request=True)
    resp = owner_client.post(f"/api/chores/instances/{inst.id}/complete/", {}, format="json")
    assert resp.status_code == 200, resp.content


def test_parent_catch_up_refuses_future_chores(parent, household):
    inst = _instance(household, days_ahead=1)
    resp = parent.post("/api/chores/instances/bulk-complete/", {"instance_ids": [str(inst.id)]}, format="json")
    assert resp.status_code == 400
    assert "Not due yet" in str(resp.json())


def test_kid_mark_all_refuses_future_chores(owner_client, household):
    inst = _instance(household, days_ahead=1)
    resp = owner_client.post("/api/chores/instances/bulk-submit/", {"instance_ids": [str(inst.id)]}, format="json")
    assert resp.status_code == 400
    assert "Not due yet" in str(resp.json())


def test_today_is_the_households_today_not_utcs(owner_client, household):
    """At 23:30 UTC it is already tomorrow in Auckland: a chore due 'UTC
    tomorrow' is due today there and must complete."""
    household.timezone = "Pacific/Auckland"
    household.save(update_fields=["timezone"])
    late_utc = timezone.now().replace(hour=23, minute=30, second=0, microsecond=0)
    with patch("django.utils.timezone.now", return_value=late_utc):
        inst = _instance(household, days_ahead=1)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/complete/", {}, format="json")
    assert resp.status_code == 200, resp.content
