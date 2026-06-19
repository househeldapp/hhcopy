"""Critical-path tests for the chore-instance lifecycle:
complete -> approve / reject / redo / mark-incomplete, points award, and
the photo-proof completion behavior (documents the URLField limitation
behind the production photo bug).
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.chores.models import ChoreInstance
from apps.users.admin_token import issue_admin_token
from apps.users.models import Profile
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _instance(household, *, requires_approval=True, requires_photo=False, reward_points=10):
    chore = ChoreFactory(
        household=household,
        requires_approval=requires_approval,
        requires_photo=requires_photo,
        reward_points=reward_points,
    )
    profile = ProfileFactory(household=household)
    return ChoreInstanceFactory(chore=chore, assigned_to=profile)


def _attach_admin(client, household):
    """Attach a valid admin token + active entitlement. The corrective
    transitions mark_incomplete/unmark/redo joined _ADMIN_ACTIONS in
    DATA_INTEGRITY #7 (they were a parent-acceptance bypass), so they now
    require the parent's admin token like approve/reject."""
    from factories import HouseholdSubscriptionFactory

    HouseholdSubscriptionFactory(household=household, active=True)
    token, _ = issue_admin_token(household)
    client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return client


# Push notifications hit the network; silence them across the module.
@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


class TestComplete:
    def test_complete_without_approval_awards_points(self, owner_client, household):
        inst = _instance(household, requires_approval=False, reward_points=10)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED
        assignee = Profile.objects.get(pk=inst.assigned_to_id)
        assert assignee.points_balance == 10

    def test_complete_zero_point_chore_credits_nothing(self, owner_client, household):
        """Bryson QA-C: expected (no-points) chores complete cleanly — the
        evaluator must neither crash nor phantom-credit on reward_points=0."""
        inst = _instance(household, requires_approval=False, reward_points=0)
        before = Profile.objects.get(pk=inst.assigned_to_id).points_balance
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED
        assignee = Profile.objects.get(pk=inst.assigned_to_id)
        assert assignee.points_balance == before

    def test_complete_with_approval_goes_awaiting(self, owner_client, household):
        inst = _instance(household, requires_approval=True)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.AWAITING_APPROVAL

    def test_complete_with_s3_key_succeeds(self, owner_client, household):
        # Photos are now S3 keys (from /chores/upload-photo/), stored raw on
        # the instance; signed URLs are minted on read by the serializer.
        key = f"chores/{household.id}/20260101120000_abc123.jpg"
        inst = _instance(household, requires_approval=True)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": [key]},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.photos == [key]  # raw key persisted, not a URL

    def test_complete_with_local_file_uri_rejected(self, owner_client, household):
        """A local file:// URI (or any non-our-bucket reference) is rejected
        with 400 — the completion payload only accepts S3 keys under our
        `chores/` prefix. This is the backend half of the photo-upload fix:
        the mobile app uploads first and sends a key, never a local URI."""
        inst = _instance(household, requires_approval=True, requires_photo=True)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": ["file:///var/mobile/photo.jpg"]},
            format="json",
        )
        assert resp.status_code == 400
        assert "photos" in resp.json()


