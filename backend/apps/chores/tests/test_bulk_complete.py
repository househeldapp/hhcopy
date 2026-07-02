"""PR-CATCHUP backend — bulk-complete endpoint + server-side proof validation.

The catch-up popup marks a group of overdue instances complete in ONE
admin-authorized, atomic request: completable statuses only, per-instance
approval routing (requires_approval -> parent queue, else direct credit), one
group notification per catch-up (not N), and photo/checklist-required
instances INCLUDED — the parent's catch-up + approval substitutes for proof
(photo option (b), Bryson). The same PR adds the previously-missing
server-side photo/checklist validation to the single-instance complete path;
the bulk path is exempt by construction (admin authz).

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
    def test_mixed_routing_one_notification_and_credits(self, admin_client, household):
        # One admin recipient so the notification count is meaningful:
        # per-instance fan-out would create 1 row per instance (3); the
        # bulk catch-up must create exactly 1.
        ProfileFactory(household=household, role=Profile.Role.ADMIN)
        direct = _instances(household, 2, requires_approval=False, points=10)
        queued = _instances(household, 1, requires_approval=True)
        ids = [str(i.id) for i in direct + queued]
        notif_before = Notification.objects.count()

        resp = admin_client.post(BULK_URL, {"instance_ids": ids}, format="json")
        assert resp.status_code == 200

        # UR #6 latest-due-only: `direct` is a 2-instance past-due backlog of
        # ONE chore, so only the latest-due sibling credits; the older one
        # completes at 0. (Was 10+10=20 before the guard.)
        for inst in direct:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.APPROVED
        assert [i.xp_awarded for i in direct] == [0, 10]
        assert Profile.objects.get(pk=direct[0].assigned_to_id).points_balance == 10

        queued[0].refresh_from_db()
        assert queued[0].status == ChoreInstance.Status.AWAITING_APPROVAL

        # ONE group notification per catch-up — not one per instance.
        assert Notification.objects.count() == notif_before + 1

        body = resp.data
        assert body["credited"] == 2
        assert body["queued"] == 1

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
