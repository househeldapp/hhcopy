"""ChoreViewSet CRUD: open reads, admin+entitlement-gated writes."""

from __future__ import annotations

import pytest

from apps.chores.models import Chore
from apps.users.admin_token import issue_admin_token
from factories import ChoreFactory, HouseholdSubscriptionFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _entitled_admin(client, household):
    """Admin token + active subscription — required for chore writes."""
    HouseholdSubscriptionFactory(household=household, active=True)
    token, _ = issue_admin_token(household)
    client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return client


def _rows(resp):
    data = resp.json()
    return data["results"] if isinstance(data, dict) else data


class TestChoreReads:
    def test_list_returns_own_household_chores(self, owner_client, household):
        ChoreFactory(household=household, name="Dishes")
        ChoreFactory(name="Other Household Chore")  # different household
        resp = owner_client.get("/api/chores/")
        assert resp.status_code == 200
        names = {c["name"] for c in _rows(resp)}
        assert "Dishes" in names
        assert "Other Household Chore" not in names

    def test_list_open_to_authenticated_without_admin_token(self, owner_client, household):
        ChoreFactory(household=household)
        # No admin token attached — reads must still work (kids render lists).
        assert owner_client.get("/api/chores/").status_code == 200


class TestChoreWritesGated:
    def test_create_without_admin_token_forbidden(self, owner_client, household):
        resp = owner_client.post(
            "/api/chores/",
            {"name": "New Chore", "schedule_type": "recurring"},
            format="json",
        )
        assert resp.status_code in (402, 403)  # admin token or entitlement gate

    def test_create_with_admin_and_entitlement_succeeds(self, owner_client, household):
        _entitled_admin(owner_client, household)
        resp = owner_client.post(
            "/api/chores/",
            {
                "name": "Vacuum",
                "schedule_type": "recurring",
                "recurrence_pattern": "weekly",
                "recurrence_days": [0, 3],
                "reward_points": 15,
            },
            format="json",
        )
        assert resp.status_code == 201
        assert Chore.objects.filter(household=household, name="Vacuum").exists()

    def test_update_chore(self, owner_client, household):
        chore = ChoreFactory(household=household, name="Old Name")
        _entitled_admin(owner_client, household)
        resp = owner_client.patch(f"/api/chores/{chore.id}/", {"name": "New Name"}, format="json")
        assert resp.status_code == 200
        chore.refresh_from_db()
        assert chore.name == "New Name"

    def test_delete_chore(self, owner_client, household):
        chore = ChoreFactory(household=household)
        _entitled_admin(owner_client, household)
        resp = owner_client.delete(f"/api/chores/{chore.id}/")
        assert resp.status_code == 204
        assert not Chore.objects.filter(pk=chore.id).exists()
