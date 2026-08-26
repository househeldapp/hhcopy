"""CATCHUP-BATCH Part 2 — kid "mark all done" (bulk-submit endpoint).

Catch-up revision (Bryson #2): the kid batch now splits on
chore.requires_approval, mirroring the per-instance complete() routing —
approval-required chores route to AWAITING_APPROVAL (credit at
approve()/bulk_approve() time), NO-approval chores direct-credit via
_credit_completion exactly as a kid completing them one at a time already
does. This reverses #468's "everything awaits approval" safeguard for
no-approval chores, per Bryson's explicit intent (an authz posture change:
batch parity with the single-instance path, not a bug fix).

Unchanged safeguards: proof-required chores are rejected outright (option
(b): photo/checklist instances go through the per-instance complete() flow,
whose server-side validation the batch cannot bypass), and parents get ONE
summary push per routing bucket, not N. The UR #6 latest-due-only guard
(points AND, per catch-up revision #2, XP) applies on both routes.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.chores.models import ChecklistItem, ChoreInstance
from apps.notifications.models import Notification
from apps.users.admin_token import issue_admin_token
from apps.users.models import Profile
from factories import (
    ChoreFactory,
    ChoreInstanceFactory,
    HouseholdFactory,
    HouseholdSubscriptionFactory,
    ProfileFactory,
)

pytestmark = pytest.mark.django_db

SUBMIT_URL = "/api/chores/instances/bulk-submit/"


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


def _instances(household, n, *, requires_approval=True, requires_photo=False, points=10):
    chore = ChoreFactory(
        household=household,
        requires_approval=requires_approval,
        requires_photo=requires_photo,
        reward_points=points,
    )
    profile = ProfileFactory(household=household)
    return [ChoreInstanceFactory(chore=chore, assigned_to=profile, due_date=f"2026-05-{10 + i:02d}") for i in range(n)]


class TestBulkSubmit:
    def test_kid_batch_splits_on_requires_approval(self, owner_client, household):
        """Criterion 1: approval-required chores still route to parent
        approval (unchanged); NO-approval chores auto-catch-up with direct
        credit — no approval rows created for them (Bryson #2)."""
        approval = _instances(household, 2, requires_approval=True)
        no_approval = _instances(household, 1, requires_approval=False)
        ids = [str(i.id) for i in approval + no_approval]

        resp = owner_client.post(SUBMIT_URL, {"instance_ids": ids}, format="json")
        assert resp.status_code == 200

        for inst in approval:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.AWAITING_APPROVAL
            assert inst.completed_at is not None
        # Approval-required instances moved zero credit.
        for kid_id in {i.assigned_to_id for i in approval}:
            assert Profile.objects.get(pk=kid_id).points_balance == 0
        # The no-approval instance direct-credited (single instance due
        # 2026-05-10 is its own latest-due sibling → full 10 pts).
        no_approval[0].refresh_from_db()
        assert no_approval[0].status == ChoreInstance.Status.APPROVED
        assert Profile.objects.get(pk=no_approval[0].assigned_to_id).points_balance == 10
        assert resp.data["queued"] == 2
        assert resp.data["credited"] == 1

    def test_kid_no_approval_backlog_auto_catches_up(self, owner_client, household):
        """Criterion 1 + 3: a kid batch of a NO-approval chore direct-credits
        the whole backlog — no approval rows — with the latest-due-only guard
        on points AND XP (one instance each), and never the +5 approver
        bonus (that lives in approve() only)."""
        from apps.gamification.models import XPTransaction

        backlog = _instances(household, 3, requires_approval=False, points=10)
        ids = [str(i.id) for i in backlog]

        resp = owner_client.post(SUBMIT_URL, {"instance_ids": ids}, format="json")
        assert resp.status_code == 200
        assert resp.data["credited"] == 3
        assert resp.data["queued"] == 0

        for inst in backlog:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.APPROVED
        assert not ChoreInstance.objects.filter(status=ChoreInstance.Status.AWAITING_APPROVAL).exists()
        # Latest-due-only: one points credit, one instance of XP (Bryson #2).
        assert [i.xp_awarded for i in backlog] == [0, 0, 10]
        kid = Profile.objects.get(pk=backlog[0].assigned_to_id)
        assert kid.points_balance == 10
        assert kid.total_xp == 0, "XP engine: completion credits points, never XP"
        assert not XPTransaction.objects.filter(source=XPTransaction.Source.BONUS).exists()

    def test_kid_batch_rejects_photo_required(self, owner_client, household):
        """Criterion 3 (option b): photo-proof chores cannot enter the batch —
        they must go through the per-instance complete() flow."""
        photo = _instances(household, 2, requires_photo=True)
        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(i.id) for i in photo]}, format="json")
        assert resp.status_code == 400
        for inst in photo:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.INCOMPLETE

    def test_proof_guard_applies_to_no_approval_chores_too(self, owner_client, household):
        """The auto-catch-up route must not open a proof bypass: a NO-approval
        chore that requires a photo is still rejected from the batch."""
        photo = _instances(household, 2, requires_approval=False, requires_photo=True)
        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(i.id) for i in photo]}, format="json")
        assert resp.status_code == 400
        for inst in photo:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.INCOMPLETE
            assert Profile.objects.get(pk=inst.assigned_to_id).points_balance == 0

    def test_kid_batch_rejects_checklist_required(self, owner_client, household):
        """Criterion 3 (option b): checklist chores are likewise excluded —
        the server-side proof enforcement in complete() is not bypassed."""
        insts = _instances(household, 2)
        ChecklistItem.objects.create(chore=insts[0].chore, description="step 1", order=0)
        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")
        assert resp.status_code == 400
        for inst in insts:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.INCOMPLETE

    def test_no_admin_token_required(self, owner_client, household):
        # The kid path must work WITHOUT the admin context token (unlike
        # bulk-complete) — it credits nothing, so no parent authority needed.
        inst = _instances(household, 1)[0]
        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(inst.id)]}, format="json")
        assert resp.status_code == 200

    def test_one_summary_push_to_parents_not_n(self, owner_client, household):
        ProfileFactory(household=household, role=Profile.Role.ADMIN)
        insts = _instances(household, 3)
        notif_before = Notification.objects.count()
        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")
        assert resp.status_code == 200
        # ONE CHORE_PENDING summary for the single admin — not one per instance.
        assert Notification.objects.count() == notif_before + 1
        assert Notification.objects.latest("created_at").type == Notification.Type.CHORE_PENDING

    def test_auto_catchup_one_admin_record_push_no_kid_push(self, owner_client, household):
        """Kid auto-catch-up sends the parents ONE 'caught up' record push —
        never a per-instance fan-out, and no push to the kid (they initiated
        the batch; the toast covers it)."""
        ProfileFactory(household=household, role=Profile.Role.ADMIN)
        insts = _instances(household, 3, requires_approval=False)
        kid_id = insts[0].assigned_to_id
        notif_before = Notification.objects.count()
        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")
        assert resp.status_code == 200
        assert Notification.objects.count() == notif_before + 1
        record = Notification.objects.latest("created_at")
        assert record.type == Notification.Type.CHORE_PENDING
        assert record.data["credited"] == 3
        assert not Notification.objects.filter(profile_id=kid_id).exists()

    def test_kid_batch_then_approve_latest_due_only(self, owner_client, household):
        """Criterion 5: the #6 guard holds on the kid→approval path — approving
        the queued backlog credits points on the latest-due sibling only."""
        insts = _instances(household, 2, points=10)
        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")
        assert resp.status_code == 200

        HouseholdSubscriptionFactory(household=household, active=True)
        token, _ = issue_admin_token(household)
        owner_client.credentials(HTTP_X_ADMIN_TOKEN=token)
        for inst in insts:
            resp = owner_client.post(f"/api/chores/instances/{inst.id}/approve/", {}, format="json")
            assert resp.status_code == 200
        for inst in insts:
            inst.refresh_from_db()
        assert [i.xp_awarded for i in insts] == [0, 10]
        assert Profile.objects.get(pk=insts[0].assigned_to_id).points_balance == 10

    def test_other_household_instances_rejected(self, owner_client, household):
        foreign = ChoreInstanceFactory(chore=ChoreFactory(household=HouseholdFactory()))
        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(foreign.id)]}, format="json")
        assert resp.status_code == 400
        foreign.refresh_from_db()
        assert foreign.status == ChoreInstance.Status.INCOMPLETE

    def test_not_completable_rejected(self, owner_client, household):
        good = _instances(household, 1)
        done = _instances(household, 1)
        done[0].status = ChoreInstance.Status.APPROVED
        done[0].save(update_fields=["status"])
        resp = owner_client.post(
            SUBMIT_URL,
            {"instance_ids": [str(good[0].id), str(done[0].id)]},
            format="json",
        )
        assert resp.status_code == 400
        good[0].refresh_from_db()
        assert good[0].status == ChoreInstance.Status.INCOMPLETE


