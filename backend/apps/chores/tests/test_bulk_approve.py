"""CATCHUP-BATCH Part 3 — parent "Approve all N" (bulk-approve endpoint).

Each instance runs approve()'s exact credit block in a per-instance
savepoint, so the batch inherits the UR #6 latest-due-only points guard, the
approved-is-final floor, and the one-credit-per-instance unique constraints
unchanged. Batch-specific invariants under test: approver XP +5 fires ONCE
per batch (not N×5), the kid gets ONE CHORE_APPROVED summary (not N), and a
stale instance fails alone while the rest still process (the server-side
analogue of Promise.allSettled).
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.chores.models import ChoreInstance
from apps.gamification.models import XPTransaction
from apps.notifications.models import Notification
from apps.users.admin_token import issue_admin_token
from apps.users.models import Profile
from factories import (
    ChoreFactory,
    ChoreInstanceFactory,
    HouseholdSubscriptionFactory,
    ProfileFactory,
)

pytestmark = pytest.mark.django_db

APPROVE_URL = "/api/chores/instances/bulk-approve/"


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture()
def admin_client(owner_client, household):
    HouseholdSubscriptionFactory(household=household, active=True)
    token, _ = issue_admin_token(household)
    owner_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return owner_client


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


def _awaiting(household, n, *, points=10, assigned_to=None):
    """N awaiting-approval siblings of ONE (chore, kid) — the shape the
    approvals screen groups for "Approve all N"."""
    chore = ChoreFactory(household=household, requires_approval=True, reward_points=points)
    profile = assigned_to or ProfileFactory(household=household)
    return [
        ChoreInstanceFactory(
            chore=chore,
            assigned_to=profile,
            due_date=f"2026-05-{10 + i:02d}",
            status=ChoreInstance.Status.AWAITING_APPROVAL,
        )
        for i in range(n)
    ]


class TestBulkApprove:
    def test_approve_all_clears_batch(self, admin_client, household):
        """Criterion 4: N awaiting siblings clear in one action."""
        insts = _awaiting(household, 3)
        resp = admin_client.post(APPROVE_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")
        assert resp.status_code == 200
        for inst in insts:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.APPROVED
        assert len(resp.data["approved"]) == 3
        assert resp.data["failed"] == []

    def test_approver_earns_no_xp_at_all(self, admin_client, household):
        """★ XP engine: APPROVER_XP_BONUS is retired.

        Retargeted from `test_approver_xp_granted_once_not_n`, which asserted
        exactly one +5 bonus per batch (guarding against N×5). The bonus itself
        is gone: it was a second levelling channel that scaled with household
        volume, so a parent in a 15-chore household out-levelled a 3-chore
        parent for identical diligence — the exact unfairness proportional
        levelling exists to remove. Parents now level on their own assigned
        chores through the same formula as kids.

        Kept (rather than deleted) so the removal is pinned: nothing may
        reintroduce approver XP without failing here. The `approver_xp_granted`
        response field went with it.
        """
        approver = ProfileFactory(household=household, admin=True)
        insts = _awaiting(household, 3)
        xp_before = approver.total_xp

        resp = admin_client.post(
            APPROVE_URL,
            {"instance_ids": [str(i.id) for i in insts], "approver_profile_id": str(approver.id)},
            format="json",
        )
        assert resp.status_code == 200
        assert "approver_xp_granted" not in resp.data
        assert not XPTransaction.objects.filter(source=XPTransaction.Source.BONUS).exists()
        approver.refresh_from_db()
        assert approver.total_xp == xp_before

    def test_one_kid_summary_push_not_n(self, admin_client, household):
        """Criterion 4: ONE CHORE_APPROVED summary to the kid, not N."""
        insts = _awaiting(household, 3)
        kid_id = insts[0].assigned_to_id
        resp = admin_client.post(APPROVE_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")
        assert resp.status_code == 200
        kid_notifs = Notification.objects.filter(profile_id=kid_id, type=Notification.Type.CHORE_APPROVED)
        assert kid_notifs.count() == 1

    def test_partial_failure_rest_still_process(self, admin_client, household):
        """Criterion 4: a stale (already-approved) instance fails alone; the
        rest of the batch still approves."""
        insts = _awaiting(household, 3)
        insts[1].status = ChoreInstance.Status.APPROVED
        insts[1].save(update_fields=["status"])

        resp = admin_client.post(APPROVE_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")
        assert resp.status_code == 200
        assert len(resp.data["approved"]) == 2
        assert [f["id"] for f in resp.data["failed"]] == [str(insts[1].id)]
        for inst in (insts[0], insts[2]):
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.APPROVED

    def test_latest_due_only_points_and_xp(self, admin_client, household):
        """Criterion 5: the #6 guard holds on the approve-all path — points
        credit on the latest-due sibling only.

        ★ XP engine: the XP half of this invariant is gone. The points guard
        must stay exactly as it was, and total_xp must not move at all — XP is
        awarded per period, not per approval."""
        insts = _awaiting(household, 2, points=10)
        resp = admin_client.post(APPROVE_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")
        assert resp.status_code == 200
        for inst in insts:
            inst.refresh_from_db()
        assert [i.xp_awarded for i in insts] == [0, 10]
        kid = Profile.objects.get(pk=insts[0].assigned_to_id)
        assert kid.points_balance == 10
        assert kid.total_xp == 0, "XP engine: approving credits points, never XP"

    def test_approved_is_final_no_double_credit(self, admin_client, household):
        """Criterion 6: re-running the batch cannot re-credit — the status
        guard (backed by the unique one-credit-per-instance constraints)
        rejects every already-approved instance and no balances move."""
        insts = _awaiting(household, 2, points=10)
        ids = [str(i.id) for i in insts]
        assert admin_client.post(APPROVE_URL, {"instance_ids": ids}, format="json").status_code == 200
        balance = Profile.objects.get(pk=insts[0].assigned_to_id).points_balance

        resp = admin_client.post(APPROVE_URL, {"instance_ids": ids}, format="json")
        assert resp.status_code == 200
        assert resp.data["approved"] == []
        assert len(resp.data["failed"]) == 2
        assert Profile.objects.get(pk=insts[0].assigned_to_id).points_balance == balance

    def test_requires_admin_token(self, owner_client, household):
        inst = _awaiting(household, 1)[0]
        resp = owner_client.post(APPROVE_URL, {"instance_ids": [str(inst.id)]}, format="json")
        assert resp.status_code == 403

    def test_self_approve_no_bonus(self, admin_client, household):
        # Approver == assignee (admin clearing their own queue). Once carried
        # the self-approve guard against the +5 bonus; with the bonus retired
        # this now pins the simpler invariant — no BONUS row on any path, and
        # no XP from approving anything.
        approver = ProfileFactory(household=household, admin=True)
        insts = _awaiting(household, 2, assigned_to=approver)
        xp_before = approver.total_xp
        resp = admin_client.post(
            APPROVE_URL,
            {"instance_ids": [str(i.id) for i in insts], "approver_profile_id": str(approver.id)},
            format="json",
        )
        assert resp.status_code == 200
        assert "approver_xp_granted" not in resp.data
        assert not XPTransaction.objects.filter(source=XPTransaction.Source.BONUS).exists()
        approver.refresh_from_db()
        assert approver.total_xp == xp_before

    def test_non_admin_approver_rejected(self, admin_client, household):
        kid = ProfileFactory(household=household)
        inst = _awaiting(household, 1)[0]
        resp = admin_client.post(
            APPROVE_URL,
            {"instance_ids": [str(inst.id)], "approver_profile_id": str(kid.id)},
            format="json",
        )
        assert resp.status_code == 403
        inst.refresh_from_db()
        assert inst.status == ChoreInstance.Status.AWAITING_APPROVAL


class TestBulkApproveBatchedPush:
    """The batch ships ONE Expo publish, after COMMIT.

    bulk_approve is the only push site whose count is unbounded (kids × badge
    tiers), so ~15 sequential sends × the 10s read budget is ~150s against
    Heroku's 30s router — PUSH_TIMEOUT bounds each call, not the aggregate.
    Batching is a transport change only: the rows, and therefore the banners a
    kid sees, are unchanged. See docs/sweeps/PUSH_INSIDE_TRANSACTION_RECON.md.
    """

    def _two_kids(self, household):
        kid_a = ProfileFactory(household=household, name="Ada")
        kid_b = ProfileFactory(household=household, name="Sam")
        return (
            kid_a,
            kid_b,
            _awaiting(household, 2, assigned_to=kid_a) + _awaiting(household, 2, assigned_to=kid_b),
        )

    def test_one_batched_publish_carries_every_row_and_no_per_row_send(
        self, admin_client, household, django_capture_on_commit_callbacks
    ):
        kid_a, kid_b, insts = self._two_kids(household)

        with (
            patch("apps.chores.views.send_expo_push_bulk") as bulk,
            # ★ Patch target matters. notify() does `from .push import
            # send_expo_push`, so it calls the name bound in *services* —
            # patching apps.notifications.push.send_expo_push leaves that
            # reference untouched and the assertion below passes for free.
            # (It also has to be this target to override the autouse _no_push
            # fixture, which stubs the same name.) Verified by ablation:
            # dropping defer_push=True fails this test only with this target.
            patch("apps.notifications.services.send_expo_push") as single,
            django_capture_on_commit_callbacks(execute=True),
        ):
            resp = admin_client.post(APPROVE_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")

        assert resp.status_code == 200
        # ONE publish for the whole batch, not one per notification.
        assert bulk.call_count == 1
        # ...and the per-notification path is not also firing behind it.
        assert single.call_count == 0

        # ★ The equivalence that matters: the rows QUEUED are exactly the rows
        # CREATED — nothing dropped, nothing merged, nothing invented. Asserted
        # by id rather than by type counts so it stays true as badge-tier
        # thresholds move (this batch already crosses one, which is why the
        # inventory below is not just the two summaries).
        queued = bulk.call_args.args[0]
        created = Notification.objects.filter(profile_id__in=[kid_a.id, kid_b.id])
        assert {n.id for n in queued} == set(created.values_list("id", flat=True))
        assert {n.profile_id for n in queued} == {kid_a.id, kid_b.id}
        # And it really is a multi-type batch, so "one call carries all" is a
        # meaningful claim rather than a single-row tautology.
        assert Notification.Type.CHORE_APPROVED in {n.type for n in queued}
        assert len(queued) > 2

    def test_rows_are_unchanged_by_batching(self, admin_client, household):
        """★ Equivalence: batching must not merge or drop a notification. The
        rows are what the kid sees, and send_expo_push_bulk emits one message
        per (row × active token), so identical rows mean identical banners.
        """
        kid_a, kid_b, insts = self._two_kids(household)
        # Each kid's siblings belong to their own chore (ChoreFactory sequences
        # the name), so read it back rather than hardcoding.
        name_by_kid = {i.assigned_to_id: i.chore.name for i in insts}

        resp = admin_client.post(APPROVE_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")

        assert resp.status_code == 200
        for kid in (kid_a, kid_b):
            rows = Notification.objects.filter(profile=kid, type=Notification.Type.CHORE_APPROVED)
            assert rows.count() == 1  # ONE summary per kid, exactly as before
            assert rows.get().body == f'2 "{name_by_kid[kid.id]}" have been approved. You earned 10 pts.'
            # Per-type inventory unchanged: one summary, at most one level-up,
            # and one badge row per tier actually crossed.
            assert Notification.objects.filter(profile=kid, type=Notification.Type.LEVEL_UP).count() <= 1

    def test_publish_is_deferred_until_after_commit(self, admin_client, household, django_capture_on_commit_callbacks):
        """★ The send must not run inside the view's transaction — it would sit
        there holding this batch's select_for_update locks across a call to
        Expo, which is the exact thing #702 removed. `defer_push=True` returns
        from notify() BEFORE notify()'s own on_commit block, so bulk_approve
        has to wrap the batched send itself.

        Without the capture, the test's transaction never commits and the
        callback never runs — which is precisely what proves it is on_commit.
        """
        _, _, insts = self._two_kids(household)
        payload = {"instance_ids": [str(i.id) for i in insts]}

        with patch("apps.chores.views.send_expo_push_bulk") as bulk:
            assert admin_client.post(APPROVE_URL, payload, format="json").status_code == 200
            assert bulk.call_count == 0, "the send ran inside the transaction"

        # Positive control: with commit captured, it does fire — so the
        # assertion above means "deferred", not "never sent".
        for inst in insts:
            ChoreInstance.objects.filter(pk=inst.pk).update(status=ChoreInstance.Status.AWAITING_APPROVAL)
        Notification.objects.all().delete()
        with (
            patch("apps.chores.views.send_expo_push_bulk") as bulk,
            django_capture_on_commit_callbacks(execute=True),
        ):
            assert admin_client.post(APPROVE_URL, payload, format="json").status_code == 200
        assert bulk.call_count == 1

    def test_recipient_with_notifications_off_is_not_queued(
        self, admin_client, household, django_capture_on_commit_callbacks
    ):
        """notify() returns None for an opted-out recipient — no row exists, so
        nothing may reach the batch (the `if notification is not None` filter).
        """
        kid = ProfileFactory(household=household, notifications_enabled=False)
        insts = _awaiting(household, 2, assigned_to=kid)

        with (
            patch("apps.chores.views.send_expo_push_bulk") as bulk,
            django_capture_on_commit_callbacks(execute=True),
        ):
            resp = admin_client.post(APPROVE_URL, {"instance_ids": [str(i.id) for i in insts]}, format="json")

        assert resp.status_code == 200
        assert not Notification.objects.filter(profile=kid).exists()
        assert bulk.call_args.args[0] == []
