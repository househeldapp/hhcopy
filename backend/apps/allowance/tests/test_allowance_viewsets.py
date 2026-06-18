"""T-1 Phase B (Backend P1) — allowance viewsets.

AllowanceConfig (open read, admin+entitlement-gated PATCH), AllowancePayment
pay/decline (point credit, idempotency), PointAdjustment create (floor-at-0,
idempotency, household scoping), and the read-only PointTransaction feed.
"""

from __future__ import annotations

import pytest

from apps.allowance.models import (
    AllowanceConfig,
    AllowancePayment,
    PointAdjustment,
    PointTransaction,
)
from apps.notifications.models import Notification
from apps.users.admin_token import issue_admin_token
from factories import HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db

CONFIG_URL = "/api/allowance/config/"
PAYMENTS_URL = "/api/allowance/payments/"
ADJUSTMENTS_URL = "/api/allowance/adjustments/"
TRANSACTIONS_URL = "/api/allowance/transactions/"


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture()
def admin_client(api_client, household):
    HouseholdSubscriptionFactory(household=household, active=True)
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


def _rows(resp):
    return resp.data["results"] if isinstance(resp.data, dict) and "results" in resp.data else resp.data


class TestAllowanceConfig:
    def test_get_creates_and_returns_config(self, owner_client, household):
        resp = owner_client.get(CONFIG_URL)
        assert resp.status_code == 200
        assert resp.data["period"] == AllowanceConfig.Period.DISABLED
        assert AllowanceConfig.objects.filter(household=household).exists()

    def test_patch_requires_admin_token(self, owner_client):
        resp = owner_client.patch(CONFIG_URL, {"period": "weekly"}, format="json")
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"

    def test_admin_patch_updates_period(self, admin_client, household):
        resp = admin_client.patch(CONFIG_URL, {"period": "weekly", "day_of_week": 0}, format="json")
        assert resp.status_code == 200
        config = AllowanceConfig.objects.get(household=household)
        assert config.period == AllowanceConfig.Period.WEEKLY


class TestAllowancePaymentPay:
    def test_pay_credits_points_and_records_transaction(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=10)
        payment = AllowancePayment.objects.create(profile=kid, amount=40, period_label="Week 1")
        resp = admin_client.post(f"{PAYMENTS_URL}{payment.id}/pay/", {}, format="json")
        assert resp.status_code == 200
        payment.refresh_from_db()
        assert payment.status == AllowancePayment.Status.PAID
        kid.refresh_from_db()
        assert kid.points_balance == 50
        assert PointTransaction.objects.filter(
            profile=kid, type=PointTransaction.Type.ALLOWANCE_PAID, amount=40
        ).exists()
        assert Notification.objects.filter(profile=kid, type=Notification.Type.ALLOWANCE_PAID).exists()

    def test_pay_is_idempotent_no_double_credit(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=0)
        payment = AllowancePayment.objects.create(profile=kid, amount=25)
        key = "idem-key-123"
        first = admin_client.post(f"{PAYMENTS_URL}{payment.id}/pay/", {"idempotency_key": key}, format="json")
        second = admin_client.post(f"{PAYMENTS_URL}{payment.id}/pay/", {"idempotency_key": key}, format="json")
        assert first.status_code == 200 and second.status_code == 200
        kid.refresh_from_db()
        assert kid.points_balance == 25  # credited once, not twice

    def test_pay_double_submit_credits_once(self, admin_client, household):
        """DATA_INTEGRITY #4 — a keyless double-tapped pay must credit once. The
        PENDING compare-and-set (now under select_for_update) serialises the two
        calls: the first credits and flips to PAID, the second 400s. Asserts the
        balance and exactly one ALLOWANCE_PAID ledger row."""
        kid = ProfileFactory(household=household, points_balance=10)
        payment = AllowancePayment.objects.create(profile=kid, amount=40, period_label="Week 1")
        first = admin_client.post(f"{PAYMENTS_URL}{payment.id}/pay/", {}, format="json")
        second = admin_client.post(f"{PAYMENTS_URL}{payment.id}/pay/", {}, format="json")
        assert first.status_code == 200
        assert second.status_code == 400  # already PAID — guard holds
        kid.refresh_from_db()
        assert kid.points_balance == 50  # 10 + 40, credited once (not 90)
        assert (
            PointTransaction.objects.filter(profile=kid, type=PointTransaction.Type.ALLOWANCE_PAID, amount=40).count()
            == 1
        )

    def test_pay_already_paid_without_key_rejected(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=0)
        payment = AllowancePayment.objects.create(profile=kid, amount=10, status=AllowancePayment.Status.PAID)
        resp = admin_client.post(f"{PAYMENTS_URL}{payment.id}/pay/", {}, format="json")
        assert resp.status_code == 400

    def test_pay_requires_admin_token(self, owner_client, household):
        kid = ProfileFactory(household=household)
        payment = AllowancePayment.objects.create(profile=kid, amount=10)
        resp = owner_client.post(f"{PAYMENTS_URL}{payment.id}/pay/", {}, format="json")
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"


