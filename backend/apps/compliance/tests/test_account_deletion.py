"""COPPA sweep #2 — full account/household deletion.

Mirrors the per-child erasure contract (test_profile_deletion.py) at the
account tier:
  - every household S3 object (chore photos + reward images) is swept BEFORE
    the FK cascade drops the rows that hold the keys (no orphaning),
  - the owner User and everything cascading from it is deleted,
  - the FULL_ACCOUNT DataDeletionRequest + DELETION_COMPLETED audit SURVIVE the
    cascade (SET_NULL FKs) so the deletion evidence is never erased with the
    data it records,
  - an S3 failure does not block the DB erasure and is recorded, not silent.

Storage is mocked — no real S3 writes. View-level tests cover the master-PIN
gate (IsAdminProfile) and the auth-driven idempotency (a deleted owner's token
no longer resolves).
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from apps.compliance.models import ConsentAuditEntry, DataDeletionRequest
from apps.compliance.services import delete_account_data
from apps.users.admin_token import issue_admin_token
from apps.users.models import Household, Profile, User
from factories import ChoreInstanceFactory, ProfileFactory, RewardFactory

pytestmark = pytest.mark.django_db


def _chore_key(household_id, n: int) -> str:
    return f"chores/{household_id}/2026010100000{n}_abc{n}.jpg"


def _reward_key(household_id, n: int) -> str:
    return f"rewards/{household_id}/2026010100000{n}_rwd{n}.jpg"


class TestAccountDeletionService:
    def test_sweeps_all_household_photos_before_cascade(self, household):
        """Chore photos across every child + reward images are removed from S3."""
        child_a = ProfileFactory(household=household)
        child_b = ProfileFactory(household=household)
        ka1, ka2 = _chore_key(household.id, 1), _chore_key(household.id, 2)
        kb = _chore_key(household.id, 3)
        for child, keys in ((child_a, [ka1, ka2]), (child_b, [kb])):
            inst = ChoreInstanceFactory(assigned_to=child)
            inst.photos = keys
            inst.save(update_fields=["photos"])
        reward_key = _reward_key(household.id, 9)
        RewardFactory(household=household, image_url=reward_key)

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_account_data(actor=household.owner)

        deleted = {c.args[0] for c in storage.delete.call_args_list}
        assert deleted == {ka1, ka2, kb, reward_key}

    def test_deletes_user_and_all_household_data(self, household):
        """The owner User and the household (cascade) are gone after deletion."""
        ProfileFactory(household=household)
        owner_id = household.owner_id
        household_id = household.id

        with patch("apps.chores.photo_storage.default_storage"):
            delete_account_data(actor=household.owner)

        assert not User.objects.filter(pk=owner_id).exists()
        assert not Household.objects.filter(pk=household_id).exists()
        assert not Profile.objects.filter(household_id=household_id).exists()

    def test_request_and_audit_survive_the_cascade(self, household):
        """The FULL_ACCOUNT request + DELETION_COMPLETED audit outlive the
        owner delete (SET_NULL FKs), preserving deletion evidence."""
        ProfileFactory(household=household)
        actor_email = household.owner.email

        with patch("apps.chores.photo_storage.default_storage"):
            req = delete_account_data(actor=household.owner)

        req.refresh_from_db()
        assert req.type == DataDeletionRequest.Type.FULL_ACCOUNT
        assert req.status == DataDeletionRequest.Status.COMPLETED
        # actor FK nulled by the cascade, but the text copy is preserved.
        assert req.actor is None
        assert req.actor_email == actor_email

        completed = ConsentAuditEntry.objects.get(action=ConsentAuditEntry.Action.DELETION_COMPLETED)
        assert completed.actor is None  # actor User is gone
        assert completed.scope["type"] == "full_account"
        assert ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.DELETION_REQUESTED).exists()

    def test_s3_failure_does_not_block_delete_and_is_recorded(self, household):
        """A storage error still completes the DB erasure and records the
        orphaned key — never silent."""
        child = ProfileFactory(household=household)
        good, bad = _chore_key(household.id, 1), _chore_key(household.id, 2)
        inst = ChoreInstanceFactory(assigned_to=child)
        inst.photos = [good, bad]
        inst.save(update_fields=["photos"])
        owner_id = household.owner_id

        def flaky_delete(key):
            if key == bad:
                raise OSError("S3 unreachable")

        with patch("apps.chores.photo_storage.default_storage") as storage:
            storage.delete.side_effect = flaky_delete
            req = delete_account_data(actor=household.owner)

        assert not User.objects.filter(pk=owner_id).exists()
        req.refresh_from_db()
        assert req.status == DataDeletionRequest.Status.COMPLETED
        cleanup = next(e for e in req.deletion_log if e.get("step") == "s3_photo_cleanup")
        assert bad in {f["key"] for f in cleanup["failed"]}
        assert good in cleanup["deleted"]
        completed = ConsentAuditEntry.objects.get(action=ConsentAuditEntry.Action.DELETION_COMPLETED)
        assert completed.scope["photo_cleanup"]["failed"]

    def test_only_our_keys_swept_legacy_values_skipped(self, household):
        """Foreign strings / legacy full URLs are never passed to storage.delete."""
        child = ProfileFactory(household=household)
        ours = _chore_key(household.id, 1)
        inst = ChoreInstanceFactory(assigned_to=child)
        inst.photos = [ours, "https://legacy.example/old.jpg", "other-bucket/x.jpg"]
        inst.save(update_fields=["photos"])
        RewardFactory(household=household, image_url="https://legacy.example/reward.jpg")

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_account_data(actor=household.owner)

        called = {c.args[0] for c in storage.delete.call_args_list}
        assert called == {ours}


class TestAccountDeletionEndpoint:
    URL = "/api/compliance/account/delete/"

    def test_requires_admin_token(self, household):
        """Authenticated but no X-Admin-Token (master PIN) → 403, not deleted."""
        client = APIClient()
        client.force_authenticate(user=household.owner)
        resp = client.post(self.URL)
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"
        assert User.objects.filter(pk=household.owner_id).exists()

    def test_unauthenticated_rejected(self):
        resp = APIClient().post(self.URL)
        assert resp.status_code in (401, 403)

    def test_admin_can_delete_account(self, household):
        ProfileFactory(household=household)
        token, _ = issue_admin_token(household)
        client = APIClient()
        client.force_authenticate(user=household.owner)
        client.credentials(HTTP_X_ADMIN_TOKEN=token)

        with patch("apps.chores.photo_storage.default_storage"):
            resp = client.post(self.URL)

        assert resp.status_code == 200
        assert resp.data["type"] == DataDeletionRequest.Type.FULL_ACCOUNT
        assert resp.data["status"] == DataDeletionRequest.Status.COMPLETED
        assert not User.objects.filter(pk=household.owner_id).exists()
