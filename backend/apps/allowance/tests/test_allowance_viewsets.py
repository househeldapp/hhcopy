"""T-1 Phase B (Backend P1) — allowance viewsets.

AllowanceConfig (open read, admin+entitlement-gated PATCH), AllowancePayment
pay/decline (point credit, idempotency), PointAdjustment create (floor-at-0,
idempotency, household scoping), and the read-only PointTransaction feed.
"""

from __future__ import annotations

import uuid
from datetime import date

import pytest

from apps.allowance.models import (
    AllowanceConfig,
    AllowancePayment,
    PointAdjustment,
    PointTransaction,
)
from apps.allowance.services import compute_next_payment_date
from apps.notifications.models import Notification
from apps.scheduling.recurrence import is_last_weekday_of_month
from apps.users.admin_token import issue_admin_token
from factories import HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db

CONFIG_URL = "/api/allowance/config/"
PAYMENTS_URL = "/api/allowance/payments/"
PAY_NOW_URL = f"{PAYMENTS_URL}pay-now/"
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


def _config_with_amounts(household, amounts: dict[str, int], period=AllowanceConfig.Period.WEEKLY):
    config, _ = AllowanceConfig.objects.get_or_create(household=household)
    config.period = period
    config.per_user_amounts = amounts
    config.save()
    return config


class TestAllowancePayNow:
    """Bryson #3 — ad-hoc early payout to several members at once."""

    def test_pay_now_creates_paid_credits_and_marks_early(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=10)
        config = _config_with_amounts(household, {str(kid.id): 40})
        body = {"batch_id": str(uuid.uuid4()), "payments": [{"profile_id": str(kid.id), "amount": 40}]}
        resp = admin_client.post(PAY_NOW_URL, body, format="json")
        assert resp.status_code == 201
        kid.refresh_from_db()
        assert kid.points_balance == 50
        payment = AllowancePayment.objects.get(profile=kid)
        assert payment.status == AllowancePayment.Status.PAID
        assert payment.is_early is True
        assert (
            PointTransaction.objects.filter(profile=kid, type=PointTransaction.Type.ALLOWANCE_PAID, amount=40).count()
            == 1
        )
        assert Notification.objects.filter(profile=kid, type=Notification.Type.ALLOWANCE_PAID).exists()
        config.refresh_from_db()
        assert config.last_payment_date is not None  # period stamped (forward-compat)

    def test_pay_now_custom_amount_differs_from_saved(self, admin_client, household):
        # D2 — a custom amount != the saved amount still pays the actual amount.
        kid = ProfileFactory(household=household, points_balance=0)
        _config_with_amounts(household, {str(kid.id): 40})
        body = {"batch_id": str(uuid.uuid4()), "payments": [{"profile_id": str(kid.id), "amount": 25}]}
        resp = admin_client.post(PAY_NOW_URL, body, format="json")
        assert resp.status_code == 201
        kid.refresh_from_db()
        assert kid.points_balance == 25
        assert AllowancePayment.objects.get(profile=kid).amount == 25

    def test_pay_now_double_submit_same_batch_credits_once(self, admin_client, household):
        # D4 — same batch_id (double-tap) credits exactly once.
        kid = ProfileFactory(household=household, points_balance=0)
        _config_with_amounts(household, {str(kid.id): 40})
        body = {"batch_id": str(uuid.uuid4()), "payments": [{"profile_id": str(kid.id), "amount": 40}]}
        first = admin_client.post(PAY_NOW_URL, body, format="json")
        second = admin_client.post(PAY_NOW_URL, body, format="json")
        assert first.status_code == 201 and second.status_code == 201
        kid.refresh_from_db()
        assert kid.points_balance == 40  # once, not 80
        assert AllowancePayment.objects.filter(profile=kid).count() == 1
        assert PointTransaction.objects.filter(profile=kid, type=PointTransaction.Type.ALLOWANCE_PAID).count() == 1

    def test_pay_now_new_batch_pays_again(self, admin_client, household):
        # D4 — a fresh deliberate submission (new batch_id) is a new payout.
        kid = ProfileFactory(household=household, points_balance=0)
        _config_with_amounts(household, {str(kid.id): 40})
        admin_client.post(
            PAY_NOW_URL,
            {"batch_id": str(uuid.uuid4()), "payments": [{"profile_id": str(kid.id), "amount": 40}]},
            format="json",
        )
        admin_client.post(
            PAY_NOW_URL,
            {"batch_id": str(uuid.uuid4()), "payments": [{"profile_id": str(kid.id), "amount": 40}]},
            format="json",
        )
        kid.refresh_from_db()
        assert kid.points_balance == 80
        assert AllowancePayment.objects.filter(profile=kid).count() == 2

    def test_pay_now_multi_user(self, admin_client, household):
        a = ProfileFactory(household=household, points_balance=0)
        b = ProfileFactory(household=household, points_balance=0)
        _config_with_amounts(household, {str(a.id): 40, str(b.id): 30})
        body = {
            "batch_id": str(uuid.uuid4()),
            "payments": [{"profile_id": str(a.id), "amount": 40}, {"profile_id": str(b.id), "amount": 30}],
        }
        resp = admin_client.post(PAY_NOW_URL, body, format="json")
        assert resp.status_code == 201
        a.refresh_from_db()
        b.refresh_from_db()
        assert a.points_balance == 40 and b.points_balance == 30

    def test_pay_now_rejects_profile_without_configured_amount(self, admin_client, household):
        # D1 — only members WITH a configured allowance amount are payable.
        kid = ProfileFactory(household=household, points_balance=0)
        _config_with_amounts(household, {})  # kid not configured
        body = {"batch_id": str(uuid.uuid4()), "payments": [{"profile_id": str(kid.id), "amount": 40}]}
        resp = admin_client.post(PAY_NOW_URL, body, format="json")
        assert resp.status_code == 400
        assert not AllowancePayment.objects.filter(profile=kid).exists()
        kid.refresh_from_db()
        assert kid.points_balance == 0

    @pytest.mark.parametrize("bad_amount", [0, -5])
    def test_pay_now_rejects_zero_or_negative(self, admin_client, household, bad_amount):
        kid = ProfileFactory(household=household, points_balance=0)
        _config_with_amounts(household, {str(kid.id): 40})
        body = {"batch_id": str(uuid.uuid4()), "payments": [{"profile_id": str(kid.id), "amount": bad_amount}]}
        resp = admin_client.post(PAY_NOW_URL, body, format="json")
        assert resp.status_code == 400
        assert not AllowancePayment.objects.filter(profile=kid).exists()

    def test_pay_now_rejects_other_household_profile(self, admin_client, household):
        other_kid = ProfileFactory()  # different household
        # Even if the attacker references the foreign id, it isn't in this
        # household's per_user_amounts → rejected; household scope is the
        # second guard.
        _config_with_amounts(household, {str(other_kid.id): 40})
        body = {"batch_id": str(uuid.uuid4()), "payments": [{"profile_id": str(other_kid.id), "amount": 40}]}
        resp = admin_client.post(PAY_NOW_URL, body, format="json")
        assert resp.status_code in (400, 404)
        assert not AllowancePayment.objects.filter(profile=other_kid).exists()

    def test_pay_now_requires_admin_token(self, owner_client, household):
        kid = ProfileFactory(household=household)
        _config_with_amounts(household, {str(kid.id): 40})
        body = {"batch_id": str(uuid.uuid4()), "payments": [{"profile_id": str(kid.id), "amount": 40}]}
        resp = owner_client.post(PAY_NOW_URL, body, format="json")
        assert resp.status_code == 403
        assert resp.data.get("code") == "admin_token_required"

    def test_pay_now_empty_payments_rejected(self, admin_client, household):
        _config_with_amounts(household, {})
        resp = admin_client.post(PAY_NOW_URL, {"batch_id": str(uuid.uuid4()), "payments": []}, format="json")
        assert resp.status_code == 400


