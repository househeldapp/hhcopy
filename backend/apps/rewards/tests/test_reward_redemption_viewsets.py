"""T-1 Phase B (Backend P1) — Reward + Redemption viewsets.

Reward CRUD (open reads, admin+entitlement-gated writes) and the redemption
money path: purchase (point deduction, eligibility, auto-approve vs pending),
approve, deny (point refund), fulfill.
"""

from __future__ import annotations

import pytest

from apps.allowance.models import PointTransaction
from apps.notifications.models import Notification
from apps.rewards.models import Redemption, Reward
from apps.users.admin_token import issue_admin_token
from factories import (
    HouseholdSubscriptionFactory,
    ProfileFactory,
    RedemptionFactory,
    RewardFactory,
)

pytestmark = pytest.mark.django_db

REWARDS_URL = "/api/rewards/"
REDEMPTIONS_URL = "/api/rewards/redemptions/"


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture()
def admin_client(api_client, household):
    """Owner JWT + valid admin token + active subscription (admin writes)."""
    HouseholdSubscriptionFactory(household=household, active=True)
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


def _rows(resp):
    return resp.data["results"] if isinstance(resp.data, dict) and "results" in resp.data else resp.data


class TestRewardViewSet:
    def test_list_returns_only_own_household_rewards(self, owner_client, household):
        RewardFactory(household=household, name="Mine")
        RewardFactory(name="Theirs")
        resp = owner_client.get(REWARDS_URL)
        assert resp.status_code == 200
        names = {r["name"] for r in _rows(resp)}
        assert "Mine" in names and "Theirs" not in names

    def test_create_requires_admin_token(self, owner_client):
        # Authenticated but no admin token → 403 admin_token_required.
        resp = owner_client.post(REWARDS_URL, {"name": "X", "icon": "🎁"}, format="json")
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"

    def test_admin_creates_reward(self, admin_client, household):
        resp = admin_client.post(
            REWARDS_URL, {"name": "Movie", "icon": "🎬", "user_pricing": {"__all__": 10}}, format="json"
        )
        assert resp.status_code == 201
        assert Reward.objects.filter(household=household, name="Movie").exists()

    def test_rejects_negative_user_pricing(self, admin_client):
        """SECURITY_SWEEP #7 — a negative price would credit the kid on redeem."""
        resp = admin_client.post(
            REWARDS_URL, {"name": "Bad", "icon": "🎁", "user_pricing": {"__all__": -10}}, format="json"
        )
        assert resp.status_code == 400

    def test_rejects_zero_user_pricing(self, admin_client):
        resp = admin_client.post(
            REWARDS_URL, {"name": "Free", "icon": "🎁", "user_pricing": {"__all__": 0}}, format="json"
        )
        assert resp.status_code == 400

    def test_rejects_non_integer_user_pricing(self, admin_client):
        resp = admin_client.post(
            REWARDS_URL, {"name": "Junk", "icon": "🎁", "user_pricing": {"__all__": "abc"}}, format="json"
        )
        assert resp.status_code == 400

    def test_accepts_positive_user_pricing(self, admin_client, household):
        resp = admin_client.post(
            REWARDS_URL, {"name": "Good", "icon": "🎁", "user_pricing": {"__all__": 25}}, format="json"
        )
        assert resp.status_code == 201

    def test_admin_updates_reward(self, admin_client, household):
        reward = RewardFactory(household=household, name="Old")
        resp = admin_client.patch(f"{REWARDS_URL}{reward.id}/", {"name": "New"}, format="json")
        assert resp.status_code == 200
        reward.refresh_from_db()
        assert reward.name == "New"

    def test_admin_deletes_reward(self, admin_client, household):
        reward = RewardFactory(household=household)
        resp = admin_client.delete(f"{REWARDS_URL}{reward.id}/")
        assert resp.status_code == 204
        assert not Reward.objects.filter(pk=reward.pk).exists()


