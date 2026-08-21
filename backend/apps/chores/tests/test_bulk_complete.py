"""PR-CATCHUP backend — bulk-complete endpoint + server-side proof validation.

The catch-up popup marks a group of overdue instances complete in ONE
admin-authorized, atomic request. CATCHUP-BATCH (Bryson option d): a
parent-initiated catch-up is implicit approval, so EVERY instance —
approval-required or not — direct-credits via _credit_completion; no
AWAITING_APPROVAL rows are created and the approver-XP bonus (approve()-only)
never fires. Photo/checklist-required instances stay INCLUDED — the parent's
catch-up substitutes for proof (photo option (b), Bryson). Pushes: one admin
summary + ONE summary per credited kid, never a per-instance fan-out. The
single-instance complete path keeps its server-side photo/checklist
validation; the bulk path is exempt by construction (admin authz).

Sits on the approved-is-final + one-credit-per-instance floor (PR-INTEGRITY).
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.chores.models import ChecklistItem, ChoreInstance
from apps.notifications.models import Notification
from apps.users.admin_token import issue_admin_token
from apps.users.models import Profile
from factories import ChoreFactory, ChoreInstanceFactory, HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db

BULK_URL = "/api/chores/instances/bulk-complete/"


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture()
def admin_client(owner_client, household):
    from factories import HouseholdSubscriptionFactory

    HouseholdSubscriptionFactory(household=household, active=True)
    token, _ = issue_admin_token(household)
    owner_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return owner_client


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


def _instances(household, n, *, requires_approval=False, requires_photo=False, points=10):
    chore = ChoreFactory(
        household=household,
        requires_approval=requires_approval,
        requires_photo=requires_photo,
        reward_points=points,
    )
    profile = ProfileFactory(household=household)
    return [ChoreInstanceFactory(chore=chore, assigned_to=profile, due_date=f"2026-05-{10 + i:02d}") for i in range(n)]


class TestBulkComplete:
    def test_parent_catchup_direct_credits_approval_required(self, admin_client, household):
        """Criterion 1: parent catch-up of an APPROVAL-REQUIRED chore credits
        directly — no approval rows created — with the UR #6 latest-due-only
        points guard applied through the direct path."""
        backlog = _instances(household, 2, requires_approval=True, points=10)
        ids = [str(i.id) for i in backlog]

        resp = admin_client.post(BULK_URL, {"instance_ids": ids}, format="json")
        assert resp.status_code == 200

        # Every instance direct-credits; none await approval.
        for inst in backlog:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.APPROVED
        assert not ChoreInstance.objects.filter(status=ChoreInstance.Status.AWAITING_APPROVAL).exists()

        # UR #6: a 2-instance past-due backlog of ONE chore credits points on
        # the latest-due sibling only. ★ XP engine: the XP half of catch-up
        # revision #2 is superseded — no completion path moves total_xp, so
        # the points guard is asserted alone.
        assert [i.xp_awarded for i in backlog] == [0, 10]
        kid = Profile.objects.get(pk=backlog[0].assigned_to_id)
        assert kid.points_balance == 10
        assert kid.total_xp == 0, "XP engine: completion credits points, never XP"

        assert resp.data["credited"] == 2
        assert resp.data["queued"] == 0

    def test_parent_catchup_mixed_all_credit_directly(self, admin_client, household):
        # Approval-required and no-approval chores route identically now:
        # parent catch-up = implicit approval (option d).
        direct = _instances(household, 2, requires_approval=False, points=10)
        approval = _instances(household, 1, requires_approval=True)
        ids = [str(i.id) for i in direct + approval]

        resp = admin_client.post(BULK_URL, {"instance_ids": ids}, format="json")
        assert resp.status_code == 200
        for inst in direct + approval:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.APPROVED
        assert resp.data["credited"] == 3
        assert resp.data["queued"] == 0

    def test_parent_catchup_one_kid_summary_push_not_n(self, admin_client, household):
        """Criterion 1: the kid gets ONE summary notification for the whole
        catch-up — never a per-instance CHORE_APPROVED fan-out. Admins get
        their one group record as before."""
        ProfileFactory(household=household, role=Profile.Role.ADMIN)
        backlog = _instances(household, 3, requires_approval=True, points=10)
        kid_id = backlog[0].assigned_to_id
        notif_before = Notification.objects.count()

        resp = admin_client.post(BULK_URL, {"instance_ids": [str(i.id) for i in backlog]}, format="json")
        assert resp.status_code == 200

        kid_notifs = Notification.objects.filter(profile_id=kid_id)
        assert kid_notifs.count() == 1
        assert kid_notifs.get().type == Notification.Type.CHORE_APPROVED
        # 1 admin summary + 1 kid summary — not 1 per instance (would be 4+).
        assert Notification.objects.count() == notif_before + 2

    def test_parent_catchup_no_approver_xp_pileup(self, admin_client, household):
        """Criterion 1: the direct-credit path never grants the +5 approver
        bonus — no XPTransaction BONUS rows, N instances or not."""
        from apps.gamification.models import XPTransaction

        backlog = _instances(household, 3, requires_approval=True, points=10)
        bonus_before = XPTransaction.objects.filter(source=XPTransaction.Source.BONUS).count()

        resp = admin_client.post(BULK_URL, {"instance_ids": [str(i.id) for i in backlog]}, format="json")
        assert resp.status_code == 200
        assert XPTransaction.objects.filter(source=XPTransaction.Source.BONUS).count() == bonus_before

    def test_awaiting_approval_siblings_creditable(self, admin_client, household):
        """Catch-up revision #2 (parent popup): earlier siblings the kid
        already submitted (AWAITING_APPROVAL) are creditable through the
        catch-up batch — parent catch-up is implicit approval. The kid's
        submission timestamp is preserved, and the batch's own credit
        pipeline (latest-due-only points AND XP) applies as usual."""
        backlog = _instances(household, 2, requires_approval=True, points=10)
        submitted = backlog[0]
        submitted_at = "2026-05-01T09:00:00Z"
        submitted.status = ChoreInstance.Status.AWAITING_APPROVAL
        submitted.completed_at = submitted_at
        submitted.save(update_fields=["status", "completed_at"])

        resp = admin_client.post(BULK_URL, {"instance_ids": [str(i.id) for i in backlog]}, format="json")
        assert resp.status_code == 200
        for inst in backlog:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.APPROVED
        assert submitted.completed_at.isoformat() == "2026-05-01T09:00:00+00:00"
        kid = Profile.objects.get(pk=backlog[0].assigned_to_id)
        assert kid.points_balance == 10
        assert kid.total_xp == 0, "XP engine: completion credits points, never XP"

    def test_approved_siblings_still_blocked(self, admin_client, household):
        """Finality guard intact: an APPROVED sibling in the batch still fails
        the whole request — catch-up never re-credits a finalized row."""
        backlog = _instances(household, 2, requires_approval=True, points=10)
        final = backlog[0]
        final.status = ChoreInstance.Status.APPROVED
        final.save(update_fields=["status"])

        resp = admin_client.post(BULK_URL, {"instance_ids": [str(i.id) for i in backlog]}, format="json")
        assert resp.status_code == 400
        backlog[1].refresh_from_db()
        assert backlog[1].status == ChoreInstance.Status.INCOMPLETE

    def test_atomic_rejects_when_any_instance_not_completable(self, admin_client, household):
        good = _instances(household, 1, requires_approval=False)
        finished = _instances(household, 1, requires_approval=False)
        finished[0].status = ChoreInstance.Status.APPROVED
        finished[0].save(update_fields=["status"])
        before = Profile.objects.get(pk=good[0].assigned_to_id).points_balance

        resp = admin_client.post(
            BULK_URL,
            {"instance_ids": [str(good[0].id), str(finished[0].id)]},
            format="json",
        )
        assert resp.status_code == 400
        good[0].refresh_from_db()
        assert good[0].status == ChoreInstance.Status.INCOMPLETE
        assert Profile.objects.get(pk=good[0].assigned_to_id).points_balance == before

    def test_requires_admin_token(self, owner_client, household):
        inst = _instances(household, 1)[0]
        resp = owner_client.post(BULK_URL, {"instance_ids": [str(inst.id)]}, format="json")
        assert resp.status_code == 403

    def test_photo_required_instances_included_without_photos(self, admin_client, household):
        inst = _instances(household, 1, requires_approval=False, requires_photo=True)[0]
        resp = admin_client.post(BULK_URL, {"instance_ids": [str(inst.id)]}, format="json")
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED

    def test_other_household_instances_rejected(self, admin_client, household):
        other = HouseholdFactory()
        foreign = ChoreInstanceFactory(chore=ChoreFactory(household=other))
        resp = admin_client.post(BULK_URL, {"instance_ids": [str(foreign.id)]}, format="json")
        assert resp.status_code == 400
        foreign.refresh_from_db()
        assert foreign.status == ChoreInstance.Status.INCOMPLETE


class TestSinglePathProofValidation:
    """Photo option (b)'s flip side: the previously client-only photo/checklist
    enforcement now exists server-side on the single-instance complete path."""

    def test_photo_required_complete_without_photo_400(self, owner_client, household):
        chore = ChoreFactory(household=household, requires_photo=True, requires_approval=True)
        inst = ChoreInstanceFactory(chore=chore)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 400

    def test_photo_required_complete_with_photo_ok(self, owner_client, household):
        chore = ChoreFactory(household=household, requires_photo=True, requires_approval=True)
        inst = ChoreInstanceFactory(chore=chore)
        key = f"chores/{household.id}/20260101120000_abc123.jpg"
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": [key]},
            format="json",
        )
        assert resp.status_code == 200

    def test_checklist_incomplete_400_complete_ok(self, owner_client, household):
        chore = ChoreFactory(household=household, requires_approval=True)
        items = [ChecklistItem.objects.create(chore=chore, description=f"step {i}", order=i) for i in range(2)]
        inst = ChoreInstanceFactory(chore=chore)

        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {str(items[0].id): True}, "photos": []},
            format="json",
        )
        assert resp.status_code == 400

        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {str(i.id): True for i in items}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200
