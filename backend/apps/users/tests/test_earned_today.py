"""Smoke #4 — "earned today" ledger aggregate on the profile.

The mobile "+X today" figure used to be a client-side sum of chore DEFAULTS
for chores DUE today (device-local date) — wrong source, wrong scope, and a
separate refresh path from the balance. earned_today is a read-only SUM over
the same PointTransaction ledger that moves points_balance: positive rows of
the earned types (chore credit, allowance payout, positive adjustment) with
created_at in the current UTC day. Reward debits/refunds are excluded —
earned, not net.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from apps.allowance.models import PointTransaction, earned_points_today
from apps.users.admin_token import issue_admin_token
from factories import HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db

ME_URL = "/api/auth/me/"


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _txn(profile, type_, amount, *, created_at=None):
    txn = PointTransaction.objects.create(profile=profile, type=type_, amount=amount)
    if created_at is not None:
        # created_at is auto_now_add — reposition after insert.
        PointTransaction.objects.filter(pk=txn.pk).update(created_at=created_at)
    return txn


def _me_profile(client, profile_id):
    resp = client.get(ME_URL)
    assert resp.status_code == 200
    return next(p for p in resp.data["household"]["profiles"] if p["id"] == str(profile_id))


class TestEarnedTodayAggregate:
    def test_earned_today_sums_positive_ledger_credits_in_current_utc_day(self, owner_client, household):
        """Criterion 1 + 3 — every earned path counts: chore credit,
        allowance payout, positive adjustment; summed from the ledger."""
        kid = ProfileFactory(household=household)
        _txn(kid, PointTransaction.Type.CHORE_REWARD, 10)
        _txn(kid, PointTransaction.Type.ALLOWANCE_PAID, 20)
        _txn(kid, PointTransaction.Type.MANUAL_ADJUSTMENT, 5)
        assert _me_profile(owner_client, kid.id)["earned_today"] == 35

    def test_earned_today_window_is_utc_midnight(self, owner_client, household):
        """Criterion 1 — UTC day boundary: a credit stamped before UTC
        00:00 today is yesterday's, regardless of any local timezone."""
        kid = ProfileFactory(household=household)
        day_start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
        _txn(kid, PointTransaction.Type.CHORE_REWARD, 10, created_at=day_start - timedelta(minutes=1))
        _txn(kid, PointTransaction.Type.CHORE_REWARD, 7, created_at=day_start)
        assert _me_profile(owner_client, kid.id)["earned_today"] == 7

    def test_earned_today_reflects_credited_amount_not_chore_default(self, owner_client, household):
        """Criterion 2 — the ledger row IS the credited amount, so a
        latest-due-guard 0-point credit contributes 0 (the old client sum
        would have shown the chore default here)."""
        kid = ProfileFactory(household=household)
        _txn(kid, PointTransaction.Type.CHORE_REWARD, 0)  # backlog sibling, guard-zeroed
        _txn(kid, PointTransaction.Type.CHORE_REWARD, 10)  # latest-due sibling, real credit
        assert _me_profile(owner_client, kid.id)["earned_today"] == 10

    def test_earned_today_excludes_debits_refunds_and_negative_adjustments(self, owner_client, household):
        """Criterion 3 — earned, not net: spends, refunds, declines, and
        point deductions never inflate or deflate the figure."""
        kid = ProfileFactory(household=household)
        _txn(kid, PointTransaction.Type.CHORE_REWARD, 10)
        _txn(kid, PointTransaction.Type.REWARD_REDEEMED, -50)
        _txn(kid, PointTransaction.Type.REWARD_REFUNDED, 50)
        _txn(kid, PointTransaction.Type.MANUAL_ADJUSTMENT, -3)
        _txn(kid, PointTransaction.Type.ALLOWANCE_DECLINED, 0)
        assert _me_profile(owner_client, kid.id)["earned_today"] == 10

    def test_earned_today_is_per_profile(self, owner_client, household):
        kid_a = ProfileFactory(household=household)
        kid_b = ProfileFactory(household=household)
        _txn(kid_a, PointTransaction.Type.CHORE_REWARD, 10)
        assert _me_profile(owner_client, kid_a.id)["earned_today"] == 10
        assert _me_profile(owner_client, kid_b.id)["earned_today"] == 0

    def test_helper_returns_zero_with_no_transactions(self, household):
        kid = ProfileFactory(household=household)
        assert earned_points_today(kid.pk) == 0


class TestEarnedTodayMovesWithBalance:
    def test_earned_today_moves_with_balance_on_adjustment(self, api_client, household):
        """Criterion 5 — same-source guarantee, end-to-end: a real
        adjustment API call moves points_balance and earned_today by the
        same amount in the same /auth/me/ read (no separate refresh path
        to drift)."""
        HouseholdSubscriptionFactory(household=household, active=True)
        api_client.force_authenticate(user=household.owner)
        token, _ = issue_admin_token(household)
        api_client.credentials(HTTP_X_ADMIN_TOKEN=token)

        kid = ProfileFactory(household=household, points_balance=100)
        resp = api_client.post(
            "/api/allowance/adjustments/",
            {"profile": str(kid.id), "amount": 25, "reason": "bonus"},
            format="json",
        )
        assert resp.status_code == 201
        me = _me_profile(api_client, kid.id)
        assert me["points_balance"] == 125
        assert me["earned_today"] == 25
