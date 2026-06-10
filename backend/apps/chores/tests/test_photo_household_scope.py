"""PR-SEC-1 — photo-ref household-ownership scope.

Pre-fix, completion photo validation was prefix-only (`chores/...`): a key
under ANOTHER household's segment was accepted, persisted on the instance,
and re-signed on read — cross-household disclosure of minors' photos given a
leaked key or signed URL. The completion serializer must reject any key whose
`chores/{household_id}/` segment doesn't match the instance's household.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from factories import ChoreFactory, ChoreInstanceFactory, HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


def _instance(household):
    chore = ChoreFactory(household=household, requires_approval=True, requires_photo=True)
    profile = ProfileFactory(household=household)
    return ChoreInstanceFactory(chore=chore, assigned_to=profile)


class TestPhotoHouseholdScope:
    def test_cross_household_key_rejected(self, owner_client, household):
        other = HouseholdFactory()
        inst = _instance(household)
        foreign_key = f"chores/{other.id}/20260101120000_abc.jpg"
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": [foreign_key]},
            format="json",
        )
        assert resp.status_code == 400
        assert "photos" in resp.json()
        inst.refresh_from_db()
        assert inst.photos == []

    def test_cross_household_signed_url_rejected(self, owner_client, household):
        # The realistic leak vector: a shared/leaked signed URL of another
        # family's photo — normalize_photo_ref recovers the key from it.
        other = HouseholdFactory()
        inst = _instance(household)
        signed = f"https://bucket.s3.amazonaws.com/chores/{other.id}/20260101120000_abc.jpg?X-Amz-Sig=zzz"
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": [signed]},
            format="json",
        )
        assert resp.status_code == 400
        assert "photos" in resp.json()

    def test_own_household_key_accepted(self, owner_client, household):
        inst = _instance(household)
        key = f"chores/{household.id}/20260101120000_abc.jpg"
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": [key]},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.photos == [key]
