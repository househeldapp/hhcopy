"""COPPA — profile avatars must be swept from S3 by BOTH deletion paths.

An avatar is an uploaded photograph of a child, exactly like the chore-proof
shots the S1a sweep already purges. Avatars only became real objects in the
bucket when the upload pipeline landed (before that the save 400'd, so nothing
was ever stored), which is precisely why the two sweeps had to be extended in
the same change: deleting a child while leaving their photo in the bucket is a
COPPA violation, not a cosmetic orphan.

Covers:
  - child deletion (``_delete_profile_photos`` via ``delete_profile_data``) —
    the child's own avatar, alongside their chore photos,
  - account deletion (``_delete_household_photos`` via ``delete_account_data``)
    — every profile's avatar in the household, parents included,
  - scoping: another household's avatar is never touched,
  - the erasure-failure contract (a storage error is recorded, never silent).

Storage is mocked — no real S3 writes.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.compliance.models import DataDeletionRequest
from apps.compliance.services import delete_account_data, delete_profile_data
from apps.users.models import Profile
from factories import ChoreInstanceFactory, HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db


def _avatar_key(household_id, n: int) -> str:
    return f"avatars/{household_id}/2026010100000{n}_ava{n}.jpg"


def _chore_key(household_id, n: int) -> str:
    return f"chores/{household_id}/2026010100000{n}_abc{n}.jpg"


class TestChildDeletionSweepsAvatar:
    def test_deletes_the_childs_avatar_from_s3(self, household):
        """The COPPA-critical criterion: delete a child ⇒ their photo leaves the bucket."""
        avatar = _avatar_key(household.id, 1)
        child = ProfileFactory(household=household, avatar_url=avatar)

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_profile_data(actor=household.owner, subject_profile=child)

        deleted = {c.args[0] for c in storage.delete.call_args_list}
        assert avatar in deleted

    def test_sweeps_avatar_and_chore_photos_together(self, household):
        """Both namespaces in one pass — the avatar addition doesn't displace photos."""
        avatar = _avatar_key(household.id, 1)
        photo = _chore_key(household.id, 1)
        child = ProfileFactory(household=household, avatar_url=avatar)
        inst = ChoreInstanceFactory(assigned_to=child)
        inst.photos = [photo]
        inst.save(update_fields=["photos"])

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_profile_data(actor=household.owner, subject_profile=child)

        deleted = {c.args[0] for c in storage.delete.call_args_list}
        assert deleted == {avatar, photo}

    def test_never_touches_a_sibling_or_foreign_avatar(self, household):
        """Only the subject's avatar goes — siblings and other households are untouched."""
        subject_avatar = _avatar_key(household.id, 1)
        sibling_avatar = _avatar_key(household.id, 2)
        other_household = HouseholdFactory()
        foreign_avatar = _avatar_key(other_household.id, 3)

        child = ProfileFactory(household=household, avatar_url=subject_avatar)
        ProfileFactory(household=household, avatar_url=sibling_avatar)
        ProfileFactory(household=other_household, avatar_url=foreign_avatar)

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_profile_data(actor=household.owner, subject_profile=child)

        deleted = {c.args[0] for c in storage.delete.call_args_list}
        assert deleted == {subject_avatar}

    def test_no_avatar_is_a_no_op_not_a_crash(self, household):
        """An empty avatar_url must not enqueue a bogus delete."""
        child = ProfileFactory(household=household, avatar_url="")

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_profile_data(actor=household.owner, subject_profile=child)

        assert storage.delete.call_count == 0

    def test_legacy_full_url_avatar_is_skipped(self, household):
        """A non-key value is not a storage key — skip it rather than pass garbage to S3."""
        child = ProfileFactory(household=household, avatar_url="https://example.com/old.jpg")

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_profile_data(actor=household.owner, subject_profile=child)

        assert storage.delete.call_count == 0

    def test_avatar_delete_failure_is_recorded_not_silent(self, household):
        """Erasure-failure contract parity: DB deletion completes, orphan is auditable."""
        avatar = _avatar_key(household.id, 1)
        child = ProfileFactory(household=household, avatar_url=avatar)
        child_id = child.id

        with patch("apps.chores.photo_storage.default_storage") as storage:
            storage.delete.side_effect = OSError("S3 unreachable")
            req = delete_profile_data(actor=household.owner, subject_profile=child)

        assert not Profile.objects.filter(pk=child_id).exists()
        req.refresh_from_db()
        assert req.status == DataDeletionRequest.Status.COMPLETED
        cleanup = next(e for e in req.deletion_log if e.get("step") == "s3_photo_cleanup")
        assert avatar in {f["key"] for f in cleanup["failed"]}


class TestAccountDeletionSweepsAvatars:
    def test_deletes_every_profile_avatar_in_the_household(self, household):
        """Full-account erasure sweeps all avatars — children AND parents."""
        parent_avatar = _avatar_key(household.id, 1)
        child_a_avatar = _avatar_key(household.id, 2)
        child_b_avatar = _avatar_key(household.id, 3)
        ProfileFactory(household=household, admin=True, avatar_url=parent_avatar)
        ProfileFactory(household=household, avatar_url=child_a_avatar)
        ProfileFactory(household=household, avatar_url=child_b_avatar)

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_account_data(actor=household.owner)

        deleted = {c.args[0] for c in storage.delete.call_args_list}
        assert {parent_avatar, child_a_avatar, child_b_avatar} <= deleted

    def test_does_not_sweep_another_households_avatars(self, household):
        """Tenant isolation on the sweep itself."""
        own_avatar = _avatar_key(household.id, 1)
        other_household = HouseholdFactory()
        foreign_avatar = _avatar_key(other_household.id, 2)
        ProfileFactory(household=household, avatar_url=own_avatar)
        ProfileFactory(household=other_household, avatar_url=foreign_avatar)

        with patch("apps.chores.photo_storage.default_storage") as storage:
            delete_account_data(actor=household.owner)

        deleted = {c.args[0] for c in storage.delete.call_args_list}
        assert own_avatar in deleted
        assert foreign_avatar not in deleted
