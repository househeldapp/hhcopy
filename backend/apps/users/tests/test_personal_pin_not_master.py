"""D-4 — a parent's personal PIN can never equal the master PIN.

The setup copy says the personal PIN must be "different from the master
PIN"; nothing enforced it (sweep, iOS F3). Enforced on the server in both
directions and on every path that sets one.
"""

from __future__ import annotations

import pytest

from apps.users.admin_token import issue_admin_token
from apps.users.models import MASTER_PIN_SAME_AS_PERSONAL, PERSONAL_PIN_SAME_AS_MASTER, Profile
from factories import ProfileFactory

pytestmark = pytest.mark.django_db
MASTER = "1234"  # the household fixture's master PIN


def _fresh_parent_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=issue_admin_token(household)[0])
    return api_client


def test_forced_first_parent_pin_cannot_be_the_master(api_client, household):
    parent = ProfileFactory(household=household, role=Profile.Role.ADMIN, pin="")
    api_client.force_authenticate(user=household.owner)
    resp = api_client.post(f"/api/profiles/{parent.id}/set-initial-pin/", {"pin": MASTER}, format="json")
    assert resp.status_code == 400
    assert PERSONAL_PIN_SAME_AS_MASTER in str(resp.json())
    parent.refresh_from_db()
    assert parent.pin == ""


def test_changing_a_parent_pin_to_the_master_is_refused(api_client, household):
    parent = ProfileFactory(household=household, role=Profile.Role.ADMIN)
    client = _fresh_parent_client(api_client, household)
    resp = client.patch(f"/api/profiles/{parent.id}/", {"pin": MASTER}, format="json")
    assert resp.status_code == 400
    assert PERSONAL_PIN_SAME_AS_MASTER in str(resp.json())


def test_a_different_parent_pin_is_fine(api_client, household):
    parent = ProfileFactory(household=household, role=Profile.Role.ADMIN, pin="")
    api_client.force_authenticate(user=household.owner)
    resp = api_client.post(f"/api/profiles/{parent.id}/set-initial-pin/", {"pin": "5678"}, format="json")
    assert resp.status_code == 200, resp.content


def test_a_kids_pin_is_not_restricted(api_client, household):
    kid = ProfileFactory(household=household, role=Profile.Role.MEMBER)
    client = _fresh_parent_client(api_client, household)
    resp = client.patch(f"/api/profiles/{kid.id}/", {"pin": MASTER}, format="json")
    assert resp.status_code == 200, resp.content


def test_setting_the_master_pin_to_a_parents_personal_pin_is_refused(api_client, household):
    parent = ProfileFactory(household=household, role=Profile.Role.ADMIN, pin="")
    parent.set_pin("5678")
    parent.save()
    client = _fresh_parent_client(api_client, household)
    resp = client.patch("/api/household/", {"master_pin": "5678"}, format="json")
    assert resp.status_code == 400
    assert MASTER_PIN_SAME_AS_PERSONAL in str(resp.json())
    household.refresh_from_db()
    assert household.check_master_pin(MASTER)


def test_signup_refuses_a_parent_pin_equal_to_the_master(api_client):
    resp = api_client.post(
        "/api/auth/register/",
        {
            "email": "d4@example.com",
            "password": "longenough1",
            "household_name": "D4 Family",
            "master_pin": "4321",
            "admin_profile_name": "Pat",
            "admin_pin": "4321",
        },
        format="json",
    )
    assert resp.status_code == 400
    assert PERSONAL_PIN_SAME_AS_MASTER in str(resp.json())
