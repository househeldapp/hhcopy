"""POST /api/subscriptions/switch-plan/ — in-place monthly→annual UPGRADE.

Path B of docs/sweeps/ANNUAL_PURCHASABLE_RECON.md. Stripe SDK calls are
mocked — no network. Auth mirrors cancel/resume (authenticated account
owner, household-scoped).

The annual→monthly DOWNGRADE direction shares this endpoint but not this
mechanism (period-end SubscriptionSchedule); it is covered in
test_plan_downgrade.py. This file's job is to pin the upgrade path as
UNCHANGED by that work — an immediate, prorated Subscription.modify.

Named criteria:
  criterion 1: an active-monthly subscriber switches → stripe.Subscription
               .modify swaps the item price with
               proration_behavior='always_invoice' (immediate, prorated AND
               invoiced on the spot), local plan FK updates,
               SUBSCRIPTION_UPDATED event logged
  criterion 2: a trialing subscriber switches → same in-place swap, NO
               trial parameter is sent (Stripe keeps trial_end; nothing is
               charged until the trial ends), local status stays trialing
  criterion 3: guards — already-on-that-plan is rejected with a clear
               message; canceled/expired and pending-cancel subscriptions
               cannot switch; a pending scheduled change blocks a second one
  criterion 4: same auth discipline as cancel/resume, and NO checkout
               session is ever created (modify-in-place — a second Stripe
               subscription cannot be stacked)
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from apps.subscriptions.models import HouseholdSubscription, SubscriptionEvent, SubscriptionPlan
from apps.users.admin_token import issue_admin_token
from factories import SubscriptionPlanFactory

pytestmark = pytest.mark.django_db

SWITCH_URL = "/api/subscriptions/switch-plan/"


@pytest.fixture()
def owner_client(api_client: APIClient, household) -> APIClient:
    # Billing actions are parent-only (member-authz hotfix): the app always
    # sends the parent's admin token on the Subscription screen.
    api_client.force_authenticate(user=household.owner)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=issue_admin_token(household)[0])
    return api_client


@pytest.fixture()
def monthly_plan() -> SubscriptionPlan:
    return SubscriptionPlanFactory(name="Monthly", interval=SubscriptionPlan.Interval.MONTHLY, amount_cents=799)


@pytest.fixture()
def annual_plan() -> SubscriptionPlan:
    return SubscriptionPlanFactory(name="Annual", interval=SubscriptionPlan.Interval.YEARLY, amount_cents=3999)


def _stripe_sub(price_id: str, *, interval: str = "month") -> dict:
    """Shape returned by stripe.Subscription.retrieve for the mirror's sub."""
    return {
        "id": "sub_live",
        "schedule": None,
        "items": {"data": [{"id": "si_1", "price": {"id": price_id, "recurring": {"interval": interval}}}]},
    }


def _live_sub(household, plan, status=HouseholdSubscription.Status.ACTIVE, **kwargs):
    return HouseholdSubscription.objects.create(
        household=household,
        stripe_subscription_id="sub_live",
        status=status,
        plan=plan,
        **kwargs,
    )


@patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
@patch("apps.subscriptions.services.stripe.Subscription.modify")
@patch("apps.subscriptions.services.stripe.Subscription.retrieve")
class TestSwitchHappyPaths:
    def test_criterion_1_active_monthly_switches_immediate_prorated(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        sub = _live_sub(household, monthly_plan)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 200
        mock_modify.assert_called_once_with(
            "sub_live",
            items=[{"id": "si_1", "price": annual_plan.stripe_price_id}],
            proration_behavior="always_invoice",
        )
        sub.refresh_from_db()
        assert sub.plan == annual_plan
        assert sub.billing_interval == SubscriptionPlan.Interval.YEARLY
        # Nothing is parked: the upgrade is effective now, not at period end.
        assert sub.pending_plan_id is None
        assert sub.stripe_schedule_id == ""
        assert resp.json()["plan"]["id"] == str(annual_plan.id)
        assert SubscriptionEvent.objects.filter(
            household=household, type=SubscriptionEvent.Type.SUBSCRIPTION_UPDATED
        ).exists()

    def test_upgrade_never_uses_a_subscription_schedule(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        # ANNUAL_DOWNGRADE_RECON build criterion 2: adding the period-end
        # downgrade must leave the upgrade on its immediate-modify path.
        _live_sub(household, monthly_plan)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id)

        with patch("apps.subscriptions.services.stripe.SubscriptionSchedule") as mock_schedule:
            resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 200
        mock_schedule.create.assert_not_called()
        mock_schedule.modify.assert_not_called()
        mock_modify.assert_called_once()

    def test_criterion_2_trialing_switch_preserves_trial(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        sub = _live_sub(household, monthly_plan, status=HouseholdSubscription.Status.TRIALING)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 200
        # The in-place swap must not touch the trial: no trial_end /
        # trial_period_days / billing_cycle_anchor in the modify call —
        # Stripe then keeps trial_end and only the post-trial price changes.
        _, kwargs = mock_modify.call_args
        assert "trial_end" not in kwargs
        assert "trial_period_days" not in kwargs
        assert "billing_cycle_anchor" not in kwargs
        # OPEN RISK, device-gated: the upgrade now sends always_invoice on the
        # trialing path too. A trial has no billed time to prorate, so Stripe is
        # expected to produce nothing (or a $0 invoice) and leave trial_end
        # standing — but a mock cannot prove that, and if Stripe instead
        # invoices the annual price here, a trialing household is charged
        # mid-trial. This assertion pins only what WE send; the behaviour is
        # verified on device. See UPGRADE_PRORATION_RECON.md.
        assert kwargs["proration_behavior"] == "always_invoice"
        sub.refresh_from_db()
        assert sub.status == HouseholdSubscription.Status.TRIALING
        assert sub.plan == annual_plan

    def test_criterion_4_no_checkout_session_created(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        _live_sub(household, monthly_plan)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id)

        with patch("apps.subscriptions.services.stripe.checkout.Session.create") as mock_checkout:
            resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 200
        mock_checkout.assert_not_called()

    def test_accepts_stripe_price_id_instead_of_plan_id(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        _live_sub(household, monthly_plan)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"stripe_price_id": annual_plan.stripe_price_id}, format="json")
        assert resp.status_code == 200
        mock_modify.assert_called_once()


@patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
@patch("apps.subscriptions.services.stripe.Subscription.modify")
@patch("apps.subscriptions.services.stripe.Subscription.retrieve")
class TestUpgradeBillsTheDifferentialNow:
    """The upgrade must INVOICE the annual differential at the swap, not defer it.

    Regression cover for the #550 revenue leak found in the Stripe sandbox:
    ``create_prorations`` wrote the proration items but left them unbilled, and
    because the interval becomes yearly the next invoice was a year out — the
    household held annual for one month's price ($8.99 collected, $32.13 parked
    unbilled on sub_1TtxCd…). ``always_invoice`` is the fix.

    What a mock CAN pin: the parameter we send, and that we send it only on the
    upgrade. The resulting invoice AMOUNT is Stripe's arithmetic and is verified
    by the money-path device gate, not here.
    """

    def test_criterion_1_upgrade_sends_always_invoice_not_create_prorations(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        _live_sub(household, monthly_plan)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 200
        _, kwargs = mock_modify.call_args
        assert kwargs["proration_behavior"] == "always_invoice"
        # The exact string that caused the leak must never come back here.
        assert kwargs["proration_behavior"] != "create_prorations"

    def test_criterion_1_upgrade_does_not_suppress_proration(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        # 'none' would charge the full annual price with no credit for the
        # unused month — the opposite failure to the one we just fixed.
        _live_sub(household, monthly_plan)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 200
        _, kwargs = mock_modify.call_args
        assert kwargs["proration_behavior"] != "none"

    def test_criterion_4_upgrade_modifies_in_place_no_second_subscription(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        # No double-charge vector: one modify on the existing sub id, and
        # neither a new Subscription nor a Checkout Session.
        _live_sub(household, monthly_plan)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id)

        with (
            patch("apps.subscriptions.services.stripe.Subscription.create") as mock_create,
            patch("apps.subscriptions.services.stripe.checkout.Session.create") as mock_checkout,
        ):
            resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 200
        mock_create.assert_not_called()
        mock_checkout.assert_not_called()
        mock_modify.assert_called_once()
        args, _ = mock_modify.call_args
        assert args[0] == "sub_live"
        assert HouseholdSubscription.objects.filter(household=household).count() == 1


@patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
@patch("apps.subscriptions.services.stripe.Subscription.modify")
@patch("apps.subscriptions.services.stripe.Subscription.retrieve")
class TestSwitchGuards:
    def test_criterion_3_already_annual_rejected_no_modify(
        self, mock_retrieve, mock_modify, _key, owner_client, household, annual_plan
    ):
        _live_sub(household, annual_plan)
        mock_retrieve.return_value = _stripe_sub(annual_plan.stripe_price_id, interval="year")

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 400
        assert "already on that plan" in resp.json()["detail"]
        mock_modify.assert_not_called()

    def test_criterion_3_already_monthly_rejected_no_modify(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan
    ):
        # The mirror of the above now that a monthly target is a legitimate
        # request (the downgrade). Rejection keys on the LIVE Stripe price
        # matching the target, never on a direction rule.
        _live_sub(household, monthly_plan)
        mock_retrieve.return_value = _stripe_sub(monthly_plan.stripe_price_id)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(monthly_plan.id)}, format="json")

        assert resp.status_code == 400
        assert "already on that plan" in resp.json()["detail"]
        mock_modify.assert_not_called()

    def test_criterion_3_pending_scheduled_change_blocks_a_second_switch(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        sub = _live_sub(household, annual_plan)
        sub.pending_plan = monthly_plan
        sub.stripe_schedule_id = "sub_sched_1"
        sub.save(update_fields=["pending_plan", "stripe_schedule_id"])

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 400
        assert "already scheduled" in resp.json()["detail"]
        mock_retrieve.assert_not_called()
        mock_modify.assert_not_called()

    def test_criterion_3_canceled_subscription_cannot_switch(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        _live_sub(household, monthly_plan, status=HouseholdSubscription.Status.CANCELED)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 400
        mock_modify.assert_not_called()

    def test_criterion_3_pending_cancel_must_resume_first(
        self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan, annual_plan
    ):
        _live_sub(household, monthly_plan, cancel_at_period_end=True)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")

        assert resp.status_code == 400
        assert "Resume" in resp.json()["detail"]
        mock_modify.assert_not_called()

    def test_no_subscription_returns_400(self, mock_retrieve, mock_modify, _key, owner_client, annual_plan):
        resp = owner_client.post(SWITCH_URL, {"plan_id": str(annual_plan.id)}, format="json")
        assert resp.status_code == 400
        mock_modify.assert_not_called()

    def test_inactive_target_plan_404s(self, mock_retrieve, mock_modify, _key, owner_client, household, monthly_plan):
        retired = SubscriptionPlanFactory(interval=SubscriptionPlan.Interval.YEARLY, is_active=False)
        _live_sub(household, monthly_plan)

        resp = owner_client.post(SWITCH_URL, {"plan_id": str(retired.id)}, format="json")
        assert resp.status_code == 404
        mock_modify.assert_not_called()


class TestSwitchAuth:
    def test_criterion_4_requires_auth(self, api_client):
        resp = api_client.post(SWITCH_URL, {"stripe_price_id": "price_x"}, format="json")
        assert resp.status_code == 401

    def test_criterion_4_user_without_household_is_refused(self, api_client):
        from factories import UserFactory

        api_client.force_authenticate(user=UserFactory())
        resp = api_client.post(SWITCH_URL, {"stripe_price_id": "price_x"}, format="json")
        # Was 400/404 from the view; since the member-authz hotfix the parent
        # gate refuses first (no household → no parent proof possible).
        assert resp.status_code == 403

    def test_missing_target_plan_is_a_validation_error(self, owner_client):
        resp = owner_client.post(SWITCH_URL, {}, format="json")
        assert resp.status_code == 400
