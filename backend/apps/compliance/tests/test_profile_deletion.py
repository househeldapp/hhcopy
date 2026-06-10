"""S1a — child-profile deletion must purge the child's photos from S3.

Closes the launch-blocker erasure gap (S1 security audit, finding #1): the
DB cascade dropped rows but left chore-completion photos (images of minors)
in the Bucketeer bucket forever. Storage is mocked — no real S3 writes.

Erasure-failure contract: an S3 delete failure must NOT block the DB
deletion and must NOT silently orphan — every key we couldn't remove is
recorded in the DataDeletionRequest log and in the immutable audit trail.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.compliance.models import ConsentAuditEntry, DataDeletionRequest
from apps.compliance.services import delete_profile_data
from factories import ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db


def _key(household_id, n: int) -> str:
    return f"chores/{household_id}/2026010100000{n}_abc{n}.jpg"


class TestProfileDeletionPhotoCleanup:
    def test_deletes_childs_photos_from_s3(self, household):
        """Every chore-photo key on the child's instances is removed from S3."""
        child = ProfileFactory(household=household)
        k1, k2 = _key(household.id, 1), _key(household.id, 2)
        inst = ChoreInstanceFactory(assigned_to=child)
        inst.photos = [k1, k2]
        inst.save(update_fields=["photos"])

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_profile_data(actor=household.owner, subject_profile=child)

        deleted = {c.args[0] for c in storage.delete.call_args_list}
        assert deleted == {k1, k2}

    def test_deletion_produces_audit_and_request_records(self, household):
        """The pipeline writes a COMPLETED DataDeletionRequest + audit entries."""
        child = ProfileFactory(household=household)
        inst = ChoreInstanceFactory(assigned_to=child)
        inst.photos = [_key(household.id, 1)]
        inst.save(update_fields=["photos"])

        with patch("apps.chores.photo_storage.default_storage"):
            req = delete_profile_data(actor=household.owner, subject_profile=child)

        req.refresh_from_db()
        assert req.status == DataDeletionRequest.Status.COMPLETED
        actions = set(ConsentAuditEntry.objects.values_list("action", flat=True))
        assert ConsentAuditEntry.Action.DELETION_REQUESTED in actions
        assert ConsentAuditEntry.Action.DELETION_COMPLETED in actions
        # The photo-cleanup outcome is recorded in the deletion log.
        steps = {entry.get("step") for entry in req.deletion_log}
        assert "s3_photo_cleanup" in steps

    def test_s3_failure_does_not_block_delete_and_is_recorded(self, household):
        """A storage error leaves the orphaned key auditable, not silent, and
        the DB erasure still completes."""
        child = ProfileFactory(household=household)
        child_id = child.id
        good, bad = _key(household.id, 1), _key(household.id, 2)
        inst = ChoreInstanceFactory(assigned_to=child)
        inst.photos = [good, bad]
        inst.save(update_fields=["photos"])

        def flaky_delete(key):
            if key == bad:
                raise OSError("S3 unreachable")

        with patch("apps.chores.photo_storage.default_storage") as storage:
            storage.delete.side_effect = flaky_delete
            req = delete_profile_data(actor=household.owner, subject_profile=child)

        # DB erasure still happened.
        assert not ProfileFactory._meta.model.objects.filter(pk=child_id).exists()
        req.refresh_from_db()
        assert req.status == DataDeletionRequest.Status.COMPLETED
        # The failed key is recorded (not silently orphaned).
        cleanup = next(e for e in req.deletion_log if e.get("step") == "s3_photo_cleanup")
        failed_keys = {f["key"] for f in cleanup["failed"]}
        assert bad in failed_keys
        assert good in cleanup["deleted"]
        # And the failure is in the immutable audit trail.
        completed = ConsentAuditEntry.objects.get(action=ConsentAuditEntry.Action.DELETION_COMPLETED)
        assert completed.scope["photo_cleanup"]["failed"]

    def test_only_our_keys_deleted_legacy_values_skipped(self, household):
        """Foreign strings / legacy full URLs are never passed to storage.delete."""
        child = ProfileFactory(household=household)
        ours = _key(household.id, 1)
        inst = ChoreInstanceFactory(assigned_to=child)
        inst.photos = [ours, "https://legacy.example/old.jpg", "other-bucket/x.jpg"]
        inst.save(update_fields=["photos"])

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_profile_data(actor=household.owner, subject_profile=child)

        called = {c.args[0] for c in storage.delete.call_args_list}
        assert called == {ours}
