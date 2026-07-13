"""Bryson #7 — "skip next payment" on pay-now (pay-early-AND-skip).

Checking the box on pay-now pays the amounts now AND skips the upcoming
scheduled payment so it doesn't double up. There is no stored next-payment
pointer, so the skip is recorded as AllowanceConfig.skip_next_until = the
END of the period CONTAINING the current computed next payment date;
compute_next_payment_date floors its scan on it, landing the next date in
the FOLLOWING period. Storing the period end (not the payment date) is what
makes monthly multi-day correct: skipping the 1st with days=[1, 15] lands on
NEXT month's 1st, never this month's 15th.

LANDMINE (criterion 6): allowance day-math is Python Mon=0 (date.weekday());
the boundary logic must never route through scheduling/recurrence.py's
js_weekday() Sun=0 world. The weekly tests pin Mon=0 explicitly.

CUSTOM is out of scope this release (no clean period boundary): the client
hides the checkbox and the endpoint 400s before any credit moves.
"""

from __future__ import annotations

import uuid
from calendar import monthrange
from datetime import date, timedelta

import pytest

from apps.allowance.models import AllowanceConfig, AllowancePayment
from apps.allowance.services import compute_next_payment_date, skip_period_end
from apps.users.admin_token import issue_admin_token
from factories import HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db

PAY_NOW_URL = "/api/allowance/payments/pay-now/"


@pytest.fixture()
def admin_client(api_client, household):
    HouseholdSubscriptionFactory(household=household, active=True)
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


def _config(household, **kwargs) -> AllowanceConfig:
    return AllowanceConfig.objects.create(household=household, **kwargs)


def _pay_body(kid, *, skip_next=None) -> dict:
    body = {
        "batch_id": str(uuid.uuid4()),
        "payments": [{"profile_id": str(kid.id), "amount": 40}],
    }
    if skip_next is not None:
        body["skip_next"] = skip_next
    return body


class TestSkipPeriodEnd:
    """Boundary math per period type — fixed dates, Python Mon=0 world."""

    def test_weekly_sunday_payment_period_ends_same_day(self):
        # 2026-07-19 is a Sunday (weekday()==6) — already the ISO week end.
        config = AllowanceConfig(period=AllowanceConfig.Period.WEEKLY, day_of_week=6)
        assert skip_period_end(config, date(2026, 7, 19)) == date(2026, 7, 19)

    def test_weekly_monday_zero_landmine(self):
        # Criterion 6: day_of_week=0 is MONDAY (Python), and the week
        # containing Monday 2026-07-20 ends Sunday 2026-07-26. If this ever
        # routed through js_weekday() (Sun=0), Monday would read as Sunday
        # and the boundary would land a week early.
        config = AllowanceConfig(period=AllowanceConfig.Period.WEEKLY, day_of_week=0)
        assert skip_period_end(config, date(2026, 7, 20)) == date(2026, 7, 26)

    def test_monthly_end_of_calendar_month(self):
        config = AllowanceConfig(period=AllowanceConfig.Period.MONTHLY, monthly_days=[1, 15])
        assert skip_period_end(config, date(2026, 7, 1)) == date(2026, 7, 31)
        # Month lengths honored (Feb, 30-day months).
        assert skip_period_end(config, date(2026, 2, 15)) == date(2026, 2, 28)
        assert skip_period_end(config, date(2026, 6, 1)) == date(2026, 6, 30)

    def test_daily_period_is_the_day_itself(self):
        config = AllowanceConfig(period=AllowanceConfig.Period.DAILY)
        assert skip_period_end(config, date(2026, 7, 14)) == date(2026, 7, 14)

    def test_custom_and_disabled_have_no_boundary(self):
        custom = AllowanceConfig(period=AllowanceConfig.Period.CUSTOM, custom_rules=[{"ordinal": -1, "dayOfWeek": 5}])
        assert skip_period_end(custom, date(2026, 7, 31)) is None
        disabled = AllowanceConfig(period=AllowanceConfig.Period.DISABLED)
        assert skip_period_end(disabled, date(2026, 7, 31)) is None