class TestRedemptionPurchase:
    def test_purchase_no_approval_auto_fulfills(self, owner_client, household):
        """Reward Delivery re-arch (decision 2): a no-approval reward has no
        delivery step — it's FULFILLED + delivered_at at purchase. Points
        deduct exactly once and never move again."""
        kid = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(household=household, user_pricing={"__all__": 30}, requires_approval=False)
        resp = owner_client.post(
            REDEMPTIONS_URL, {"reward_id": str(reward.id), "profile_id": str(kid.id)}, format="json"
        )
        assert resp.status_code == 201
        assert resp.data["status"] == Redemption.Status.FULFILLED
        assert resp.data["delivered_at"] is not None
        kid.refresh_from_db()
        assert kid.points_balance == 70
        # Exactly one debit, no other movement (no credit/refund on auto-fulfill).
        assert (
            PointTransaction.objects.filter(profile=kid, type=PointTransaction.Type.REWARD_REDEEMED, amount=-30).count()
            == 1
        )
        assert PointTransaction.objects.filter(profile=kid).count() == 1

    def test_scheduled_no_approval_reward_waits_for_a_parent(self, owner_client, household):
        """★ CHANGED for sweep S-17. This was `..._still_auto_fulfills` and pinned
        "Decision 3": on a no-approval reward, scheduling is moot and it fulfils
        at purchase. That is the behaviour S-17 reported ("redeemed instantly,
        no date, no parent"), and #801 already made the editors store approval ON
        for any scheduled reward. A stored scheduling-on / approval-off row (pre-
        #801, onboarding, model defaults) now needs a parent: PENDING, dated,
        never fulfilled at purchase. See test_scheduled_purchase_rule.py."""
        kid = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(
            household=household, user_pricing={"__all__": 30}, requires_scheduling=True, requires_approval=False
        )
        resp = owner_client.post(
            REDEMPTIONS_URL,
            {
                "reward_id": str(reward.id),
                "profile_id": str(kid.id),
                "scheduled_date": "2026-12-25",
                "scheduled_time": "09:00",
            },
            format="json",
        )
        assert resp.status_code == 201
        assert resp.data["status"] == Redemption.Status.PENDING
        assert resp.data["delivered_at"] is None

    def test_purchase_requiring_approval_is_pending_and_notifies_admins(self, owner_client, household):
        admin = ProfileFactory(household=household, admin=True)
        kid = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(household=household, user_pricing={"__all__": 25}, requires_approval=True)
        resp = owner_client.post(
            REDEMPTIONS_URL, {"reward_id": str(reward.id), "profile_id": str(kid.id)}, format="json"
        )
        assert resp.status_code == 201
        assert resp.data["status"] == Redemption.Status.PENDING
        assert Notification.objects.filter(profile=admin, type=Notification.Type.REWARD_PENDING_APPROVAL).exists()

    def test_insufficient_points_rejected(self, owner_client, household):
        kid = ProfileFactory(household=household, points_balance=5)
        reward = RewardFactory(household=household, user_pricing={"__all__": 50})
        resp = owner_client.post(
            REDEMPTIONS_URL, {"reward_id": str(reward.id), "profile_id": str(kid.id)}, format="json"
        )
        assert resp.status_code == 400
        kid.refresh_from_db()
        assert kid.points_balance == 5  # unchanged

    def test_ineligible_profile_rejected(self, owner_client, household):
        kid = ProfileFactory(household=household, points_balance=100)
        other = ProfileFactory(household=household)
        reward = RewardFactory(household=household, user_pricing={"__all__": 10}, assigned_users=[str(other.id)])
        resp = owner_client.post(
            REDEMPTIONS_URL, {"reward_id": str(reward.id), "profile_id": str(kid.id)}, format="json"
        )
        assert resp.status_code == 400

    def test_purchase_persists_kid_comment(self, owner_client, household):
        """Bryson QA-B #2: optional kid note survives the round trip."""
        kid = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(household=household, user_pricing={"__all__": 30})
        resp = owner_client.post(
            REDEMPTIONS_URL,
            {
                "reward_id": str(reward.id),
                "profile_id": str(kid.id),
                "kid_comment": "Can we do the blue one please?",
            },
            format="json",
        )
        assert resp.status_code == 201
        assert resp.data["kid_comment"] == "Can we do the blue one please?"
        redemption = Redemption.objects.get(id=resp.data["id"])
        assert redemption.kid_comment == "Can we do the blue one please?"

    def test_purchase_without_comment_defaults_blank(self, owner_client, household):
        kid = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(household=household, user_pricing={"__all__": 30})
        resp = owner_client.post(
            REDEMPTIONS_URL, {"reward_id": str(reward.id), "profile_id": str(kid.id)}, format="json"
        )
        assert resp.status_code == 201
        assert resp.data["kid_comment"] == ""

    def test_purchase_comment_over_500_chars_rejected(self, owner_client, household):
        kid = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(household=household, user_pricing={"__all__": 30})
        resp = owner_client.post(
            REDEMPTIONS_URL,
            {"reward_id": str(reward.id), "profile_id": str(kid.id), "kid_comment": "x" * 501},
            format="json",
        )
        assert resp.status_code == 400
        kid.refresh_from_db()
        assert kid.points_balance == 100  # nothing deducted

    def test_reward_with_no_price_for_profile_rejected(self, owner_client, household):
        kid = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(household=household, user_pricing={})  # no price
        resp = owner_client.post(
            REDEMPTIONS_URL, {"reward_id": str(reward.id), "profile_id": str(kid.id)}, format="json"
        )
        assert resp.status_code == 400


