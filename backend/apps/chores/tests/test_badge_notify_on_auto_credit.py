"""Sweep S-13 — a badge earned through an auto-approved chore sent nothing.

Staging: Mia's no-approval "Make Bed" created a BadgeAward but no
badge_earned Notification, while a parent-approved chore did notify. Every
single completion credited without approval now tells the kid. (The bulk
catch-ups keep their one-summary-per-kid contract; see test_bulk_*.)
"""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

import pytest

from apps.gamification.models import BadgeAward
from apps.notifications.models import Notification
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _first_completion(household):
    """A no-approval chore the kid has never done: completing it reaches tier 1."""
    chore = ChoreFactory(household=household, requires_approval=False, reward_points=0, name="Make Bed")
    kid = ProfileFactory(household=household)
    return ChoreInstanceFactory(chore=chore, assigned_to=kid)


def _badge_notes(kid):
    return Notification.objects.filter(profile=kid, type=Notification.Type.BADGE_EARNED)


def test_kid_completing_a_no_approval_chore_is_told_about_the_badge(owner_client, household):
    inst = _first_completion(household)
    resp = owner_client.post(f"/api/chores/instances/{inst.id}/complete/", {}, format="json")
    assert resp.status_code == 200, resp.content
    assert BadgeAward.objects.filter(profile=inst.assigned_to, chore=inst.chore).exists()
    note = _badge_notes(inst.assigned_to).get()
    assert "Make Bed" in note.body


def test_no_badge_no_notification(owner_client, household):
    """Control: a completion that crosses no tier says nothing."""
    inst = _first_completion(household)
    owner_client.post(f"/api/chores/instances/{inst.id}/complete/", {}, format="json")
    second = ChoreInstanceFactory(
        chore=inst.chore, assigned_to=inst.assigned_to, due_date=inst.due_date - timedelta(days=1)
    )
    resp = owner_client.post(f"/api/chores/instances/{second.id}/complete/", {}, format="json")
    assert resp.status_code == 200
    assert _badge_notes(inst.assigned_to).count() == 1
