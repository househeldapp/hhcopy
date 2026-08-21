"""UR #6 — latest-due-only guard (global, all three doors).

Bryson: "points should not be earned from past due chores — only the latest
completed instance earns points." The guard lives in
_effective_reward_points at the credit chokepoint, so bulk_complete,
approve-each, and one-by-one complete all inherit it. Per (chore, assignee),
only the instance with the LATEST due date among those already due earns;
older backlog siblings resolve to APPROVED with a 0-amount credit (the
ordinary zero-point-chore shape).

Catch-up revision (Bryson #2): XP now takes the SAME latest-due-only guard —
a caught-up backlog moves level/badge XP by ONE instance, not N. This
reverses UR #6's deliberate points-vs-XP split (XP used to credit per
instance). On-time completions still earn full XP by construction.

Invariant map (execution doc):
1. bulk/approve/one-by-one backlog -> exactly one credit (latest-due)
2. resolution ORDER never changes the outcome (out-of-order safe)
3. on-time completion unchanged (full points)
4. integrity floor intact (no re-credit; approved-is-final untouched)
5. ★ XP engine: NO completion path moves total_xp — XP is a period award

Note: instance.xp_awarded carries the user-facing POINTS figure (approve
notification + catch-up toast render it as "pts"), so it is 0 on non-latest
siblings.

★ Invariant 5 was inverted by the XP engine. It used to read "XP mirrors
points" and assert total_xp moved by one instance value per catch-up. XP is now
a profile's proportional share of the EFFORT assigned in a household-local
period, awarded once at period close by `gamification.period_award` — so every
completion door must leave total_xp at 0. The assertions below were retargeted
rather than deleted: proving XP does NOT move on these paths is exactly the
coupling break, and the point of keeping them here is that the latest-due
points guard must stay intact while the XP half goes away.
"""

from __future__ import annotations

from datetime import date, timedelta
from unittest.mock import patch

import pytest

from apps.allowance.models import PointTransaction
from apps.chores.models import ChoreInstance
from apps.gamification.models import XPTransaction
from apps.users.admin_token import issue_admin_token
from factories import ChoreFactory, ChoreInstanceFactory, ProfileFactory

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


def _backlog(household, n, *, requires_approval=False, points=10):
    """n instances of ONE chore for ONE kid, due n..1 days ago (index order =
    oldest first; the last element is the latest-due)."""
    chore = ChoreFactory(
        household=household,
        requires_approval=requires_approval,
        reward_points=points,
    )
    profile = ProfileFactory(household=household)
    return [
        ChoreInstanceFactory(
            chore=chore,
            assigned_to=profile,
            due_date=date.today() - timedelta(days=n - i),
        )
        for i in range(n)
    ]


def _complete(client, inst):
    return client.post(
        f"/api/chores/instances/{inst.id}/complete/",
        {"checklist_completed": {}, "photos": []},
        format="json",
    )


def _balance(inst):
    inst.assigned_to.refresh_from_db()
    return inst.assigned_to.points_balance


def _xp(inst):
    inst.assigned_to.refresh_from_db()
    return inst.assigned_to.total_xp


class TestBulkDoor:
    def test_backlog_credits_only_latest_due(self, admin_client, household):
        backlog = _backlog(household, 3, points=10)
        resp = admin_client.post(BULK_URL, {"instance_ids": [str(i.id) for i in backlog]}, format="json")
        assert resp.status_code == 200
        for inst in backlog:
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.APPROVED
        # Invariant 1: one POINTS credit, on the latest-due sibling.
        assert [i.xp_awarded for i in backlog] == [0, 0, 10]
        assert _balance(backlog[0]) == 10
        # Invariant 5 (XP engine): the bulk door moves no XP at all.
        assert _xp(backlog[0]) == 0
        # Points ledger matches the balance: one 10-amount row (the latest),
        # older siblings carry the ordinary zero-point-chore 0-amount rows.
        rows = PointTransaction.objects.filter(
            reference_id__in=[i.id for i in backlog],
            type=PointTransaction.Type.CHORE_REWARD,
        )
        assert sorted(r.amount for r in rows) == [0, 0, 10]
        assert rows.get(amount=10).reference_id == backlog[-1].id
        # ★ XP engine: the chore XP ledger is now EMPTY on every completion
        # path. `award_for_chore_completion` skips the XPTransaction write when
        # the amount is 0, deliberately — one no-op row per completion would
        # both pad the ledger and land in the leaderboard's windowed aggregate,
        # making a genuinely quiet week indistinguishable from a busy one.
        xp_rows = XPTransaction.objects.filter(
            reference_id__in=[i.id for i in backlog],
            source=XPTransaction.Source.CHORE,
        )
        assert list(xp_rows) == []


class TestOneByOneDoor:
    def test_oldest_first_credits_only_latest(self, owner_client, household):
        backlog = _backlog(household, 3, points=10)
        for inst in backlog:  # oldest -> newest
            assert _complete(owner_client, inst).status_code == 200
        for inst in backlog:
            inst.refresh_from_db()
        assert [i.xp_awarded for i in backlog] == [0, 0, 10]
        assert _balance(backlog[0]) == 10

    def test_out_of_order_latest_first_no_steal_no_double(self, owner_client, household):
        # Invariant 2: resolving the latest FIRST must not let the older
        # siblings claim a second credit afterwards.
        backlog = _backlog(household, 3, points=10)
        order = [backlog[-1], backlog[0], backlog[1]]  # latest, then older two
        for inst in order:
            assert _complete(owner_client, inst).status_code == 200
        for inst in backlog:
            inst.refresh_from_db()
        assert [i.xp_awarded for i in backlog] == [0, 0, 10]
        assert _balance(backlog[0]) == 10
        assert _xp(backlog[0]) == 0  # XP engine: no XP on the completion door