class TestApproveRejectRedo:
    def _awaiting(self, household):
        inst = _instance(household, requires_approval=True)
        inst.status = ChoreInstance.Status.AWAITING_APPROVAL
        inst.save(update_fields=["status"])
        return inst

    def _admin(self, client, household):
        """Attach a valid admin token + entitlement — approve/reject require
        IsAuthenticated + IsAdminProfile + IsHouseholdEntitled."""
        from factories import HouseholdSubscriptionFactory

        HouseholdSubscriptionFactory(household=household, active=True)
        token, _ = issue_admin_token(household)
        client.credentials(HTTP_X_ADMIN_TOKEN=token)
        return client

    def test_approve_awards_points(self, owner_client, household):
        inst = self._awaiting(household)
        self._admin(owner_client, household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/approve/", {}, format="json")
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED
        assert Profile.objects.get(pk=inst.assigned_to_id).points_balance == 10

    def test_reject_sets_rejected_with_feedback(self, owner_client, household):
        inst = self._awaiting(household)
        self._admin(owner_client, household)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/reject/",
            {"feedback": "Missed a spot"},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.REJECTED
        assert inst.rejection_feedback == "Missed a spot"

    def test_redo_resets_to_incomplete(self, owner_client, household):
        inst = self._awaiting(household)
        self._admin(owner_client, household)
        owner_client.post(f"/api/chores/instances/{inst.id}/reject/", {"feedback": "x"}, format="json")
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/redo/", {}, format="json")
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.INCOMPLETE
        assert inst.rejection_feedback == ""

    def test_mark_incomplete_clears_completion(self, owner_client, household):
        inst = self._awaiting(household)
        self._admin(owner_client, household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/mark-incomplete/", {}, format="json")
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.INCOMPLETE
        assert inst.completed_at is None

    def test_redo_cannot_reopen_approved(self, owner_client, household):
        """DATA_INTEGRITY #7 — redo must not reopen a credited APPROVED instance
        into a stuck row (status incomplete with stale approved_at/xp_awarded).
        Approved-is-final: redo 400s, status + credit stay put."""
        inst = _instance(household, requires_approval=False, reward_points=10)
        owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )  # auto-approves (no approval required) → APPROVED + credited
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED
        self._admin(owner_client, household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/redo/", {}, format="json")
        assert resp.status_code == 400
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED
        assert Profile.objects.get(pk=inst.assigned_to_id).points_balance == 10

    def test_redo_requires_admin_token(self, owner_client, household):
        """DATA_INTEGRITY #7 — redo is a parent action; a bare (kid) JWT with no
        admin token is rejected, closing the parent-acceptance bypass."""
        inst = self._awaiting(household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/redo/", {}, format="json")
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"

    def test_mark_incomplete_requires_admin_token(self, owner_client, household):
        """DATA_INTEGRITY #7 — mark-incomplete/unmark joined the admin set; a
        bare JWT can no longer self-promote a PENDING_REQUEST past acceptance."""
        inst = self._awaiting(household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/mark-incomplete/", {}, format="json")
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"


class TestCompleteStatusGuard:
    """PR-GUARD — complete() rejects non-completable statuses.

    The credit pipeline has no idempotency (PointTransaction/XPTransaction
    are created unconditionally; balances are unconditional F() increments),
    so re-entering complete() on an already-credited instance double-credits.
    The guard mirrors approve()'s status validation: only upcoming /
    incomplete / rejected instances can be completed.
    """

    def test_recomplete_approved_rejected_and_balance_unchanged(self, owner_client, household):
        inst = _instance(household, requires_approval=False, reward_points=10)
        first = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert first.status_code == 200
        second = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert second.status_code == 400
        assignee = Profile.objects.get(pk=inst.assigned_to_id)
        assert assignee.points_balance == 10  # credited exactly once

    def test_complete_on_awaiting_approval_rejected(self, owner_client, household):
        inst = _instance(household, requires_approval=True)
        inst.status = ChoreInstance.Status.AWAITING_APPROVAL
        inst.save(update_fields=["status"])
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 400

    def test_complete_on_pending_request_rejected(self, owner_client, household):
        inst = _instance(household, requires_approval=True)
        inst.status = ChoreInstance.Status.PENDING_REQUEST
        inst.save(update_fields=["status"])
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 400

    def test_complete_from_rejected_still_allowed(self, owner_client, household):
        inst = _instance(household, requires_approval=True)
        inst.status = ChoreInstance.Status.REJECTED
        inst.save(update_fields=["status"])
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.AWAITING_APPROVAL

    def test_complete_from_upcoming_still_allowed(self, owner_client, household):
        inst = _instance(household, requires_approval=True)
        inst.status = ChoreInstance.Status.UPCOMING
        inst.save(update_fields=["status"])
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200

    def test_unmark_then_recomplete_still_works(self, owner_client, household):
        """PR-FIX-2 regression: unmark resets to INCOMPLETE, so the
        photo-resubmit flow (complete -> unmark -> re-complete) must survive
        the guard."""
        inst = _instance(household, requires_approval=True)
        owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        _attach_admin(owner_client, household)  # unmark is admin-gated (#7)
        owner_client.post(f"/api/chores/instances/{inst.id}/unmark/", {}, format="json")
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.AWAITING_APPROVAL


class TestCreditRowLock:
    """PR-GUARD rider — complete()/approve() must lock the instance row.

    The status guard closes sequential re-entry, but two CONCURRENT requests
    can both read a completable status before either commits — both credit.
    select_for_update() inside the existing @transaction.atomic serializes
    them: the second waits, then sees the updated status and hits the guard.
    Postgres backs the test DB, so asserting FOR UPDATE in the captured SQL
    is meaningful (a real two-thread race test was rejected as CI-flake risk).
    """

    def test_complete_locks_instance_row(self, owner_client, household):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        inst = _instance(household, requires_approval=False)
        with CaptureQueriesContext(connection) as ctx:
            resp = owner_client.post(
                f"/api/chores/instances/{inst.id}/complete/",
                {"checklist_completed": {}, "photos": []},
                format="json",
            )
        assert resp.status_code == 200
        assert any("FOR UPDATE" in q["sql"] for q in ctx.captured_queries)

    def test_approve_locks_instance_row(self, owner_client, household):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        from factories import HouseholdSubscriptionFactory

        inst = _instance(household, requires_approval=True)
        inst.status = ChoreInstance.Status.AWAITING_APPROVAL
        inst.save(update_fields=["status"])
        # approve requires admin token + entitlement (S-1 hardening).
        HouseholdSubscriptionFactory(household=household, active=True)
        token, _ = issue_admin_token(household)
        owner_client.credentials(HTTP_X_ADMIN_TOKEN=token)
        with CaptureQueriesContext(connection) as ctx:
            resp = owner_client.post(f"/api/chores/instances/{inst.id}/approve/", {}, format="json")
        assert resp.status_code == 200
        assert any("FOR UPDATE" in q["sql"] for q in ctx.captured_queries)


class TestApprovedIsFinal:
    """PR-INTEGRITY — approved-is-final (Leke re-lock, 2026-06-09).

    APPROVED instances are terminal: unmark and reject are blocked (the
    correction valve is a MANUAL_ADJUSTMENT), which makes "credit once per
    instance, ever" a true invariant and lets the DB unique constraint be
    the race-proof backstop. reject() also gains the status guard it never
    had (AWAITING_APPROVAL only, mirroring approve()).
    """

    def _approved(self, owner_client, household, points=10):
        inst = _instance(household, requires_approval=False, reward_points=points)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED
        return inst

    def test_unmark_blocked_on_approved(self, owner_client, household):
        inst = self._approved(owner_client, household)
        self._admin(owner_client, household)  # mark-incomplete is admin-gated (#7)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/mark-incomplete/", {}, format="json")
        assert resp.status_code == 400
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED
        assert Profile.objects.get(pk=inst.assigned_to_id).points_balance == 10

    def _admin(self, client, household):
        from factories import HouseholdSubscriptionFactory

        HouseholdSubscriptionFactory(household=household, active=True)
        token, _ = issue_admin_token(household)
        client.credentials(HTTP_X_ADMIN_TOKEN=token)

    def test_reject_blocked_on_approved(self, owner_client, household):
        inst = self._approved(owner_client, household)
        self._admin(owner_client, household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/reject/", {"feedback": "redo"}, format="json")
        assert resp.status_code == 400
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.APPROVED

    def test_reject_blocked_on_incomplete(self, owner_client, household):
        inst = _instance(household, requires_approval=True)  # default incomplete
        self._admin(owner_client, household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/reject/", {"feedback": "x"}, format="json")
        assert resp.status_code == 400

    def test_unmark_still_works_on_awaiting(self, owner_client, household):
        """PR-FIX-2 photo-resubmit flow regression (unmarks AWAITING only).
        Now admin-gated (#7) — the parent (calendar) triggers it; the mobile
        api layer re-prompts for the PIN on the 403, so the flow is preserved."""
        inst = _instance(household, requires_approval=True)
        owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": []},
            format="json",
        )
        self._admin(owner_client, household)
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/unmark/", {}, format="json")
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.INCOMPLETE


class TestCreditUniqueConstraint:
    """PR-INTEGRITY — DB backstop: at most one chore credit per instance,
    enforced declaratively (race-proof regardless of the code path)."""

    def test_duplicate_point_credit_blocked_at_db(self, household):
        from django.db import IntegrityError
        from django.db import transaction as txn

        from apps.allowance.models import PointTransaction

        inst = _instance(household, requires_approval=False)
        PointTransaction.objects.create(
            profile=inst.assigned_to,
            type=PointTransaction.Type.CHORE_REWARD,
            description="x",
            amount=10,
            reference_id=inst.id,
        )
        with pytest.raises(IntegrityError), txn.atomic():
            PointTransaction.objects.create(
                profile=inst.assigned_to,
                type=PointTransaction.Type.CHORE_REWARD,
                description="x",
                amount=10,
                reference_id=inst.id,
            )

    def test_duplicate_xp_credit_blocked_at_db(self, household):
        from django.db import IntegrityError
        from django.db import transaction as txn

        from apps.gamification.models import XPTransaction

        inst = _instance(household, requires_approval=False)
        XPTransaction.objects.create(
            profile=inst.assigned_to, amount=10, source=XPTransaction.Source.CHORE, reference_id=inst.id
        )
        with pytest.raises(IntegrityError), txn.atomic():
            XPTransaction.objects.create(
                profile=inst.assigned_to, amount=10, source=XPTransaction.Source.CHORE, reference_id=inst.id
            )

    def test_backstop_returns_400_and_no_double_balance(self, owner_client, household):
        """If a future code path re-enters crediting despite the guards, the
        constraint fires and the request rolls back to a clean 400."""
        from apps.allowance.models import PointTransaction

        inst = _instance(household, requires_approval=True)
        inst.status = ChoreInstance.Status.AWAITING_APPROVAL
        inst.save(update_fields=["status"])
        # Simulate an already-booked credit for this instance.
        PointTransaction.objects.create(
            profile=inst.assigned_to,
            type=PointTransaction.Type.CHORE_REWARD,
            description="x",
            amount=10,
            reference_id=inst.id,
        )
        from factories import HouseholdSubscriptionFactory

        HouseholdSubscriptionFactory(household=household, active=True)
        token, _ = issue_admin_token(household)
        owner_client.credentials(HTTP_X_ADMIN_TOKEN=token)
        before = Profile.objects.get(pk=inst.assigned_to_id).points_balance
        resp = owner_client.post(f"/api/chores/instances/{inst.id}/approve/", {}, format="json")
        assert resp.status_code == 400
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.AWAITING_APPROVAL
        assert Profile.objects.get(pk=inst.assigned_to_id).points_balance == before
