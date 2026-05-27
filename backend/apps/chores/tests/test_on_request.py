"""On-request chore flows: kid-request, parent accept/decline, assignments."""

from __future__ import annotations

import pytest

from apps.chores.models import Chore, ChoreInstance
from apps.users.admin_token import issue_admin_token
from factories import ChoreFactory, HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _entitled_admin(client, household):
    HouseholdSubscriptionFactory(household=household, active=True)
    token, _ = issue_admin_token(household)
    client.credentials(HTTP_X_ADMIN_TOKEN=token)


def _on_request_chore(household):
    return ChoreFactory(household=household, schedule_type=Chore.ScheduleType.ON_REQUEST)


class TestKidRequest:
    def test_member_can_request(self, owner_client, household):
        chore = _on_request_chore(household)
        kid = ProfileFactory(household=household)  # member
        resp = owner_client.post(f"/api/chores/{chore.id}/kid-request/", {"profile_id": str(kid.id)}, format="json")
        assert resp.status_code == 201
        assert ChoreInstance.objects.filter(
            chore=chore, assigned_to=kid, status=ChoreInstance.Status.PENDING_REQUEST
        ).exists()

    def test_request_on_recurring_chore_rejected(self, owner_client, household):
        chore = ChoreFactory(household=household, schedule_type=Chore.ScheduleType.RECURRING)
        kid = ProfileFactory(household=household)
        resp = owner_client.post(f"/api/chores/{chore.id}/kid-request/", {"profile_id": str(kid.id)}, format="json")
        assert resp.status_code == 400

    def test_admin_profile_cannot_request(self, owner_client, household):
        chore = _on_request_chore(household)
        admin = ProfileFactory(household=household, admin=True)
        resp = owner_client.post(f"/api/chores/{chore.id}/kid-request/", {"profile_id": str(admin.id)}, format="json")
        assert resp.status_code == 400


class TestAcceptDecline:
    def _pending(self, household):
        chore = _on_request_chore(household)
        kid = ProfileFactory(household=household)
        from datetime import date

        return ChoreInstance.objects.create(
            chore=chore,
            assigned_to=kid,
            due_date=date.today(),
            status=ChoreInstance.Status.PENDING_REQUEST,
            requested_by=kid,
        )

    def test_accept_moves_to_incomplete(self, owner_client, household):
        inst = self._pending(household)
        _entitled_admin(owner_client, household)  # accept-request is admin-gated
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/accept-request/", {"reward_points": 20}, format="json"
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.INCOMPLETE
        assert inst.per_instance_reward_points == 20

    def test_decline_deletes_instance(self, owner_client, household):
        inst = self._pending(household)
        _entitled_admin(owner_client, household)  # decline-request is admin-gated
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/decline-request/",
            {"feedback": "Not today"},
            format="json",
        )
        assert resp.status_code == 200
        assert not ChoreInstance.objects.filter(pk=inst.id).exists()

    def test_accept_non_pending_rejected(self, owner_client, household):
        inst = self._pending(household)
        inst.status = ChoreInstance.Status.INCOMPLETE
        inst.save(update_fields=["status"])
        _entitled_admin(owner_client, household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/accept-request/", {}, format="json")
        assert resp.status_code == 400


class TestRequestAssignments:
    def test_post_creates_instances_for_assignees(self, owner_client, household):
        chore = _on_request_chore(household)
        kid1 = ProfileFactory(household=household)
        kid2 = ProfileFactory(household=household)
        _entitled_admin(owner_client, household)
        from datetime import date

        resp = owner_client.post(
            f"/api/chores/{chore.id}/request-assignments/",
            {
                "assignee_ids": [str(kid1.id), str(kid2.id)],
                "due_date": date.today().isoformat(),
                "reward_points": 12,
            },
            format="json",
        )
        assert resp.status_code == 201
        assert ChoreInstance.objects.filter(chore=chore).count() == 2
        chore.refresh_from_db()
        assert chore.default_request_points == 12

    def test_get_lists_active_instances(self, owner_client, household):
        chore = _on_request_chore(household)
        kid = ProfileFactory(household=household)
        _entitled_admin(owner_client, household)
        from datetime import date

        ChoreInstance.objects.create(
            chore=chore,
            assigned_to=kid,
            due_date=date.today(),
            status=ChoreInstance.Status.INCOMPLETE,
        )
        resp = owner_client.get(f"/api/chores/{chore.id}/request-assignments/")
        assert resp.status_code == 200
        assert len(resp.json()) == 1