class TestRedemptionAdminActions:
    def test_approve_pending_sets_approved_and_notifies(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=0)
        redemption = RedemptionFactory(reward__household=household, profile=kid, status=Redemption.Status.PENDING)
        resp = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/approve/", {}, format="json")
        assert resp.status_code == 200
        redemption.refresh_from_db()
        assert redemption.status == Redemption.Status.APPROVED
        assert redemption.processed_at is not None
        assert Notification.objects.filter(profile=kid, type=Notification.Type.REWARD_APPROVED).exists()

    def test_approve_non_pending_rejected(self, admin_client, household):
        redemption = RedemptionFactory(reward__household=household, status=Redemption.Status.APPROVED)
        resp = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/approve/", {}, format="json")
        assert resp.status_code == 400

    def test_deny_non_pending_rejected_no_clawback(self, admin_client, household):
        """Guardrail: approved-is-final. Deny only works from PENDING — an
        APPROVED redemption can't be denied (no APPROVED→DENIED clawback), and
        no points move on the rejected attempt."""
        kid = ProfileFactory(household=household, points_balance=40)
        redemption = RedemptionFactory(
            reward__household=household,
            profile=kid,
            status=Redemption.Status.APPROVED,
            points_spent=30,
        )
        tx_before = PointTransaction.objects.filter(profile=kid).count()
        resp = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/deny/", {"reason": "too late"}, format="json")
        assert resp.status_code == 400
        redemption.refresh_from_db()
        assert redemption.status == Redemption.Status.APPROVED  # unchanged
        kid.refresh_from_db()
        assert kid.points_balance == 40  # no refund
        assert PointTransaction.objects.filter(profile=kid).count() == tx_before

    def test_deny_refunds_points_and_records_transaction(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=20)
        redemption = RedemptionFactory(
            reward__household=household,
            profile=kid,
            status=Redemption.Status.PENDING,
            points_spent=30,
        )
        resp = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/deny/", {"reason": "Not today"}, format="json")
        assert resp.status_code == 200
        redemption.refresh_from_db()
        assert redemption.status == Redemption.Status.DENIED
        kid.refresh_from_db()
        assert kid.points_balance == 50  # 20 + 30 refunded
        assert PointTransaction.objects.filter(
            profile=kid, type=PointTransaction.Type.REWARD_REFUNDED, amount=30
        ).exists()

    def test_deny_twice_refunds_exactly_once(self, admin_client, household):
        """DATA_INTEGRITY #1 — reward refunds have no DB uniqueness backstop, so
        the PENDING compare-and-set (now under select_for_update) is the only
        guard against a double-tapped deny minting points. A second deny must
        400 with no second refund and exactly one REWARD_REFUNDED ledger row."""
        kid = ProfileFactory(household=household, points_balance=20)
        redemption = RedemptionFactory(
            reward__household=household,
            profile=kid,
            status=Redemption.Status.PENDING,
            points_spent=30,
        )
        first = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/deny/", {"reason": "no"}, format="json")
        second = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/deny/", {"reason": "no"}, format="json")
        assert first.status_code == 200
        assert second.status_code == 400  # already DENIED — guard holds
        redemption.refresh_from_db()
        assert redemption.status == Redemption.Status.DENIED
        kid.refresh_from_db()
        assert kid.points_balance == 50  # 20 + 30, refunded once (not 80)
        assert (
            PointTransaction.objects.filter(profile=kid, type=PointTransaction.Type.REWARD_REFUNDED, amount=30).count()
            == 1
        )

    def test_approve_then_deny_cannot_both_keep_and_refund(self, admin_client, household):
        """DATA_INTEGRITY #2 — an approve racing a deny must not leave the kid
        APPROVED (entitled to the reward) *and* refunded. Once APPROVED, deny is
        a no-op 400: no points move, no REWARD_REFUNDED row, status stays final."""
        kid = ProfileFactory(household=household, points_balance=0)
        redemption = RedemptionFactory(
            reward__household=household,
            profile=kid,
            status=Redemption.Status.PENDING,
            points_spent=30,
        )
        approve = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/approve/", {}, format="json")
        deny = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/deny/", {"reason": "late"}, format="json")
        assert approve.status_code == 200
        assert deny.status_code == 400  # approved-is-final — no clawback
        redemption.refresh_from_db()
        assert redemption.status == Redemption.Status.APPROVED
        kid.refresh_from_db()
        assert kid.points_balance == 0  # no refund — kid keeps the reward, not the points
        assert not PointTransaction.objects.filter(profile=kid, type=PointTransaction.Type.REWARD_REFUNDED).exists()

    def test_fulfill_approved_redemption(self, admin_client, household):
        redemption = RedemptionFactory(reward__household=household, status=Redemption.Status.APPROVED)
        resp = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/fulfill/", {}, format="json")
        assert resp.status_code == 200
        redemption.refresh_from_db()
        assert redemption.status == Redemption.Status.FULFILLED
        # Bryson QA-B #1: fulfill stamps the delivery timestamp.
        assert redemption.delivered_at is not None
        assert resp.data["delivered_at"] is not None

    def test_fulfill_non_approved_rejected(self, admin_client, household):
        redemption = RedemptionFactory(reward__household=household, status=Redemption.Status.PENDING)
        resp = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/fulfill/", {}, format="json")
        assert resp.status_code == 400

    def test_fulfill_moves_no_points(self, admin_client, household):
        """Bryson QA-B #1: delivery is tracking only — no credit, no refund."""
        kid = ProfileFactory(household=household, points_balance=40)
        redemption = RedemptionFactory(
            reward__household=household,
            profile=kid,
            status=Redemption.Status.APPROVED,
            points_spent=30,
        )
        tx_before = PointTransaction.objects.filter(profile=kid).count()
        resp = admin_client.post(f"{REDEMPTIONS_URL}{redemption.id}/fulfill/", {}, format="json")
        assert resp.status_code == 200
        kid.refresh_from_db()
        assert kid.points_balance == 40  # unchanged
        assert PointTransaction.objects.filter(profile=kid).count() == tx_before

    def test_fulfill_requires_admin_token(self, owner_client, household):
        """Bryson QA-B #1: fulfill joined _ADMIN_ACTIONS — bare JWT is rejected."""
        redemption = RedemptionFactory(reward__household=household, status=Redemption.Status.APPROVED)
        resp = owner_client.post(f"{REDEMPTIONS_URL}{redemption.id}/fulfill/", {}, format="json")
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"
        redemption.refresh_from_db()
        assert redemption.status == Redemption.Status.APPROVED

    def test_approve_requires_admin_token(self, owner_client, household):
        redemption = RedemptionFactory(reward__household=household, status=Redemption.Status.PENDING)
        resp = owner_client.post(f"{REDEMPTIONS_URL}{redemption.id}/approve/", {}, format="json")
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"


