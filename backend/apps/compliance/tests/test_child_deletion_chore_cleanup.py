"""Child-deletion chore-orphan cleanup
(docs/sweeps/TESTEMAIL3_ASSIGNEE_BUG_RECON.md — confirmed live on testemail2).

Deleting a child profile CASCADE-deletes her ChoreAssignments and
ChoreInstances, but the compliance pipeline did no chore cleanup — a chore
assigned ONLY to that child survived as an active, zero-assignment row that
can never generate again (the generator iterates assignments) with no UI
signal. The fix deactivates solely-assigned chores inside the same
transaction as the deletion, so they surface as Paused + "Needs Assignment"
in the admin list instead of silently stranding.

  criterion 1: solely-assigned chore → deactivated, instances cleaned,
               cleanup recorded in the deletion log — no silent strand
  criterion 2: multi-assigned chore → only the child's assignment goes
               (CASCADE); the chore stays active for remaining assignees
  criterion 3: cleanup is transactional with the deletion — a failed
               deletion rolls the chore state back too
  criterion 6: the COPPA deletion flow (#494) still completes end-to-end
               (request COMPLETED, audits, photo purge) with cleanup added
"""

from __future__ import annotations

from datetime import date, timedelta
from unittest.mock import patch

import pytest

from apps.chores.models import Chore, ChoreAssignment, ChoreInstance
from apps.compliance.models import ConsentAuditEntry, DataDeletionRequest
from apps.compliance.services import delete_profile_data
from apps.users.models import Profile
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db


def _assign(chore: Chore, profile: Profile) -> ChoreAssignment:
    return ChoreAssignment.objects.create(chore=chore, profile=profile)


class TestSolelyAssignedChoreCleanup:
    def test_criterion_1_solely_assigned_chore_deactivated_not_stranded(self, household):
        child = ProfileFactory(household=household)
        chore = ChoreFactory(household=household, schedule_type=Chore.ScheduleType.RECURRING)
        _assign(chore, child)
        ChoreInstanceFactory(chore=chore, assigned_to=child, due_date=date.today())
        ChoreInstanceFactory(chore=chore, assigned_to=child, due_date=date.today() + timedelta(days=7))

        with patch("apps.chores.photo_storage.default_storage"):
            req = delete_profile_data(actor=household.owner, subject_profile=child)

        chore.refresh_from_db()
        assert chore.is_active is False, "solely-assigned chore must be deactivated, not stranded"
        assert chore.assignments.count() == 0
        assert ChoreInstance.objects.filter(chore=chore).count() == 0

        # The cleanup is recorded — auditable, never silent.
        steps = {entry.get("step") for entry in req.deletion_log}
        assert "chore_cleanup" in steps
        cleanup = next(e for e in req.deletion_log if e.get("step") == "chore_cleanup")
        assert str(chore.id) in cleanup["chores_deactivated"]

    def test_criterion_1_stale_future_instances_swept_history_kept(self, household):
        """A lingering future instance belonging to a still-existing profile
        with no assignment row can't be completed on the deactivated chore —
        sweep it. Terminal history (approved) is never touched."""
        child = ProfileFactory(household=household)
        other = ProfileFactory(household=household)
        chore = ChoreFactory(household=household, schedule_type=Chore.ScheduleType.RECURRING)
        _assign(chore, child)  # solely assigned to the child
        stale_future = ChoreInstanceFactory(
            chore=chore,
            assigned_to=other,
            due_date=date.today() + timedelta(days=3),
            status=ChoreInstance.Status.INCOMPLETE,
        )
        history = ChoreInstanceFactory(
            chore=chore,
            assigned_to=other,
            due_date=date.today() - timedelta(days=3),
            status=ChoreInstance.Status.APPROVED,
        )

        with patch("apps.chores.photo_storage.default_storage"):
            delete_profile_data(actor=household.owner, subject_profile=child)

        assert not ChoreInstance.objects.filter(pk=stale_future.pk).exists()
        assert ChoreInstance.objects.filter(pk=history.pk).exists()

    def test_criterion_2_multi_assigned_chore_keeps_other_assignees(self, household):
        child = ProfileFactory(household=household)
        sibling = ProfileFactory(household=household)
        chore = ChoreFactory(household=household, schedule_type=Chore.ScheduleType.RECURRING)
        _assign(chore, child)
        _assign(chore, sibling)
        ChoreInstanceFactory(chore=chore, assigned_to=child, due_date=date.today())
        sibling_instance = ChoreInstanceFactory(chore=chore, assigned_to=sibling, due_date=date.today())

        with patch("apps.chores.photo_storage.default_storage"):
            req = delete_profile_data(actor=household.owner, subject_profile=child)

        chore.refresh_from_db()
        assert chore.is_active is True, "multi-assigned chore must keep generating"
        assert list(chore.assignments.values_list("profile_id", flat=True)) == [sibling.id]
        assert ChoreInstance.objects.filter(pk=sibling_instance.pk).exists()
        assert not ChoreInstance.objects.filter(assigned_to_id=child.id).exists()

        cleanup = next(e for e in req.deletion_log if e.get("step") == "chore_cleanup")
        assert cleanup["chores_deactivated"] == []

    def test_criterion_3_cleanup_rolls_back_with_failed_deletion(self, household):
        """delete_profile_data is atomic — if the profile deletion fails, the
        chore deactivation must roll back with it (no partial state)."""
        child = ProfileFactory(household=household)
        chore = ChoreFactory(household=household, schedule_type=Chore.ScheduleType.RECURRING)
        _assign(chore, child)

        with (
            patch("apps.chores.photo_storage.default_storage"),
            patch.object(Profile, "delete", side_effect=RuntimeError("boom")),
            pytest.raises(RuntimeError),
        ):
            delete_profile_data(actor=household.owner, subject_profile=child)

        chore.refresh_from_db()
        assert chore.is_active is True, "rollback must restore the chore's active state"
        assert chore.assignments.filter(profile=child).exists()
        assert not DataDeletionRequest.objects.exists()

    def test_criterion_6_coppa_deletion_end_to_end_intact(self, household):
        """#494 flow unchanged: COMPLETED request, audit pair, photo purge —
        now with the chore cleanup step alongside."""
        child = ProfileFactory(household=household)
        chore = ChoreFactory(household=household, schedule_type=Chore.ScheduleType.RECURRING)
        _assign(chore, child)
        inst = ChoreInstanceFactory(chore=chore, assigned_to=child)
        inst.photos = [f"chores/{household.id}/20260101000001_abc1.jpg"]
        inst.save(update_fields=["photos"])

        with patch("apps.chores.photo_storage.default_storage") as storage:
            req = delete_profile_data(actor=household.owner, subject_profile=child)

        req.refresh_from_db()
        assert req.status == DataDeletionRequest.Status.COMPLETED
        assert not Profile.objects.filter(pk=child.pk).exists()
        storage.delete.assert_called()  # photo purge still runs

        actions = set(ConsentAuditEntry.objects.values_list("action", flat=True))
        assert ConsentAuditEntry.Action.DELETION_REQUESTED in actions
        assert ConsentAuditEntry.Action.DELETION_COMPLETED in actions

        steps = [entry.get("step") for entry in req.deletion_log]
        assert "django_cascade_delete" in steps
        assert "s3_photo_cleanup" in steps
        assert "chore_cleanup" in steps
