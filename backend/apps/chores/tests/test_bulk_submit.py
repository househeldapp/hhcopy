"""CATCHUP-BATCH Part 2 — kid "mark all done" (bulk-submit endpoint).

The kid-facing batch REMOVES per-instance tedium but KEEPS the safeguards:
every instance routes to AWAITING_APPROVAL (never auto-completes — even
chores that wouldn't normally require approval), proof-required chores are
rejected outright (option (b): photo/checklist instances go through the
per-instance complete() flow, whose server-side validation the batch cannot
bypass), and parents get ONE summary push, not N. Credit happens only at
approve()/bulk_approve() time, where the UR #6 latest-due-only points guard
applies.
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
    def test_kid_batch_routes_to_parent_approval(self, owner_client, household):
        """Criterion 2: a kid batch creates approval rows — it NEVER
        auto-completes, even for chores that don't require approval."""
        approval = _instances(household, 2, requires_approval=True)
        no_approval = _instances(household, 1, requires_approval=False)
        ids = [str(i.id) for i in approval + no_approval]

        resp = owner_client.post(SUBMIT_URL, {"instance_ids": ids}, format="json")
        assert resp.status_code == 200

        for inst in approval + no_approval:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.AWAITING_APPROVAL
            assert inst.completed_at is not None
        # Zero credit moved: no instance approved, no points, no ledger.
        assert not ChoreInstance.objects.filter(status=ChoreInstance.Status.APPROVED).exists()
        for kid_id in {i.assigned_to_id for i in approval + no_approval}:
            assert Profile.objects.get(pk=kid_id).points_balance == 0
        assert resp.data["queued"] == 3

    def test_kid_batch_rejects_photo_required(self, owner_client, household):
        """Criterion 3 (option b): photo-proof chores cannot enter the batch —
        they must go through the per-instance complete() flow."""
        photo = _instances(household, 2, requires_photo=True)
        resp = owner_client.post(SUBMIT_URL, {"instance_ids": [str(i.id) for i in photo]}, format="json")
        assert resp.status_code == 400
        for inst in photo:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.INCOMPLETE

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
