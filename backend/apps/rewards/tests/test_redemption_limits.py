"""Smoke #2 — server-side reward redemption limit enforcement.

limit_type/limit_period/limit_count were stored + serialized but never
enforced: the only check was the mobile app's device-local math, so
"limit reached" was display-only and a stale/second device could redeem
past it (and the resulting PENDING was fully approvable). These tests pin
the two enforcement points: create() (purchase, inside the reward+profile
row locks) and approve() (defense-in-depth for pre-enforcement PENDINGs).

Window convention (scope-locked): standard UTC calendar windows —
day = UTC midnight, week = UTC Monday 00:00, month = UTC 1st, year =
UTC Jan 1. No household-tz math, no custom reset days.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from apps.rewards.models import Redemption, Reward
from apps.rewards.views import _limit_window_start
from apps.users.admin_token import issue_admin_token
from factories import (
    HouseholdSubscriptionFactory,
    ProfileFactory,
    RedemptionFactory,
    RewardFactory,
)

pytestmark = pytest.mark.django_db

REDEMPTIONS_URL = "/api/rewards/redemptions/"


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture()
def admin_client(api_client, household):
    """Owner JWT + valid admin token + active subscription (admin actions)."""
    HouseholdSubscriptionFactory(household=household, active=True)
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


def _kid(household, points=1000):
    return ProfileFactory(household=household, points_balance=points)


def _limited_reward(household, *, limit_type, limit_period, limit_count, price=10):
    return RewardFactory(
        household=household,
        limit_type=limit_type,
        limit_period=limit_period,
        limit_count=limit_count,
        user_pricing={"__all__": price},
        requires_approval=True,
    )


def _purchase(client, reward, profile):
    return client.post(
        REDEMPTIONS_URL,
        {"reward_id": str(reward.id), "profile_id": str(profile.id)},
        format="json",
    )


def _backdate(redemption, moment):
    """created_at is auto_now_add — place a redemption in an older window."""
    Redemption.objects.filter(pk=redemption.pk).update(created_at=moment)


def _current_window_start(period: str) -> datetime:
    """Non-None window start for the current moment (mypy narrowing)."""
    start = _limit_window_start(period, datetime.now(UTC))
    assert start is not None
    return start


class TestLimitWindowStart:
    """Criterion 2 — UTC calendar windows, week starts UTC Monday 00:00."""

    def test_week_window_starts_utc_monday(self):
        # 2026-07-08 is a Wednesday; its week window opens Monday 2026-07-06.
        wednesday = datetime(2026, 7, 8, 15, 30, tzinfo=UTC)
        assert _limit_window_start(Reward.LimitPeriod.WEEKLY, wednesday) == datetime(2026, 7, 6, tzinfo=UTC)

    def test_month_window_starts_utc_first(self):
        assert _limit_window_start(Reward.LimitPeriod.MONTHLY, datetime(2026, 7, 31, 23, 59, tzinfo=UTC)) == datetime(
            2026, 7, 1, tzinfo=UTC
        )

    def test_day_and_year_windows(self):
        moment = datetime(2026, 7, 8, 15, 30, tzinfo=UTC)
        assert _limit_window_start(Reward.LimitPeriod.DAILY, moment) == datetime(2026, 7, 8, tzinfo=UTC)
        assert _limit_window_start(Reward.LimitPeriod.YEARLY, moment) == datetime(2026, 1, 1, tzinfo=UTC)

    def test_unlimited_has_no_window(self):
        assert _limit_window_start(Reward.LimitPeriod.UNLIMITED, datetime(2026, 7, 8, tzinfo=UTC)) is None


class TestPurchaseLimitEnforcement:
    def test_over_limit_purchase_rejected_with_400(self, owner_client, household):
        """Criterion 1 — clean ValidationError at create(), points untouched."""
        kid = _kid(household)
        reward = _limited_reward(
            household,
            limit_type=Reward.LimitType.PER_USER,
            limit_period=Reward.LimitPeriod.DAILY,
            limit_count=1,
        )
        assert _purchase(owner_client, reward, kid).status_code == 201
        resp = _purchase(owner_client, reward, kid)
        assert resp.status_code == 400
        assert "Limit reached" in str(resp.data)
        kid.refresh_from_db()
        assert kid.points_balance == 990  # one debit only
        assert Redemption.objects.filter(reward=reward).count() == 1

    def test_denied_redemption_frees_the_slot(self, admin_client, household):
        """Criterion 2 — the count is NON-DENIED redemptions in the window."""
        kid = _kid(household)
        reward = _limited_reward(
            household,
            limit_type=Reward.LimitType.PER_USER,
            limit_period=Reward.LimitPeriod.WEEKLY,
            limit_count=1,
        )
        first = _purchase(admin_client, reward, kid)
        assert first.status_code == 201
        deny = admin_client.post(f"{REDEMPTIONS_URL}{first.data['id']}/deny/", {"reason": "no"}, format="json")
        assert deny.status_code == 200
        assert _purchase(admin_client, reward, kid).status_code == 201

    def test_previous_window_redemption_does_not_count(self, owner_client, household):
        """Criterion 2 — weekly window rolls at UTC Monday 00:00."""
        kid = _kid(household)
        reward = _limited_reward(
            household,
            limit_type=Reward.LimitType.PER_USER,
            limit_period=Reward.LimitPeriod.WEEKLY,
            limit_count=1,
        )
        old = RedemptionFactory(reward=reward, profile=kid)
        # One minute before this week's UTC Monday 00:00 → previous window.
        week_start = _current_window_start(Reward.LimitPeriod.WEEKLY)
        _backdate(old, week_start - timedelta(minutes=1))
        assert _purchase(owner_client, reward, kid).status_code == 201

    def test_same_window_redemption_counts(self, owner_client, household):
        kid = _kid(household)
        reward = _limited_reward(
            household,
            limit_type=Reward.LimitType.PER_USER,
            limit_period=Reward.LimitPeriod.MONTHLY,
            limit_count=1,
        )
        inside = RedemptionFactory(reward=reward, profile=kid)
        month_start = _current_window_start(Reward.LimitPeriod.MONTHLY)
        _backdate(inside, month_start)  # boundary instant is inside the window
        assert _purchase(owner_client, reward, kid).status_code == 400

    def test_per_household_limit_counts_all_kids(self, owner_client, household):
        """Criterion 3 — PER_HOUSEHOLD spans profiles."""
        kid_a, kid_b = _kid(household), _kid(household)
        reward = _limited_reward(
            household,
            limit_type=Reward.LimitType.PER_HOUSEHOLD,
            limit_period=Reward.LimitPeriod.WEEKLY,
            limit_count=1,
        )
        assert _purchase(owner_client, reward, kid_a).status_code == 201
        assert _purchase(owner_client, reward, kid_b).status_code == 400

    def test_per_user_limit_does_not_count_siblings(self, owner_client, household):
        """Criterion 3 — PER_USER scopes to the redeeming kid."""
        kid_a, kid_b = _kid(household), _kid(household)
        reward = _limited_reward(
            household,
            limit_type=Reward.LimitType.PER_USER,
            limit_period=Reward.LimitPeriod.WEEKLY,
            limit_count=1,
        )
        assert _purchase(owner_client, reward, kid_a).status_code == 201
        assert _purchase(owner_client, reward, kid_b).status_code == 201
        assert _purchase(owner_client, reward, kid_a).status_code == 400

    def test_zero_limit_count_means_unlimited(self, owner_client, household):
        """Criterion 5 — limit_count=0 → no limit (mobile checkLimit contract)."""
        kid = _kid(household)
        reward = _limited_reward(
            household,
            limit_type=Reward.LimitType.PER_USER,
            limit_period=Reward.LimitPeriod.DAILY,
            limit_count=0,
        )
        for _ in range(3):
            assert _purchase(owner_client, reward, kid).status_code == 201

    def test_unlimited_period_means_unlimited(self, owner_client, household):
        """Criterion 5 — UNLIMITED period → no limit even with a count set."""
        kid = _kid(household)
        reward = _limited_reward(
            household,
            limit_type=Reward.LimitType.PER_USER,
            limit_period=Reward.LimitPeriod.UNLIMITED,
            limit_count=1,
        )
        for _ in range(3):
            assert _purchase(owner_client, reward, kid).status_code == 201


class TestApprovalLimitRecheck:
    def _two_pendings(self, household, *, limit_type=Reward.LimitType.PER_USER):
        """Two same-window PENDINGs, as pre-enforcement data would leave them."""
        kid = _kid(household)
        reward = _limited_reward(
            household,
            limit_type=limit_type,
            limit_period=Reward.LimitPeriod.WEEKLY,
            limit_count=1,
        )
        first = RedemptionFactory(reward=reward, profile=kid)
        second = RedemptionFactory(reward=reward, profile=kid)
        # Deterministic creation order regardless of auto_now_add resolution.
        week_start = _current_window_start(Reward.LimitPeriod.WEEKLY)
        _backdate(first, week_start + timedelta(minutes=1))
        _backdate(second, week_start + timedelta(minutes=2))
        return kid, reward, first, second

    def test_approve_rejects_pending_beyond_limit(self, admin_client, household):
        """Criterion 4 — earliest PENDING owns the slot; the second rejects
        cleanly, stays PENDING, and no points move."""
        kid, _reward, first, second = self._two_pendings(household)
        balance_before = kid.points_balance
        assert admin_client.post(f"{REDEMPTIONS_URL}{first.pk}/approve/", {}, format="json").status_code == 200
        resp = admin_client.post(f"{REDEMPTIONS_URL}{second.pk}/approve/", {}, format="json")
        assert resp.status_code == 400
        assert "Deny it to refund" in str(resp.data)
        second.refresh_from_db()
        assert second.status == Redemption.Status.PENDING
        kid.refresh_from_db()
        assert kid.points_balance == balance_before  # approve moves no points

    def test_denying_earlier_pending_frees_the_later_one(self, admin_client, household):
        """Criterion 4 + 6 — the deny/refund path is the release valve and is
        untouched: once the earlier PENDING is denied, the later approves."""
        kid, _reward, first, second = self._two_pendings(household)
        assert (
            admin_client.post(f"{REDEMPTIONS_URL}{first.pk}/deny/", {"reason": "dup"}, format="json").status_code == 200
        )
        assert admin_client.post(f"{REDEMPTIONS_URL}{second.pk}/approve/", {}, format="json").status_code == 200

    def test_approve_unlimited_reward_unaffected(self, admin_client, household):
        """Criterion 5 — no limit → approve path unchanged."""
        kid = _kid(household)
        reward = _limited_reward(
            household,
            limit_type=Reward.LimitType.PER_USER,
            limit_period=Reward.LimitPeriod.UNLIMITED,
            limit_count=0,
        )
        r1 = RedemptionFactory(reward=reward, profile=kid)
        r2 = RedemptionFactory(reward=reward, profile=kid)
        assert admin_client.post(f"{REDEMPTIONS_URL}{r1.pk}/approve/", {}, format="json").status_code == 200
        assert admin_client.post(f"{REDEMPTIONS_URL}{r2.pk}/approve/", {}, format="json").status_code == 200
