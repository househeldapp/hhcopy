"""Critical-path tests for the chore-instance lifecycle:
complete -> approve / reject / redo / mark-incomplete, points award, and
the photo-proof completion behavior (documents the URLField limitation
behind the production photo bug).
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.chores.models import ChoreInstance
from apps.users.admin_token import issue_admin_token
from apps.users.models import Profile
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _instance(household, *, requires_approval=True, requires_photo=False, reward_points=10):
    chore = ChoreFactory(
        household=household,
        requires_approval=requires_approval,
        requires_photo=requires_photo,
        reward_points=reward_points,
    )
    profile = ProfileFactory(household=household)
    return ChoreInstanceFactory(chore=chore, assigned_to=profile)


# Push notifications hit the network; silence them across the module.
@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


class TestComplete:
    def test_complete_without_approval_awards_points(self, owner_client, household):
        inst = _instance(household, requires_approval=False, reward_points=10)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED
        assignee = Profile.objects.get(pk=inst.assigned_to_id)
        assert assignee.points_balance == 10

    def test_complete_with_approval_goes_awaiting(self, owner_client, household):
        inst = _instance(household, requires_approval=True)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.AWAITING_APPROVAL

    def test_complete_with_s3_key_succeeds(self, owner_client, household):
        # Photos are now S3 keys (from /chores/upload-photo/), stored raw on
        # the instance; signed URLs are minted on read by the serializer.
        key = f"chores/{household.id}/20260101120000_abc123.jpg"
        inst = _instance(household, requires_approval=True)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": [key]},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.photos == [key]  # raw key persisted, not a URL

    def test_complete_with_local_file_uri_rejected(self, owner_client, household):
        """A local file:// URI (or any non-our-bucket reference) is rejected
        with 400 — the completion payload only accepts S3 keys under our
        `chores/` prefix. This is the backend half of the photo-upload fix:
        the mobile app uploads first and sends a key, never a local URI."""
        inst = _instance(household, requires_approval=True, requires_photo=True)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": ["file:///var/mobile/photo.jpg"]},
            format="json",
        )
        assert resp.status_code == 400
        assert "photos" in resp.json()


class TestApproveRejectRedo:
    def _awaiting(self, household):
        inst = _instance(household, requires_approval=True)
        inst.status = ChoreInstance.Status.AWAITING_APPROVAL
        inst.save(update_fields=["status"])
        return inst

    def _admin(self, client, household):
        """Attach a valid admin token + entitlement — approve/reject require
        IsAuthenticated + IsAdminProfile + IsHouseholdEntitled."""
        from factories import HouseholdSubscriptionFactory

        HouseholdSubscriptionFactory(household=household, active=True)
        token, _ = issue_admin_token(household)
        client.credentials(HTTP_X_ADMIN_TOKEN=token)
        return client

    def test_approve_awards_points(self, owner_client, household):
        inst = self._awaiting(household)
        self._admin(owner_client, household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/approve/", {}, format="json")
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED
        assert Profile.objects.get(pk=inst.assigned_to_id).points_balance == 10

    def test_reject_sets_rejected_with_feedback(self, owner_client, household):
        inst = self._awaiting(household)
        self._admin(owner_client, household)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/reject/",
            {"feedback": "Missed a spot"},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.REJECTED
        assert inst.rejection_feedback == "Missed a spot"

    def test_redo_resets_to_incomplete(self, owner_client, household):
        inst = self._awaiting(household)
        owner_client.post(f"/api/chores/instances/{inst.id}/reject/", {"feedback": "x"}, format="json")
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/redo/", {}, format="json")
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.INCOMPLETE
        assert inst.rejection_feedback == ""

    def test_mark_incomplete_clears_completion(self, owner_client, household):
        inst = self._awaiting(household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/mark-incomplete/", {}, format="json")
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.INCOMPLETE
        assert inst.completed_at is None