class TestBatchRejectionCopy:
    """ERROR_MESSAGE_SWEEP #2 — batch rejections name the CHORE, never the id.

    These messages used to interpolate `ChoreInstance.id`, so a kid tapping
    "mark all done" with one overdue photo chore in the group got a toast full
    of raw UUIDs. bulk-submit is deliberately NOT admin-gated (it is the kid's
    own catch-up), which makes this the one child-facing string in the sweep.
    """

    def test_proof_rejection_names_the_chore_not_the_uuid(self, owner_client, household):
        chore = ChoreFactory(household=household, name="Wash the dishes", requires_photo=True)
        profile = ProfileFactory(household=household)
        inst = ChoreInstanceFactory(chore=chore, assigned_to=profile, due_date="2026-05-10")

        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(inst.id)]}, format="json")

        assert resp.status_code == 400
        body = str(resp.data)
        assert "Wash the dishes" in body
        assert str(inst.id) not in body
        # Singular phrasing when it is one chore — "Dishes, Bins needs a
        # photo" reads as broken copy.
        assert "needs a photo or checklist" in body

    def test_not_completable_rejection_names_the_chore_not_the_uuid(self, owner_client, household):
        chore = ChoreFactory(household=household, name="Take out the bins")
        profile = ProfileFactory(household=household)
        done = ChoreInstanceFactory(chore=chore, assigned_to=profile, due_date="2026-05-10")
        done.status = ChoreInstance.Status.APPROVED
        done.save(update_fields=["status"])

        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(done.id)]}, format="json")

        assert resp.status_code == 400
        body = str(resp.data)
        assert "Take out the bins" in body
        assert str(done.id) not in body

    def test_repeated_instances_of_one_chore_read_as_one_name(self, owner_client, household):
        """A per-chore batch is the normal case: five overdue instances of one
        chore must not print the same name five times."""
        chore = ChoreFactory(household=household, name="Feed the cat", requires_photo=True)
        profile = ProfileFactory(household=household)
        insts = [
            ChoreInstanceFactory(chore=chore, assigned_to=profile, due_date=f"2026-05-{10 + i:02d}") for i in range(5)
        ]

        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")

        assert resp.status_code == 400
        assert str(resp.data).count("Feed the cat") == 1

    def test_long_batch_summarises_instead_of_listing_everything(self, owner_client, household):
        """A 20-chore backlog must not produce a wall of text in a toast."""
        profile = ProfileFactory(household=household)
        for i in range(6):
            chore = ChoreFactory(household=household, name=f"Chore number {i}", requires_photo=True)
            ChoreInstanceFactory(chore=chore, assigned_to=profile, due_date="2026-05-10")
        ids = [str(i.id) for i in ChoreInstance.objects.filter(chore__household=household)]

        resp = owner_client.post(SUBMIT_URL, {"instance_ids": ids}, format="json")

        assert resp.status_code == 400
        body = str(resp.data)
        assert "and 3 more" in body
        assert "Chore number 5" not in body
