"""Annual→monthly downgrade, effective at period end.

docs/sweeps/ANNUAL_DOWNGRADE_RECON.md option (a). Stripe SDK calls are
mocked — no network.

The correctness point these tests exist to pin: a downgrade must NOT be a
``Subscription.modify``. An interval change always resets the billing-cycle
anchor and bills immediately, and ``proration_behavior='none'`` does not
defer it (it only suppresses the credit) — so a naive modify would forfeit
the paid year AND charge for a month on the spot. Only a two-phase
``SubscriptionSchedule`` gives "keep the year you paid for, then go
monthly".

Named criteria:
  criterion 1: an active-annual subscriber downgrades → a
               SubscriptionSchedule is created from the live subscription
               and given two phases (annual until period end, monthly
               after); Subscription.modify is NEVER called, so nothing is
               charged and nothing is forfeited
  criterion 2: the pending change is mirrored locally (pending_plan +
               pending_plan_effective_at + schedule id) and surfaced by
               /subscriptions/me/, while the CURRENT plan stays annual
  criterion 3: reversible — "Keep Annual" releases the schedule, clears the
               mirror, and leaves the subscription annual
  criterion 4: gating — no subscription, canceled, pending-cancel and
               already-monthly are all refused without touching Stripe
  criterion 5: a TRIALING annual sub downgrades by immediate swap instead
               (nothing paid, so period end == trial end); trial preserved
  criterion 6: the webhook reconciles the phase flip — the plan FK moves to
               monthly and the pending mirror clears; a cancel releases a
               pending schedule so the two period-end events can't fight
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from apps.subscriptions.models import HouseholdSubscription, SubscriptionEvent, SubscriptionPlan
from apps.subscriptions.services import handle_webhook_event
from factories import SubscriptionPlanFactory

pytestmark = pytest.mark.django_db

SWITCH_URL = "/api/subscriptions/switch-plan/"
KEEP_URL = "/api/subscriptions/cancel-plan-change/"
ME_URL = "/api/subscriptions/me/"
CANCEL_URL = "/api/subscriptions/cancel/"

PERIOD_START = 1_800_000_000
PERIOD_END = 1_831_536_000


@pytest.fixture()
def owner_client(api_client: APIClient, household) -> APIClient:
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture()
def monthly_plan() -> SubscriptionPlan:
    return SubscriptionPlanFactory(name="Monthly", interval=SubscriptionPlan.Interval.MONTHLY, amount_cents=799)


@pytest.fixture()
def annual_plan() -> SubscriptionPlan:
    return SubscriptionPlanFactory(name="Annual", interval=SubscriptionPlan.Interval.YEARLY, amount_cents=3999)


def _stripe_sub(price_id: str, *, interval: str = "year", schedule: str | None = None) -> dict:
    return {
        "id": "sub_live",
        "schedule": schedule,
        "items": {"data": [{"id": "si_1", "price": {"id": price_id, "recurring": {"interval": interval}}}]},
    }


def _stripe_schedule(price_id: str) -> dict:
    """Shape of a schedule freshly created with from_subscription."""
    return {
        "id": "sub_sched_1",
        "status": "active",
        "phases": [
            {
                "start_date": PERIOD_START,
                "end_date": PERIOD_END,
                "items": [{"price": price_id, "quantity": 1}],
            }
        ],
    }


def _live_sub(household, plan, status=HouseholdSubscription.Status.ACTIVE, **kwargs):
    return HouseholdSubscription.objects.create(
        household=household,
        stripe_subscription_id="sub_live",
        status=status,
        plan=plan,
        billing_interval=plan.interval if plan else "",
        **kwargs,
    )


@patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
@patch("apps.subscriptions.services.stripe.SubscriptionSchedule.modify")
@patch("apps.subscriptions.services.stripe.SubscriptionSchedule.create")
@patch("apps.subscriptions.services.stripe.Subscription.modify")
@patch("apps.subscriptions.services.stripe.Subscription.retrieve")
class TestDowngradeSchedulesAtPeriodEnd:
    def test_criterion_1_two_phase_schedule_created_and_no_immediate_modify(
        self,
        mock_retrieve,
        mock_sub_modify,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        _live_sub(household, annual_plan)
        mock_retrieve.return_value = _stripe_sub(annual_plan.stripe_price_id)
        mock_sched_create.return_value = _stripe_schedule(annual_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 200
        # The schedule is built FROM the live subscription — never a new one.
        mock_sched_create.assert_called_once_with(from_subscription="sub_live")

        schedule_id, kwargs = mock_sched_modify.call_args[0][0], mock_sched_modify.call_args[1]
        assert schedule_id == "sub_sched_1"
        # end_behavior=release: after the monthly phase the subscription is
        # handed back as an ordinary sub rather than staying on a schedule.
        assert kwargs["end_behavior"] == "release"

        phase_0, phase_1 = kwargs["phases"]
        # Phase 0 is the paid annual term, unchanged and ending at renewal.
        assert phase_0["items"] == [{"price": annual_plan.stripe_price_id, "quantity": 1}]
        assert phase_0["start_date"] == PERIOD_START
        assert phase_0["end_date"] == PERIOD_END
        # Phase 1 takes over exactly then, at the monthly price.
        assert phase_1["items"] == [{"price": monthly_plan.stripe_price_id, "quantity": 1}]
        assert phase_1["proration_behavior"] == "none"
        assert "start_date" not in phase_1  # inherits phase 0's end_date

        # The whole point: no in-place swap, so no anchor reset, no immediate
        # charge, and no forfeit of the remaining paid year.
        mock_sub_modify.assert_not_called()

    def test_criterion_1_no_checkout_and_no_second_subscription(
        self,
        mock_retrieve,
        mock_sub_modify,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        _live_sub(household, annual_plan)
        mock_retrieve.return_value = _stripe_sub(annual_plan.stripe_price_id)
        mock_sched_create.return_value = _stripe_schedule(annual_plan.stripe_price_id)

        with (
            patch("apps.subscriptions.services.stripe.checkout.Session.create") as mock_checkout,
            patch("apps.subscriptions.services.stripe.Subscription.create") as mock_sub_create,
        ):
            resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 200
        mock_checkout.assert_not_called()
        mock_sub_create.assert_not_called()

    def test_criterion_2_pending_change_mirrored_and_current_plan_stays_annual(
        self,
        mock_retrieve,
        mock_sub_modify,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        sub = _live_sub(household, annual_plan)
        mock_retrieve.return_value = _stripe_sub(annual_plan.stripe_price_id)
        mock_sched_create.return_value = _stripe_schedule(annual_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")
        assert resp.status_code == 200

        sub.refresh_from_db()
        assert sub.stripe_schedule_id == "sub_sched_1"
        assert sub.pending_plan == monthly_plan
        assert sub.pending_plan_effective_at is not None
        assert int(sub.pending_plan_effective_at.timestamp()) == PERIOD_END
        # Still annual today — the household keeps what it paid for.
        assert sub.plan == annual_plan
        assert sub.billing_interval == SubscriptionPlan.Interval.YEARLY

        body = owner_client.get(ME_URL).json()
        assert body["plan"]["id"] == str(annual_plan.id)
        assert body["billing_interval"] == "yearly"
        assert body["pending_plan"]["id"] == str(monthly_plan.id)
        assert body["pending_plan_effective_at"] is not None
        assert SubscriptionEvent.objects.filter(
            household=household, type=SubscriptionEvent.Type.SUBSCRIPTION_UPDATED
        ).exists()

    def test_reuses_an_already_attached_schedule_instead_of_erroring(
        self,
        mock_retrieve,
        mock_sub_modify,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        # Mirror drift: Stripe has a schedule we never recorded. Creating a
        # second one is an API error, so we retrieve the existing one.
        _live_sub(household, annual_plan)
        mock_retrieve.return_value = _stripe_sub(annual_plan.stripe_price_id, schedule="sub_sched_1")

        with patch("apps.subscriptions.services.stripe.SubscriptionSchedule.retrieve") as mock_sched_get:
            mock_sched_get.return_value = _stripe_schedule(annual_plan.stripe_price_id)
            resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 200
        mock_sched_create.assert_not_called()
        mock_sched_modify.assert_called_once()

    def test_open_ended_phase_refuses_rather_than_guessing_a_date(
        self,
        mock_retrieve,
        mock_sub_modify,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        _live_sub(household, annual_plan)
        mock_retrieve.return_value = _stripe_sub(annual_plan.stripe_price_id)
        schedule = _stripe_schedule(annual_plan.stripe_price_id)
        schedule["phases"][0]["end_date"] = None
        mock_sched_create.return_value = schedule

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 400
        mock_sched_modify.assert_not_called()
        mock_sub_modify.assert_not_called()

    def test_criterion_5_trialing_annual_downgrades_by_immediate_swap(
        self,
        mock_retrieve,
        mock_sub_modify,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        # Nothing has been paid, so there is no paid term to protect and the
        # period end a schedule would target IS the trial end. The in-place
        # swap (the mechanism #550 proves in production) reaches the same
        # promise without threading trial_end through schedule phases.
        sub = _live_sub(household, annual_plan, status=HouseholdSubscription.Status.TRIALING)
        mock_retrieve.return_value = _stripe_sub(annual_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 200
        mock_sched_create.assert_not_called()
        _, kwargs = mock_sub_modify.call_args
        # The trial must survive untouched — no trial or anchor parameter.
        assert "trial_end" not in kwargs
        assert "trial_period_days" not in kwargs
        assert "billing_cycle_anchor" not in kwargs
        assert kwargs["items"] == [{"id": "si_1", "price": monthly_plan.stripe_price_id}]

        sub.refresh_from_db()
        assert sub.status == HouseholdSubscription.Status.TRIALING
        assert sub.plan == monthly_plan
        assert sub.billing_interval == SubscriptionPlan.Interval.MONTHLY
        # Effective immediately, so nothing is parked as pending.
        assert sub.pending_plan_id is None
        # The UPGRADE now uses always_invoice to bill the annual differential on
        # the spot. That must NEVER reach here: this household is mid-trial on a
        # downgrade and owes nothing today. always_invoice would try to cut an
        # invoice immediately. Kept as create_prorations deliberately.
        assert kwargs["proration_behavior"] == "create_prorations"
        assert kwargs["proration_behavior"] != "always_invoice"


@patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
@patch("apps.subscriptions.services.stripe.SubscriptionSchedule.modify")
@patch("apps.subscriptions.services.stripe.SubscriptionSchedule.create")
@patch("apps.subscriptions.services.stripe.Subscription.modify")
@patch("apps.subscriptions.services.stripe.Subscription.retrieve")
class TestUpgradeFixDidNotBleedIntoTheDowngrade:
    """Criterion 3: the annual→monthly mechanism is untouched by the #550 fix.

    The upgrade path switched ``create_prorations`` → ``always_invoice`` to stop
    deferring the annual differential. The downgrade bills NOTHING today by
    design, so if that string ever appears on this path a downgrading household
    is charged at the moment they ask to pay LESS. These tests exist to make a
    careless find-and-replace across services.py fail loudly.
    """

    def test_active_annual_downgrade_never_invoices_immediately(
        self,
        mock_retrieve,
        mock_sub_modify,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        _live_sub(household, annual_plan)
        mock_retrieve.return_value = _stripe_sub(annual_plan.stripe_price_id)
        mock_sched_create.return_value = _stripe_schedule(annual_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 200
        # Still the schedule mechanism, still no in-place swap.
        mock_sched_create.assert_called_once_with(from_subscription="sub_live")
        mock_sub_modify.assert_not_called()

        _, kwargs = mock_sched_modify.call_args
        assert kwargs["end_behavior"] == "release"
        phase_0, phase_1 = kwargs["phases"]
        # Neither phase may carry always_invoice — phase 1 lands exactly on the
        # renewal boundary, where there is nothing to prorate at all.
        assert phase_1["proration_behavior"] == "none"
        assert "always_invoice" not in str(phase_0)
        assert "always_invoice" not in str(phase_1)

    def test_downgrade_still_parks_a_pending_change_rather_than_billing(
        self,
        mock_retrieve,
        mock_sub_modify,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        sub = _live_sub(household, annual_plan)
        mock_retrieve.return_value = _stripe_sub(annual_plan.stripe_price_id)
        mock_sched_create.return_value = _stripe_schedule(annual_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 200
        sub.refresh_from_db()
        # The household stays on annual for the term they already paid for.
        assert sub.plan == annual_plan
        assert sub.pending_plan == monthly_plan
        assert sub.pending_plan_effective_at is not None
        assert sub.stripe_schedule_id == "sub_sched_1"


@patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
@patch("apps.subscriptions.services.stripe.SubscriptionSchedule.modify")
@patch("apps.subscriptions.services.stripe.SubscriptionSchedule.create")
@patch("apps.subscriptions.services.stripe.Subscription.retrieve")
class TestDowngradeGating:
    def test_criterion_4_already_monthly_is_refused(
        self, mock_retrieve, mock_sched_create, mock_sched_modify, _key, owner_client, household, monthly_plan
    ):
        other_monthly = SubscriptionPlanFactory(interval=SubscriptionPlan.Interval.MONTHLY, amount_cents=799)
        _live_sub(household, monthly_plan)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id, interval="month")

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(other_monthly.id)}, format="json")

        assert resp.status_code == 400
        assert "already on the monthly plan" in resp.json()["detail"]
        mock_sched_create.assert_not_called()

    def test_criterion_4_canceled_subscription_cannot_downgrade(
        self,
        mock_retrieve,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        _live_sub(household, annual_plan, status=HouseholdSubscription.Status.CANCELED)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 400
        mock_retrieve.assert_not_called()
        mock_sched_create.assert_not_called()

    def test_criterion_4_pending_cancel_must_resume_first(
        self,
        mock_retrieve,
        mock_sched_create,
        mock_sched_modify,
        _key,
        owner_client,
        household,
        monthly_plan,
        annual_plan,
    ):
        _live_sub(household, annual_plan, cancel_at_period_end=True)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 400
        assert "Resume" in resp.json()["detail"]
        mock_sched_create.assert_not_called()

    def test_criterion_4_no_subscription_is_refused(
        self, mock_retrieve, mock_sched_create, mock_sched_modify, _key, owner_client, monthly_plan
    ):
        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 400
        mock_sched_create.assert_not_called()


@patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
@patch("apps.subscriptions.services.stripe.SubscriptionSchedule.release")
class TestKeepAnnualUndo:
    def test_criterion_3_releases_the_schedule_and_clears_the_mirror(
        self, mock_release, _key, owner_client, household, monthly_plan, annual_plan
    ):
        sub = _live_sub(
            household,
            annual_plan,
            stripe_schedule_id="sub_sched_1",
            pending_plan=monthly_plan,
        )

        resp = owner_client.post(KEEP_URL, format="json")

        assert resp.status_code == 200
        mock_release.assert_called_once_with("sub_sched_1")
        sub.refresh_from_db()
        assert sub.stripe_schedule_id == ""
        assert sub.pending_plan_id is None
        assert sub.pending_plan_effective_at is None
        # Untouched by the undo: still annual, same renewal.
        assert sub.plan == annual_plan
        assert sub.status == HouseholdSubscription.Status.ACTIVE
        assert resp.json()["pending_plan"] is None
        assert resp.json()["plan"]["id"] == str(annual_plan.id)

    def test_criterion_3_nothing_scheduled_is_a_400(self, mock_release, _key, owner_client, household, annual_plan):
        _live_sub(household, annual_plan)

        resp = owner_client.post(KEEP_URL, format="json")

        assert resp.status_code == 400
        mock_release.assert_not_called()

    def test_criterion_3_requires_auth(self, mock_release, _key, api_client):
        assert api_client.post(KEEP_URL, format="json").status_code == 401
        mock_release.assert_not_called()


@patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
class TestDowngradeReconciliation:
    def test_criterion_6_webhook_phase_flip_moves_plan_and_clears_pending(
        self, _key, household, monthly_plan, annual_plan
    ):
        sub = _live_sub(
            household,
            annual_plan,
            stripe_schedule_id="sub_sched_1",
            pending_plan=monthly_plan,
        )

        # At the phase transition Stripe sends the subscription with the new
        # price and no schedule attached (end_behavior=release completed it).
        handle_webhook_event(
            {
                "id": "evt_phase_flip",
                "type": "customer.subscription.updated",
                "data": {
                    "object": {
                        "id": "sub_live",
                        "status": "active",
                        "schedule": None,
                        "metadata": {"household_id": str(household.id)},
                        "current_period_start": PERIOD_END,
                        "current_period_end": PERIOD_END + 2_592_000,
                        "items": {
                            "data": [
                                {
                                    "id": "si_1",
                                    "price": {
                                        "id": monthly_plan.stripe_price_id,
                                        "recurring": {"interval": "month"},
                                    },
                                }
                            ]
                        },
                    }
                },
            }
        )

        sub.refresh_from_db()
        assert sub.plan == monthly_plan
        assert sub.billing_interval == SubscriptionPlan.Interval.MONTHLY
        assert sub.pending_plan_id is None
        assert sub.pending_plan_effective_at is None
        assert sub.stripe_schedule_id == ""

    def test_criterion_6_release_outside_the_app_clears_the_pending_mirror(
        self, _key, household, monthly_plan, annual_plan
    ):
        # Released from the Stripe dashboard: the price is still annual, but
        # the subscription no longer carries a schedule.
        sub = _live_sub(
            household,
            annual_plan,
            stripe_schedule_id="sub_sched_1",
            pending_plan=monthly_plan,
        )

        handle_webhook_event(
            {
                "id": "evt_released",
                "type": "customer.subscription.updated",
                "data": {
                    "object": {
                        "id": "sub_live",
                        "status": "active",
                        "schedule": None,
                        "metadata": {"household_id": str(household.id)},
                        "items": {
                            "data": [
                                {
                                    "id": "si_1",
                                    "price": {
                                        "id": annual_plan.stripe_price_id,
                                        "recurring": {"interval": "year"},
                                    },
                                }
                            ]
                        },
                    }
                },
            }
        )

        sub.refresh_from_db()
        assert sub.plan == annual_plan
        assert sub.pending_plan_id is None
        assert sub.stripe_schedule_id == ""

    def test_criterion_6_pending_survives_an_unrelated_update(self, _key, household, monthly_plan, annual_plan):
        sub = _live_sub(
            household,
            annual_plan,
            stripe_schedule_id="sub_sched_1",
            pending_plan=monthly_plan,
        )

        handle_webhook_event(
            {
                "id": "evt_unrelated",
                "type": "customer.subscription.updated",
                "data": {
                    "object": {
                        "id": "sub_live",
                        "status": "active",
                        "schedule": "sub_sched_1",
                        "metadata": {"household_id": str(household.id)},
                        "items": {
                            "data": [
                                {
                                    "id": "si_1",
                                    "price": {
                                        "id": annual_plan.stripe_price_id,
                                        "recurring": {"interval": "year"},
                                    },
                                }
                            ]
                        },
                    }
                },
            }
        )

        sub.refresh_from_db()
        assert sub.pending_plan == monthly_plan
        assert sub.stripe_schedule_id == "sub_sched_1"

    def test_criterion_6_no_coppa_consent_restamp_on_a_switch_invoice(self, _key, household, monthly_plan, annual_plan):
        # Only billing_reason=subscription_create is a consent event; a phase
        # transition invoices as subscription_cycle.
        _live_sub(household, annual_plan)
        household.coppa_consent_at = None
        household.save(update_fields=["coppa_consent_at"])

        handle_webhook_event(
            {
                "id": "evt_cycle_invoice",
                "type": "invoice.paid",
                "created": PERIOD_END,
                "data": {
                    "object": {
                        "id": "in_1",
                        "billing_reason": "subscription_cycle",
                        "amount_paid": 799,
                        "subscription": "sub_live",
                        "metadata": {"household_id": str(household.id)},
                    }
                },
            }
        )

        household.refresh_from_db()
        assert household.coppa_consent_at is None

    @patch("apps.subscriptions.services.stripe.Subscription.modify")
    @patch("apps.subscriptions.services.stripe.SubscriptionSchedule.release")
    def test_criterion_6_cancel_releases_a_pending_downgrade(
        self, mock_release, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        # A period-end cancel and a period-end downgrade fire at the same
        # instant; cancelling wins and drops the schedule.
        sub = _live_sub(
            household,
            annual_plan,
            stripe_schedule_id="sub_sched_1",
            pending_plan=monthly_plan,
        )

        resp = owner_client.post(CANCEL_URL, format="json")

        assert resp.status_code == 200
        mock_release.assert_called_once_with("sub_sched_1")
        mock_modify.assert_called_once_with("sub_live", cancel_at_period_end=True)
        sub.refresh_from_db()
        assert sub.cancel_at_period_end is True
        assert sub.pending_plan_id is None
        assert sub.stripe_schedule_id == ""

    @patch("apps.subscriptions.services.stripe.Subscription.modify")
    @patch("apps.subscriptions.services.stripe.SubscriptionSchedule.release")
    def test_cancel_still_succeeds_if_the_schedule_release_fails(
        self, mock_release, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        import stripe as stripe_sdk

        sub = _live_sub(
            household,
            annual_plan,
            stripe_schedule_id="sub_sched_1",
            pending_plan=monthly_plan,
        )
        mock_release.side_effect = stripe_sdk.InvalidRequestError("already released", None)

        resp = owner_client.post(CANCEL_URL, format="json")

        assert resp.status_code == 200
        mock_modify.assert_called_once_with("sub_live", cancel_at_period_end=True)
        sub.refresh_from_db()
        assert sub.cancel_at_period_end is True


@patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
class TestBillingIntervalHardening:
    """The fold-in: a NULL plan FK must never read as monthly."""

    def test_annual_row_with_null_plan_fk_reports_yearly(self, _key, owner_client, household, annual_plan):
        sub = _live_sub(household, annual_plan)
        # The 2026-07-21 price-id churn shape: live annual sub, no plan FK.
        sub.plan = None
        sub.save(update_fields=["plan"])

        body = owner_client.get(ME_URL).json()

        assert body["plan"] is None
        assert body["billing_interval"] == "yearly"

    def test_interval_falls_back_to_the_plan_fk_for_legacy_rows(self, _key, owner_client, household, annual_plan):
        sub = _live_sub(household, annual_plan)
        # Written before the mirror field existed.
        sub.billing_interval = ""
        sub.save(update_fields=["billing_interval"])

        assert owner_client.get(ME_URL).json()["billing_interval"] == "yearly"

    def test_unknown_interval_is_empty_not_monthly(self, _key, owner_client, household):
        _live_sub(household, None)

        assert owner_client.get(ME_URL).json()["billing_interval"] == ""

    def test_webhook_mirrors_the_interval_off_the_stripe_price(self, _key, household, annual_plan):
        sub = _live_sub(household, None)

        handle_webhook_event(
            {
                "id": "evt_interval",
                "type": "customer.subscription.updated",
                "data": {
                    "object": {
                        "id": "sub_live",
                        "status": "active",
                        "metadata": {"household_id": str(household.id)},
                        "items": {
                            "data": [
                                {
                                    "id": "si_1",
                                    # A price id that does NOT resolve to a
                                    # plan row — exactly the churn case.
                                    "price": {"id": "price_churned", "recurring": {"interval": "year"}},
                                }
                            ]
                        },
                    }
                },
            }
        )

        sub.refresh_from_db()
        assert sub.plan_id is None
        assert sub.billing_interval == SubscriptionPlan.Interval.YEARLY
        assert sub.resolved_billing_interval == "yearly"
