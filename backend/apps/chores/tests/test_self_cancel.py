"""Tests for the kid self-cancel endpoint (QA Wave 3 Phase 1b, item #13).

Covers ``ChoreInstanceViewSet.self_cancel`` at
``POST /api/chores/instances/{id}/self-cancel/`` — the non-admin
endpoint a kid uses to cancel their own ``PENDING_REQUEST`` instance.

Includes a regression-guard test (#10) that confirms the existing
admin-only ``cancel`` endpoint continues to 403 without an admin
context token, so adding the new endpoint does not loosen admin
gating elsewhere.
"""

from __future__ import annotations

from datetime import date, time
from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from apps.chores.models import Chore, ChoreInstance
from apps.users.models import Household, Profile, User


def _make_household(email: str, name: str) -> tuple[User, Household]:
    user = User.objects.create_user(email=email, password="testpass123")
    household = Household(owner=user, name=name)
    household.set_master_pin("1234")
    household.save()
    return user, household


def _make_chore(household: Household) -> Chore:
    return Chore.objects.create(
        household=household,
        name="Walk the dog",
        schedule_type=Chore.ScheduleType.ON_REQUEST,
        reward_points=10,
    )


def _make_instance(
    chore: Chore,
    assignee: Profile,
    *,
    status: str = ChoreInstance.Status.PENDING_REQUEST,
) -> ChoreInstance:
    return ChoreInstance.objects.create(
        chore=chore,
        assigned_to=assignee,
        due_date=date.today(),
        due_time=time(18, 0),
        status=status,
    )


@pytest.fixture
def household_with_kids(db):
    """One household, one admin owner, two kid profiles."""
    user, household = _make_household("owner@example.com", "Smith Family")
    admin = Profile.objects.create(household=household, name="Mom", role=Profile.Role.ADMIN)
    emma = Profile.objects.create(household=household, name="Emma", role=Profile.Role.MEMBER)
    jack = Profile.objects.create(household=household, name="Jack", role=Profile.Role.MEMBER)
    return {
        "user": user,
        "household": household,
        "admin": admin,
        "emma": emma,
        "jack": jack,
    }


@pytest.fixture
def auth_client(household_with_kids) -> APIClient:
    """Authenticated as the household owner (the JWT identity shared
    by every profile in the household). Note: no admin context token —
    that's exactly what self_cancel must not require."""
    client = APIClient()
    client.force_authenticate(user=household_with_kids["user"])
    return client


@pytest.mark.django_db
class TestSelfCancelHappyPath:
    def test_kid_self_cancels_own_pending_request_succeeds(self, auth_client, household_with_kids):
        """Test #1 — the headline behaviour: Emma cancels her own pending
        request, gets 200, and the instance is deleted."""
        chore = _make_chore(household_with_kids["household"])
        instance = _make_instance(chore, household_with_kids["emma"])

        resp = auth_client.post(
            f"/api/chores/instances/{instance.id}/self-cancel/",
            data={"profile_id": str(household_with_kids["emma"].id)},
            format="json",
        )

        assert resp.status_code == 200, resp.data
        body = resp.json()
        assert body["cancelled"] is True
        assert body["chore_instance_id"] == str(instance.id)
        assert not ChoreInstance.objects.filter(pk=instance.id).exists()


@pytest.mark.django_db
class TestSelfCancelBlockedPaths:
    def test_kid_cannot_self_cancel_other_kids_pending_request(self, auth_client, household_with_kids):
        """Test #2 — Emma tries to cancel Jack's pending request by passing
        Jack's profile_id. Wait — that would only fail if the spoof check
        existed; the assigned_to check is what stops Emma passing HER OWN
        profile_id against Jack's instance. Verify the assigned_to mismatch
        path returns 403."""
        chore = _make_chore(household_with_kids["household"])
        jacks_instance = _make_instance(chore, household_with_kids["jack"])

        resp = auth_client.post(
            f"/api/chores/instances/{jacks_instance.id}/self-cancel/",
            data={"profile_id": str(household_with_kids["emma"].id)},
            format="json",
        )

        assert resp.status_code == 403
        assert "your own" in resp.data["detail"].lower()
        # Instance must still exist — rejection must not delete it.
        assert ChoreInstance.objects.filter(pk=jacks_instance.id).exists()

    @pytest.mark.parametrize(
        "blocked_status",
        [
            ChoreInstance.Status.INCOMPLETE,
            ChoreInstance.Status.AWAITING_APPROVAL,
            ChoreInstance.Status.APPROVED,
        ],
    )
    def test_kid_cannot_self_cancel_own_non_pending_request_instance(
        self, auth_client, household_with_kids, blocked_status
    ):
        """Tests #3, #4, #5 — even an instance assigned to Emma can't be
        self-cancelled unless its status is PENDING_REQUEST. Covers
        INCOMPLETE (kid started doing it), AWAITING_APPROVAL (kid
        submitted), and APPROVED (admin already finalised)."""
        chore = _make_chore(household_with_kids["household"])
        instance = _make_instance(chore, household_with_kids["emma"], status=blocked_status)

        resp = auth_client.post(
            f"/api/chores/instances/{instance.id}/self-cancel/",
            data={"profile_id": str(household_with_kids["emma"].id)},
            format="json",
        )

        assert resp.status_code == 400
        assert ChoreInstance.objects.filter(pk=instance.id).exists()