class TestComputeNextHonorsSkip:
    """compute_next_payment_date floors on an active skip and ignores a stale one."""

    def test_weekly_skip_advances_one_week(self):
        # Criterion 1, the doc's exact example: next payment Sun Jul 19;
        # skipping it (period end = Jul 19) advances to Sun Jul 26.
        config = AllowanceConfig(period=AllowanceConfig.Period.WEEKLY, day_of_week=6)
        assert compute_next_payment_date(config, after=date(2026, 7, 13)) == date(2026, 7, 19)
        config.skip_next_until = date(2026, 7, 19)
        assert compute_next_payment_date(config, after=date(2026, 7, 13)) == date(2026, 7, 26)

    def test_weekly_monday_zero_skip(self):
        # Criterion 6 on the compute side: Monday cadence stays Monday.
        config = AllowanceConfig(period=AllowanceConfig.Period.WEEKLY, day_of_week=0)
        assert compute_next_payment_date(config, after=date(2026, 7, 13)) == date(2026, 7, 20)
        config.skip_next_until = date(2026, 7, 26)  # end of the week containing Jul 20
        nxt = compute_next_payment_date(config, after=date(2026, 7, 13))
        assert nxt == date(2026, 7, 27)
        assert nxt.weekday() == 0  # still Monday, Python convention

    def test_monthly_multi_day_skips_whole_month(self):
        # Criterion 2 — THE "not in current period" case: days=[1, 15],
        # skipping the payment due Jul 1 must land on Aug 1, NOT Jul 15.
        config = AllowanceConfig(period=AllowanceConfig.Period.MONTHLY, monthly_days=[1, 15])
        assert compute_next_payment_date(config, after=date(2026, 6, 24)) == date(2026, 7, 1)
        config.skip_next_until = date(2026, 7, 31)  # end of month containing Jul 1
        assert compute_next_payment_date(config, after=date(2026, 6, 24)) == date(2026, 8, 1)

    def test_monthly_single_day_legacy_field(self):
        config = AllowanceConfig(period=AllowanceConfig.Period.MONTHLY, day_of_month=15, monthly_days=[])
        assert compute_next_payment_date(config, after=date(2026, 7, 1)) == date(2026, 7, 15)
        config.skip_next_until = date(2026, 7, 31)
        assert compute_next_payment_date(config, after=date(2026, 7, 1)) == date(2026, 8, 15)

    def test_daily_skip_advances_one_day(self):
        config = AllowanceConfig(period=AllowanceConfig.Period.DAILY)
        config.skip_next_until = date(2026, 7, 14)
        assert compute_next_payment_date(config, after=date(2026, 7, 13)) == date(2026, 7, 15)

    def test_stale_skip_is_ignored(self):
        # Criterion 7: a skip whose date has passed never suppresses again.
        config = AllowanceConfig(period=AllowanceConfig.Period.WEEKLY, day_of_week=6)
        config.skip_next_until = date(2026, 7, 5)  # already past
        assert compute_next_payment_date(config, after=date(2026, 7, 13)) == date(2026, 7, 19)

    def test_skip_on_the_after_date_is_spent(self):
        # Boundary: skip_next_until == after → no floor (strictly-greater).
        config = AllowanceConfig(period=AllowanceConfig.Period.WEEKLY, day_of_week=6)
        config.skip_next_until = date(2026, 7, 19)
        assert compute_next_payment_date(config, after=date(2026, 7, 19)) == date(2026, 7, 26)