class TestRedemptionDeliveryHistory:
    """Reward Delivery re-arch (decision 4): the history page reuses
    GET /redemptions/?status=fulfilled — auto-fulfilled and parent-delivered
    rewards must appear uniformly."""

    def test_fulfilled_filter_returns_auto_and_parent_delivered(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=100)
        # Auto-fulfilled: a no-approval purchase.
        no_appr = RewardFactory(household=household, user_pricing={"__all__": 10}, requires_approval=False)
        admin_client.post(REDEMPTIONS_URL, {"reward_id": str(no_appr.id), "profile_id": str(kid.id)}, format="json")
        # Parent-delivered: an approval reward → approve → fulfill.
        appr = RewardFactory(household=household, user_pricing={"__all__": 10}, requires_approval=True)
        r2 = admin_client.post(REDEMPTIONS_URL, {"reward_id": str(appr.id), "profile_id": str(kid.id)}, format="json")
        rid = r2.data["id"]
        admin_client.post(f"{REDEMPTIONS_URL}{rid}/approve/", {}, format="json")
        admin_client.post(f"{REDEMPTIONS_URL}{rid}/fulfill/", {}, format="json")

        resp = admin_client.get(f"{REDEMPTIONS_URL}?status=fulfilled")
        assert resp.status_code == 200
        rows = _rows(resp)
        assert len(rows) == 2
        assert all(r["status"] == Redemption.Status.FULFILLED for r in rows)
        assert all(r["delivered_at"] is not None for r in rows)

    def test_history_filterable_by_profile(self, admin_client, household):
        kid_a = ProfileFactory(household=household, points_balance=100)
        kid_b = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(household=household, user_pricing={"__all__": 10}, requires_approval=False)
        admin_client.post(REDEMPTIONS_URL, {"reward_id": str(reward.id), "profile_id": str(kid_a.id)}, format="json")
        admin_client.post(REDEMPTIONS_URL, {"reward_id": str(reward.id), "profile_id": str(kid_b.id)}, format="json")
        resp = admin_client.get(f"{REDEMPTIONS_URL}?status=fulfilled&profile={kid_a.id}")
        rows = _rows(resp)
        assert len(rows) == 1
        assert str(rows[0]["profile"]) == str(kid_a.id)