class TestNextPaymentDate:
    """next_payment_date honors the schedule via the shared recurrence evaluator."""

    def test_daily_returns_next_day(self):
        config = AllowanceConfig(period=AllowanceConfig.Period.DAILY)
        assert compute_next_payment_date(config, after=date(2026, 6, 24)) == date(2026, 6, 25)

    def test_weekly_python_monday_zero(self):
        # day_of_week=0 is Monday on the Python convention — must NOT be read as Sunday.
        config = AllowanceConfig(period=AllowanceConfig.Period.WEEKLY, day_of_week=0)
        nxt = compute_next_payment_date(config, after=date(2026, 6, 24))
        assert nxt is not None
        assert nxt.weekday() == 0  # Monday
        assert 0 < (nxt - date(2026, 6, 24)).days <= 7

    def test_weekly_python_sunday_is_six(self):
        config = AllowanceConfig(period=AllowanceConfig.Period.WEEKLY, day_of_week=6)
        nxt = compute_next_payment_date(config, after=date(2026, 6, 24))
        assert nxt is not None and nxt.weekday() == 6  # Sunday (Python)

    def test_monthly_uses_monthly_days(self):
        config = AllowanceConfig(period=AllowanceConfig.Period.MONTHLY, monthly_days=[1, 15])
        nxt = compute_next_payment_date(config, after=date(2026, 6, 24))
        assert nxt == date(2026, 7, 1)

    def test_custom_last_weekday(self):
        # ordinal -1 + dayOfWeek 5 (JS Fri) = last Friday of the month.
        config = AllowanceConfig(period=AllowanceConfig.Period.CUSTOM, custom_rules=[{"ordinal": -1, "dayOfWeek": 5}])
        nxt = compute_next_payment_date(config, after=date(2026, 6, 1))
        assert nxt is not None
        assert nxt.weekday() == 4  # Friday (Python)
        assert is_last_weekday_of_month(nxt)

    def test_disabled_returns_none(self):
        config = AllowanceConfig(period=AllowanceConfig.Period.DISABLED)
        assert compute_next_payment_date(config) is None

    def test_custom_no_rules_returns_none(self):
        config = AllowanceConfig(period=AllowanceConfig.Period.CUSTOM, custom_rules=[])
        assert compute_next_payment_date(config) is None

    def test_api_exposes_next_payment_date(self, admin_client, household):
        admin_client.patch(CONFIG_URL, {"period": "weekly", "day_of_week": 0}, format="json")
        resp = admin_client.get(CONFIG_URL)
        assert resp.status_code == 200
        assert "next_payment_date" in resp.data
        assert resp.data["next_payment_date"] is not None
        assert date.fromisoformat(resp.data["next_payment_date"]).weekday() == 0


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
