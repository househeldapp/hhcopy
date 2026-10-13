"""Sweep S-33 / S-20 — the server side of the partial-PATCH fix.

The app used to PATCH a full-create body for Pause and the Assign grid
(``name: ''`` among others) and the server rejected the blank name. The client
now sends only the changed fields. These pin that the server accepts exactly
those bodies, and — the original failure — still rejects the blank name.
"""

from __future__ import annotations

import pytest

from apps.chores.models import Chore
from apps.rewards.models import Reward
from factories import ChoreFactory, HouseholdSubscriptionFactory, ProfileFactory, RewardFactory

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _entitled(household):
    # Admin chore/reward writes sit behind the entitlement gate.
    HouseholdSubscriptionFactory(household=household, active=True)


def test_pause_body_pauses_the_chore(parent_client, household):
    chore = ChoreFactory(household=household, is_active=True)
    resp = parent_client.patch(f"/api/chores/{chore.id}/", {"is_active": False}, format="json")
    assert resp.status_code == 200, resp.content
    chore.refresh_from_db()
    assert chore.is_active is False


def test_assign_grid_body_replaces_only_the_assignments(parent_client, household):
    chore = ChoreFactory(household=household, name="Laundry")
    kid = ProfileFactory(household=household)
    resp = parent_client.patch(
        f"/api/chores/{chore.id}/",
        {"assignments": [{"profile_id": str(kid.id), "rotation_order": 0}]},
        format="json",
    )
    assert resp.status_code == 200, resp.content
    chore.refresh_from_db()
    assert chore.name == "Laundry"
    assert list(chore.assignments.values_list("profile_id", flat=True)) == [kid.id]


def test_the_old_blank_name_body_is_still_rejected(parent_client, household):
    """The failure the sweep saw: a partial update carrying name ''."""
    chore = ChoreFactory(household=household)
    resp = parent_client.patch(f"/api/chores/{chore.id}/", {"name": "", "is_active": False}, format="json")
    assert resp.status_code == 400
    assert Chore.objects.get(pk=chore.pk).is_active is True


def test_reward_pause_body_pauses_the_reward(parent_client, household):
    reward = RewardFactory(household=household, is_active=True)
    resp = parent_client.patch(f"/api/rewards/{reward.id}/", {"is_active": False}, format="json")
    assert resp.status_code == 200, resp.content
    assert Reward.objects.get(pk=reward.pk).is_active is False