class TestApproveDoor:
    def test_approve_each_credits_only_latest(self, admin_client, household):
        backlog = _backlog(household, 3, requires_approval=True, points=10)
        # Kid completes everything -> parent queue.
        for inst in backlog:
            assert _complete(admin_client, inst).status_code == 200
            inst.refresh_from_db()
            assert inst.status == ChoreInstance.Status.AWAITING_APPROVAL
        # Parent approves one by one (oldest first).
        for inst in backlog:
            resp = admin_client.post(f"/api/chores/instances/{inst.id}/approve/", {}, format="json")
            assert resp.status_code == 200
        for inst in backlog:
            inst.refresh_from_db()
        assert [i.xp_awarded for i in backlog] == [0, 0, 10]
        assert _balance(backlog[0]) == 10
        assert _xp(backlog[0]) == 0  # XP engine: none on the approve door either

    def test_approve_out_of_order_same_outcome(self, admin_client, household):
        backlog = _backlog(household, 2, requires_approval=True, points=10)
        for inst in backlog:
            _complete(admin_client, inst)
        # Approve the LATEST first, then the older one.
        for inst in (backlog[1], backlog[0]):
            resp = admin_client.post(f"/api/chores/instances/{inst.id}/approve/", {}, format="json")
            assert resp.status_code == 200
        for inst in backlog:
            inst.refresh_from_db()
        assert [i.xp_awarded for i in backlog] == [0, 10]
        assert _balance(backlog[0]) == 10


class TestUnaffectedPaths:
    def test_on_time_single_instance_credits_normally(self, owner_client, household):
        # Invariant 3: factory default due_date=today, no siblings — a normal
        # single on-time completion still earns its FULL POINTS. The XP engine
        # removed the XP half: points are per-completion, XP is per-period.
        chore = ChoreFactory(household=household, requires_approval=False, reward_points=10)
        inst = ChoreInstanceFactory(chore=chore, assigned_to=ProfileFactory(household=household))
        assert _complete(owner_client, inst).status_code == 200
        inst.refresh_from_db()
        assert inst.xp_awarded == 10
        assert _balance(inst) == 10
        assert _xp(inst) == 0, "XP engine: completion credits points, never XP"

    def test_future_sibling_does_not_block_todays_credit(self, owner_client, household):
        # Tomorrow's already-generated instance is not "due by now" and must
        # not suppress today's on-time credit.
        chore = ChoreFactory(household=household, requires_approval=False, reward_points=10)
        profile = ProfileFactory(household=household)
        today = ChoreInstanceFactory(chore=chore, assigned_to=profile, due_date=date.today())
        ChoreInstanceFactory(chore=chore, assigned_to=profile, due_date=date.today() + timedelta(days=1))
        assert _complete(owner_client, today).status_code == 200
        today.refresh_from_db()
        assert today.xp_awarded == 10

    def test_other_chores_and_other_assignees_do_not_block(self, owner_client, household):
        # Sibling scope is (chore, assignee): kid B's newer instance of the
        # SAME chore must not steal kid A's credit, and a different chore's
        # newer instance must not either.
        chore = ChoreFactory(household=household, requires_approval=False, reward_points=10)
        kid_a = ProfileFactory(household=household)
        kid_b = ProfileFactory(household=household)
        a_old = ChoreInstanceFactory(chore=chore, assigned_to=kid_a, due_date=date.today() - timedelta(days=2))
        ChoreInstanceFactory(chore=chore, assigned_to=kid_b, due_date=date.today() - timedelta(days=1))
        other = ChoreFactory(household=household, requires_approval=False, reward_points=10)
        ChoreInstanceFactory(chore=other, assigned_to=kid_a, due_date=date.today() - timedelta(days=1))
        assert _complete(owner_client, a_old).status_code == 200
        a_old.refresh_from_db()
        assert a_old.xp_awarded == 10  # a_old IS kid A's latest for THIS chore


class TestIntegrityFloor:
    def test_zero_credited_older_sibling_cannot_be_recompleted(self, owner_client, household):
        # Invariant 4: the guard reduces amounts; it must not weaken the
        # approved-is-final + one-credit-per-instance floor.
        backlog = _backlog(household, 2, points=10)
        for inst in backlog:
            _complete(owner_client, inst)
        older = backlog[0]
        older.refresh_from_db()
        assert older.status == ChoreInstance.Status.APPROVED
        assert older.xp_awarded == 0
        resp = _complete(owner_client, older)
        assert resp.status_code == 400
        assert _balance(older) == 10  # unchanged

    def test_latest_cannot_double_credit(self, owner_client, household):
        backlog = _backlog(household, 2, points=10)
        latest = backlog[1]
        assert _complete(owner_client, latest).status_code == 200
        assert _complete(owner_client, latest).status_code == 400
        assert _balance(latest) == 10