class TestAllowancePaymentDecline:
    def test_decline_marks_declined_and_records_zero_transaction(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=5)
        payment = AllowancePayment.objects.create(profile=kid, amount=40)
        resp = admin_client.post(f"{PAYMENTS_URL}{payment.id}/decline/", {}, format="json")
        assert resp.status_code == 200
        payment.refresh_from_db()
        assert payment.status == AllowancePayment.Status.DECLINED
        kid.refresh_from_db()
        assert kid.points_balance == 5  # no credit on decline
        assert PointTransaction.objects.filter(
            profile=kid, type=PointTransaction.Type.ALLOWANCE_DECLINED, amount=0
        ).exists()

    def test_decline_non_pending_rejected(self, admin_client, household):
        kid = ProfileFactory(household=household)
        payment = AllowancePayment.objects.create(profile=kid, amount=10, status=AllowancePayment.Status.PAID)
        resp = admin_client.post(f"{PAYMENTS_URL}{payment.id}/decline/", {}, format="json")
        assert resp.status_code == 400

    def test_list_filters_by_status(self, owner_client, household):
        kid = ProfileFactory(household=household)
        AllowancePayment.objects.create(profile=kid, amount=10, status=AllowancePayment.Status.PENDING)
        AllowancePayment.objects.create(profile=kid, amount=20, status=AllowancePayment.Status.PAID)
        resp = owner_client.get(PAYMENTS_URL, {"status": "paid"})
        assert resp.status_code == 200
        rows = _rows(resp)
        assert len(rows) == 1 and rows[0]["amount"] == 20


class TestPointAdjustment:
    def test_admin_positive_adjustment_adds_points(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=10)
        resp = admin_client.post(
            ADJUSTMENTS_URL, {"profile": str(kid.id), "amount": 15, "reason": "Bonus"}, format="json"
        )
        assert resp.status_code == 201
        kid.refresh_from_db()
        assert kid.points_balance == 25
        assert PointTransaction.objects.filter(
            profile=kid, type=PointTransaction.Type.MANUAL_ADJUSTMENT, amount=15
        ).exists()

    def test_negative_adjustment_floors_at_zero(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=10)
        resp = admin_client.post(
            ADJUSTMENTS_URL, {"profile": str(kid.id), "amount": -50, "reason": "Penalty"}, format="json"
        )
        assert resp.status_code == 201
        kid.refresh_from_db()
        assert kid.points_balance == 0  # floored, not negative

    def test_adjustment_is_idempotent(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=0)
        key = "adj-key-1"
        admin_client.post(
            ADJUSTMENTS_URL,
            {"profile": str(kid.id), "amount": 10, "reason": "x", "idempotency_key": key},
            format="json",
        )
        second = admin_client.post(
            ADJUSTMENTS_URL,
            {"profile": str(kid.id), "amount": 10, "reason": "x", "idempotency_key": key},
            format="json",
        )
        assert second.status_code == 200  # returns existing, not 201
        kid.refresh_from_db()
        assert kid.points_balance == 10  # booked once
        assert PointAdjustment.objects.filter(profile=kid).count() == 1


class TestAllowancePaymentCreateScoping:
    """SECURITY_SWEEP #2 — payment creation must be household-scoped."""

    def test_cannot_create_payment_for_another_household(self, owner_client):
        other_kid = ProfileFactory()  # different household + owner via SubFactory
        resp = owner_client.post(
            PAYMENTS_URL,
            {"profile": str(other_kid.id), "amount": 999, "period_label": "x"},
            format="json",
        )
        assert resp.status_code == 400
        assert not AllowancePayment.objects.filter(profile=other_kid).exists()

    def test_can_create_payment_for_own_household(self, owner_client, household):
        kid = ProfileFactory(household=household)
        resp = owner_client.post(
            PAYMENTS_URL,
            {"profile": str(kid.id), "amount": 50, "period_label": "Week 1"},
            format="json",
        )
        assert resp.status_code == 201
        assert AllowancePayment.objects.filter(profile=kid, amount=50).exists()

    def test_adjustment_requires_admin_token(self, owner_client, household):
        kid = ProfileFactory(household=household)
        resp = owner_client.post(ADJUSTMENTS_URL, {"profile": str(kid.id), "amount": 5}, format="json")
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"


class TestPointTransactionFeed:
    def test_lists_own_household_transactions_filtered_by_profile(self, owner_client, household):
        kid = ProfileFactory(household=household)
        other = ProfileFactory(household=household)
        PointTransaction.objects.create(
            profile=kid, type=PointTransaction.Type.ALLOWANCE_PAID, amount=10, description="a"
        )
        PointTransaction.objects.create(
            profile=other, type=PointTransaction.Type.ALLOWANCE_PAID, amount=20, description="b"
        )
        resp = owner_client.get(TRANSACTIONS_URL, {"profile": str(kid.id)})
        assert resp.status_code == 200
        rows = _rows(resp)
        assert len(rows) == 1 and rows[0]["amount"] == 10