@pytest.mark.django_db
class TestSelfCancelCrossHousehold:
    def test_cannot_self_cancel_across_households(self, household_with_kids):
        """Test #6 — household A's owner tries to cancel an instance
        owned by household B. Queryset scoping filters by
        ``chore__household__owner=request.user``, so DRF returns 404
        before our permission checks even run."""
        # Household A — household_with_kids fixture.
        # Household B — a completely separate household + profile + instance.
        _, other_household = _make_household("other@example.com", "Jones Family")
        other_kid = Profile.objects.create(household=other_household, name="Bob", role=Profile.Role.MEMBER)
        other_chore = _make_chore(other_household)
        other_instance = _make_instance(other_chore, other_kid)

        client = APIClient()
        client.force_authenticate(user=household_with_kids["user"])

        resp = client.post(
            f"/api/chores/instances/{other_instance.id}/self-cancel/",
            data={"profile_id": str(other_kid.id)},
            format="json",
        )

        assert resp.status_code == 404
        assert ChoreInstance.objects.filter(pk=other_instance.id).exists()


@pytest.mark.django_db
class TestSelfCancelValidation:
    def test_self_cancel_requires_profile_id_in_body(self, auth_client, household_with_kids):
        """Test #7 — missing profile_id is a validation error, not a 500."""
        chore = _make_chore(household_with_kids["household"])
        instance = _make_instance(chore, household_with_kids["emma"])

        resp = auth_client.post(
            f"/api/chores/instances/{instance.id}/self-cancel/",
            data={},
            format="json",
        )

        assert resp.status_code == 400
        assert "profile_id" in resp.data

    def test_self_cancel_with_nonexistent_profile_id_returns_404(self, auth_client, household_with_kids):
        """The household lookup uses get_object_or_404 — passing a random
        UUID returns 404 rather than leaking a "profile not found" detail
        that could be used to enumerate."""
        chore = _make_chore(household_with_kids["household"])
        instance = _make_instance(chore, household_with_kids["emma"])

        resp = auth_client.post(
            f"/api/chores/instances/{instance.id}/self-cancel/",
            data={"profile_id": str(uuid4())},
            format="json",
        )

        assert resp.status_code == 404


@pytest.mark.django_db
class TestSelfCancelAuthGating:
    def test_self_cancel_requires_authentication(self, household_with_kids):
        """Test #8 — endpoint still requires a logged-in user; only the
        admin-context token requirement is relaxed."""
        chore = _make_chore(household_with_kids["household"])
        instance = _make_instance(chore, household_with_kids["emma"])

        client = APIClient()  # no force_authenticate
        resp = client.post(
            f"/api/chores/instances/{instance.id}/self-cancel/",
            data={"profile_id": str(household_with_kids["emma"].id)},
            format="json",
        )

        assert resp.status_code in (401, 403)

    def test_self_cancel_does_not_require_admin_token(self, auth_client, household_with_kids):
        """Test #9 — the headline regression guard. ``auth_client`` is
        authenticated as the household owner but does NOT carry an
        ``X-Admin-Token`` header. The endpoint must still succeed."""
        chore = _make_chore(household_with_kids["household"])
        instance = _make_instance(chore, household_with_kids["emma"])

        assert "HTTP_X_ADMIN_TOKEN" not in auth_client._credentials  # type: ignore[attr-defined]

        resp = auth_client.post(
            f"/api/chores/instances/{instance.id}/self-cancel/",
            data={"profile_id": str(household_with_kids["emma"].id)},
            format="json",
        )

        assert resp.status_code == 200, resp.data
        # The response body must not carry the admin_token_required code —
        # if it did, the mobile interceptor would still pop the PIN prompt.
        assert resp.data.get("code") != "admin_token_required"


@pytest.mark.django_db
class TestAdminCancelStillGuarded:
    def test_admin_cancel_endpoint_still_requires_admin_token(self, auth_client, household_with_kids):
        """Test #10 — adding ``self_cancel`` must NOT loosen the existing
        admin-only ``cancel`` action. Sibling endpoint at
        ``/cancel/`` (no ``self-`` prefix) used by the admin requests
        screens must still 403 without an admin context token."""
        chore = _make_chore(household_with_kids["household"])
        instance = _make_instance(chore, household_with_kids["emma"])

        resp = auth_client.post(f"/api/chores/instances/{instance.id}/cancel/")

        assert resp.status_code == 403
        # The 403 must carry admin_token_required so the mobile interceptor
        # knows to pop the PIN prompt — anything else means we broke the
        # admin gate for the requests screens.
        assert resp.data.get("code") == "admin_token_required" or "admin" in str(resp.data).lower()
        assert ChoreInstance.objects.filter(pk=instance.id).exists()