class TestRedemptionDeletionRefund:
    """DATA_INTEGRITY #3 — deleting a debited redemption (directly, or via its
    Reward's CASCADE) must refund the kid's already-spent points, exactly once,
    instead of silently stranding them."""

    def test_delete_debited_redemption_refunds_once(self, admin_client, household):
        # balance 70 simulates a kid who spent 30 of an original 100 at purchase.
        kid = ProfileFactory(household=household, points_balance=70)
        redemption = RedemptionFactory(
            reward__household=household,
            profile=kid,
            status=Redemption.Status.PENDING,
            points_spent=30,
        )
        resp = admin_client.delete(f"{REDEMPTIONS_URL}{redemption.id}/")
        assert resp.status_code == 204
        assert not Redemption.objects.filter(pk=redemption.pk).exists()
        kid.refresh_from_db()
        assert kid.points_balance == 100  # 70 + 30 refunded
        assert (
            PointTransaction.objects.filter(
                profile=kid, type=PointTransaction.Type.REWARD_REFUNDED, amount=30, reference_id=redemption.id
            ).count()
            == 1
        )

    def test_delete_denied_redemption_does_not_refund_again(self, admin_client, household):
        """A DENIED redemption was already refunded at deny time — deleting it
        must NOT refund a second time."""
        kid = ProfileFactory(household=household, points_balance=50)
        redemption = RedemptionFactory(
            reward__household=household,
            profile=kid,
            status=Redemption.Status.DENIED,
            points_spent=30,
        )
        resp = admin_client.delete(f"{REDEMPTIONS_URL}{redemption.id}/")
        assert resp.status_code == 204
        kid.refresh_from_db()
        assert kid.points_balance == 50  # unchanged — no second refund
        assert not PointTransaction.objects.filter(profile=kid, type=PointTransaction.Type.REWARD_REFUNDED).exists()

    def test_delete_reward_refunds_pending_redemptions_not_strands(self, admin_client, household):
        """Deleting a Reward CASCADE-deletes its redemptions; debited PENDING
        ones must be refunded first, not silently stranded."""
        kid = ProfileFactory(household=household, points_balance=70)
        reward = RewardFactory(household=household, user_pricing={"__all__": 30})
        redemption = RedemptionFactory(
            reward=reward,
            profile=kid,
            status=Redemption.Status.PENDING,
            points_spent=30,
        )
        resp = admin_client.delete(f"{REWARDS_URL}{reward.id}/")
        assert resp.status_code == 204
        assert not Reward.objects.filter(pk=reward.pk).exists()
        assert not Redemption.objects.filter(pk=redemption.pk).exists()  # cascade removed it
        kid.refresh_from_db()
        assert kid.points_balance == 100  # refunded, not stranded
        assert (
            PointTransaction.objects.filter(
                profile=kid, type=PointTransaction.Type.REWARD_REFUNDED, amount=30, reference_id=redemption.id
            ).count()
            == 1
        )