class TestPayNowSkipNext:
    """The endpoint wiring: pay-early-AND-skip, up-front gating, no half-pay."""

    def test_pay_now_with_skip_pays_and_sets_skip_until(self, admin_client, household):
        # Criterion 1 (endpoint): pays the amounts AND records the skip as
        # the end of the period containing the (pre-pay) next payment date;
        # the recomputed next date lands strictly in the following period.
        kid = ProfileFactory(household=household, points_balance=0)
        config = _config(
            household,
            period=AllowanceConfig.Period.WEEKLY,
            day_of_week=6,
            per_user_amounts={str(kid.id): 40},
        )
        upcoming = compute_next_payment_date(config)
        assert upcoming is not None

        resp = admin_client.post(PAY_NOW_URL, _pay_body(kid, skip_next=True), format="json")
        assert resp.status_code == 201

        kid.refresh_from_db()
        assert kid.points_balance == 40  # paid, not skipped-instead-of-paid
        config.refresh_from_db()
        assert config.skip_next_until is not None
        assert config.skip_next_until == skip_period_end(config, upcoming)
        after_skip = compute_next_payment_date(config)
        assert after_skip is not None
        assert after_skip > config.skip_next_until  # following period
        assert after_skip == upcoming + timedelta(days=7)  # exactly one week on
        assert config.last_payment_date is not None

    def test_pay_now_without_skip_unchanged(self, admin_client, household):
        # Criterion 3: current behavior preserved — no skip recorded, the
        # next computed date is exactly what it was before paying.
        kid = ProfileFactory(household=household, points_balance=0)
        config = _config(
            household,
            period=AllowanceConfig.Period.WEEKLY,
            day_of_week=6,
            per_user_amounts={str(kid.id): 40},
        )
        before = compute_next_payment_date(config)

        resp = admin_client.post(PAY_NOW_URL, _pay_body(kid, skip_next=False), format="json")
        assert resp.status_code == 201
        kid.refresh_from_db()
        assert kid.points_balance == 40
        config.refresh_from_db()
        assert config.skip_next_until is None
        assert compute_next_payment_date(config) == before

    def test_pay_now_skip_omitted_defaults_off(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=0)
        config = _config(
            household,
            period=AllowanceConfig.Period.WEEKLY,
            day_of_week=6,
            per_user_amounts={str(kid.id): 40},
        )
        resp = admin_client.post(PAY_NOW_URL, _pay_body(kid), format="json")
        assert resp.status_code == 201
        config.refresh_from_db()
        assert config.skip_next_until is None

    def test_monthly_multi_day_endpoint_flow(self, admin_client, household):
        # Criterion 2 end-to-end: with days=[1, 15] the recorded skip is a
        # month end, so the next date jumps the in-month sibling entirely.
        kid = ProfileFactory(household=household, points_balance=0)
        config = _config(
            household,
            period=AllowanceConfig.Period.MONTHLY,
            monthly_days=[1, 15],
            per_user_amounts={str(kid.id): 40},
        )
        upcoming = compute_next_payment_date(config)
        assert upcoming is not None

        resp = admin_client.post(PAY_NOW_URL, _pay_body(kid, skip_next=True), format="json")
        assert resp.status_code == 201
        config.refresh_from_db()
        # The skip is the END OF THE MONTH containing the upcoming date...
        assert config.skip_next_until == upcoming.replace(day=monthrange(upcoming.year, upcoming.month)[1])
        # ...so the next date is in the FOLLOWING month, not a later day of
        # the same month.
        after_skip = compute_next_payment_date(config)
        assert after_skip is not None
        assert (after_skip.year, after_skip.month) != (upcoming.year, upcoming.month)

    def test_custom_period_skip_rejected_no_half_pay(self, admin_client, household):
        # Criterion 4: CUSTOM is gated out at the endpoint (the client hides
        # the checkbox; this is the backstop) — 400 BEFORE any credit moves.
        kid = ProfileFactory(household=household, points_balance=0)
        config = _config(
            household,
            period=AllowanceConfig.Period.CUSTOM,
            custom_rules=[{"ordinal": -1, "dayOfWeek": 5}],
            per_user_amounts={str(kid.id): 40},
        )
        resp = admin_client.post(PAY_NOW_URL, _pay_body(kid, skip_next=True), format="json")
        assert resp.status_code == 400
        kid.refresh_from_db()
        assert kid.points_balance == 0  # nothing paid
        assert not AllowancePayment.objects.filter(profile=kid).exists()
        config.refresh_from_db()
        assert config.skip_next_until is None
        # Without the skip flag the same custom-period pay works as before.
        resp = admin_client.post(PAY_NOW_URL, _pay_body(kid, skip_next=False), format="json")
        assert resp.status_code == 201

    def test_disabled_period_skip_rejected(self, admin_client, household):
        kid = ProfileFactory(household=household, points_balance=0)
        _config(
            household,
            period=AllowanceConfig.Period.DISABLED,
            per_user_amounts={str(kid.id): 40},
        )
        resp = admin_client.post(PAY_NOW_URL, _pay_body(kid, skip_next=True), format="json")
        assert resp.status_code == 400
        assert not AllowancePayment.objects.filter(profile=kid).exists()

    def test_api_next_payment_date_reflects_skip(self, admin_client, household):
        # The serializer's computed next_payment_date folds the skip in, so
        # the client shows the post-skip date with no extra work.
        kid = ProfileFactory(household=household, points_balance=0)
        config = _config(
            household,
            period=AllowanceConfig.Period.WEEKLY,
            day_of_week=6,
            per_user_amounts={str(kid.id): 40},
        )
        upcoming = compute_next_payment_date(config)
        assert upcoming is not None
        expected_until = skip_period_end(config, upcoming)
        assert expected_until is not None
        admin_client.post(PAY_NOW_URL, _pay_body(kid, skip_next=True), format="json")
        resp = admin_client.get("/api/allowance/config/")
        assert resp.status_code == 200
        assert resp.data["next_payment_date"] == (upcoming + timedelta(days=7)).isoformat()
        assert resp.data["skip_next_until"] == expected_until.isoformat()
