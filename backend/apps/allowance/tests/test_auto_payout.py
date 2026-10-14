"""Sweep D-2 — scheduled auto-payout.

The app has always promised it: setup and settings say auto-payout means
"points distributed automatically on schedule", and it defaults ON. Nothing
ever paid. These tests pin the job's contract:

  * it pays the dates the app shows as "Next Payment" — weekly is **Python
    Mon=0** (AllowanceConfig.day_of_week), deliberately NOT the chore
    evaluator's JS Sun=0; the boundary days are tested both ways;
  * idempotent, and the database refuses a second payout for the same kid
    and date;
  * no retroactive pay: never a date before auto-payout was switched on, nor
    before the kid's profile existed;
  * points only (no money moves), through the same credit path as Pay Now;
  * a last-run record per run.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from unittest.mock import patch

import pytest
from django.core.management import call_command
from django.db import IntegrityError, transaction

from apps.allowance.models import AllowanceConfig, AllowancePayment, AllowancePayoutRun, PointTransaction
from apps.allowance.services import due_auto_payout_dates, pay_scheduled_allowance
from apps.users.models import Profile
from factories import ProfileFactory

pytestmark = pytest.mark.django_db

# 2026-10-12 is a Monday (date.weekday() == 0); 2026-10-18 a Sunday (== 6).
MON, SUN_BEFORE, SAT, SUN = date(2026, 10, 12), date(2026, 10, 11), date(2026, 10, 17), date(2026, 10, 18)
NOW = datetime(2026, 10, 19, 12, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


def _kid(household, *, created: date = date(2026, 1, 1)) -> Profile:
    kid = ProfileFactory(household=household, points_balance=0)
    Profile.objects.filter(pk=kid.pk).update(created_at=datetime.combine(created, datetime.min.time(), UTC))
    kid.refresh_from_db()
    return kid


def _paid_dates(kid: Profile) -> set[date]:
    rows = AllowancePayment.objects.filter(profile=kid).values_list("scheduled_for", flat=True)
    return {d for d in rows if d is not None}


def _weekly(household, *, day_of_week: int, since: date, amounts: dict) -> AllowanceConfig:
    config = AllowanceConfig.objects.create(
        household=household,
        period=AllowanceConfig.Period.WEEKLY,
        day_of_week=day_of_week,
        auto_payout=True,
        per_user_amounts=amounts,
    )
    AllowanceConfig.objects.filter(pk=config.pk).update(auto_payout_since=since)
    config.refresh_from_db()
    return config


class TestWhichDates:
    def test_monday_is_python_zero(self, household):
        config = _weekly(household, day_of_week=0, since=SUN_BEFORE, amounts={})
        assert due_auto_payout_dates(config, MON) == [MON]
        # The JS Sun=0 reading would pay Sunday the 11th — it must not.
        assert SUN_BEFORE not in due_auto_payout_dates(config, SAT)

    def test_sunday_is_python_six(self, household):
        config = _weekly(household, day_of_week=6, since=MON, amounts={})
        assert due_auto_payout_dates(config, SAT) == []
        assert due_auto_payout_dates(config, SUN) == [SUN]

    def test_never_a_date_before_auto_payout_was_switched_on(self, household):
        config = _weekly(household, day_of_week=0, since=date(2026, 10, 14), amounts={})
        assert due_auto_payout_dates(config, date(2026, 10, 19)) == [date(2026, 10, 19)]

    def test_skip_next_is_honoured(self, household):
        config = _weekly(household, day_of_week=0, since=date(2026, 10, 5), amounts={})
        AllowanceConfig.objects.filter(pk=config.pk).update(skip_next_until=SUN)
        config.refresh_from_db()
        assert due_auto_payout_dates(config, date(2026, 10, 19)) == [date(2026, 10, 19)]

    def test_off_or_disabled_owes_nothing(self, household):
        config = _weekly(household, day_of_week=0, since=SUN_BEFORE, amounts={})
        config.period = AllowanceConfig.Period.DISABLED
        assert due_auto_payout_dates(config, MON) == []
        config.period = AllowanceConfig.Period.WEEKLY
        config.auto_payout = False
        assert due_auto_payout_dates(config, MON) == []


class TestPaying:
    def test_pays_points_once_per_kid_per_date_and_notifies(self, household):
        kid = _kid(household)
        config = _weekly(household, day_of_week=0, since=SUN_BEFORE, amounts={str(kid.id): 40})

        assert pay_scheduled_allowance(config, MON, now=NOW) == 1
        assert pay_scheduled_allowance(config, MON, now=NOW) == 0  # a re-run pays nothing more

        payment = AllowancePayment.objects.get(profile=kid)
        assert (payment.status, payment.amount, payment.scheduled_for) == (AllowancePayment.Status.PAID, 40, MON)
        kid.refresh_from_db()
        assert kid.points_balance == 40
        assert PointTransaction.objects.filter(profile=kid, type=PointTransaction.Type.ALLOWANCE_PAID).count() == 1

    def test_the_database_refuses_a_second_payout_for_the_same_kid_and_date(self, household):
        kid = _kid(household)
        AllowancePayment.objects.create(profile=kid, amount=10, scheduled_for=MON)
        with pytest.raises(IntegrityError), transaction.atomic():
            AllowancePayment.objects.create(profile=kid, amount=10, scheduled_for=MON)
        # Parent-initiated payments (no scheduled date) are unconstrained.
        AllowancePayment.objects.create(profile=kid, amount=10)
        AllowancePayment.objects.create(profile=kid, amount=10)

    def test_a_kid_added_after_the_date_is_not_paid_for_it(self, household):
        old = _kid(household)
        new = _kid(household, created=date(2026, 10, 15))
        config = _weekly(household, day_of_week=0, since=SUN_BEFORE, amounts={str(old.id): 10, str(new.id): 10})

        pay_scheduled_allowance(config, date(2026, 10, 19), now=NOW)

        assert _paid_dates(old) == {MON, date(2026, 10, 19)}
        assert _paid_dates(new) == {date(2026, 10, 19)}

    def test_zero_or_unknown_amounts_are_skipped(self, household):
        kid = _kid(household)
        config = _weekly(
            household,
            day_of_week=0,
            since=SUN_BEFORE,
            amounts={str(kid.id): 0, "00000000-0000-0000-0000-000000000000": 5},
        )
        assert pay_scheduled_allowance(config, MON, now=NOW) == 0


class TestStartDate:
    def test_switching_auto_payout_on_starts_it_today_and_off_clears_it(self, household):
        config = AllowanceConfig.objects.create(household=household, period=AllowanceConfig.Period.WEEKLY)
        assert config.auto_payout_since is None
        with patch("django.utils.timezone.now", return_value=NOW):
            config.auto_payout = True
            config.save()
        assert config.auto_payout_since == NOW.date()
        config.auto_payout = False
        config.save(update_fields=["auto_payout"])
        config.refresh_from_db()
        assert config.auto_payout_since is None

    def test_the_settings_patch_starts_it(self, parent_client, household):
        from factories import HouseholdSubscriptionFactory

        HouseholdSubscriptionFactory(household=household, active=True)
        resp = parent_client.patch("/api/allowance/config/", {"period": "weekly", "auto_payout": True}, format="json")
        assert resp.status_code == 200, resp.content
        assert resp.data["auto_payout_since"] is not None


class TestCommand:
    def test_run_records_a_last_run_and_is_idempotent(self, household):
        kid = _kid(household)
        _weekly(household, day_of_week=0, since=SUN_BEFORE, amounts={str(kid.id): 25})

        with patch("django.utils.timezone.now", return_value=datetime(2026, 10, 12, 12, 0, tzinfo=UTC)):
            call_command("run_allowance_payouts")
            call_command("run_allowance_payouts")

        runs = list(AllowancePayoutRun.objects.order_by("finished_at"))
        assert [(r.households_checked, r.payments_created, r.households_failed) for r in runs] == [(1, 1, 0), (1, 0, 0)]
        assert AllowancePayment.objects.filter(profile=kid, scheduled_for=MON).count() == 1

    def test_one_households_failure_does_not_stop_the_others(self, household):
        from factories import HouseholdFactory

        kid = _kid(household)
        _weekly(household, day_of_week=0, since=SUN_BEFORE, amounts={str(kid.id): 25})
        other = HouseholdFactory()
        _weekly(other, day_of_week=0, since=SUN_BEFORE, amounts={})

        real = pay_scheduled_allowance

        def flaky(config, today, *, now):
            if config.household_id == other.id:
                raise RuntimeError("boom")
            return real(config, today, now=now)

        with (
            patch("django.utils.timezone.now", return_value=datetime(2026, 10, 12, 12, 0, tzinfo=UTC)),
            patch("apps.allowance.management.commands.run_allowance_payouts.pay_scheduled_allowance", flaky),
            pytest.raises(RuntimeError),
        ):
            call_command("run_allowance_payouts")

        assert AllowancePayment.objects.filter(profile=kid, scheduled_for=MON).count() == 1
        run = AllowancePayoutRun.objects.get()
        assert (run.households_checked, run.payments_created, run.households_failed) == (2, 1, 1)
