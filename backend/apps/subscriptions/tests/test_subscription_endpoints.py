"""Endpoint tests for the subscriptions API views.

Stripe SDK calls are mocked — no network. Auth uses the account-owner
`user` + `household` fixtures from conftest.
"""

from __future__ import annotations

import json
from unittest.mock import patch

import pytest
import stripe
from rest_framework.test import APIClient

from apps.subscriptions.models import HouseholdSubscription, SubscriptionEvent
from apps.users.admin_token import issue_admin_token
from factories import SubscriptionPlanFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client: APIClient, household) -> APIClient:
    """Authenticated as the household owner (so _household_for resolves), with
    the parent admin token the app sends on billing screens (member-authz
    hotfix: cancel/resume/switch are parent-only)."""
    api_client.force_authenticate(user=household.owner)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=issue_admin_token(household)[0])
    return api_client


class TestPlanList:
    def test_lists_active_plans_only(self, owner_client):
        SubscriptionPlanFactory(name="Active Plan", is_active=True)
        SubscriptionPlanFactory(name="Retired Plan", is_active=False)
        resp = owner_client.get("/api/subscriptions/plans/")
        assert resp.status_code == 200
        names = {p["name"] for p in resp.json()}
        assert "Active Plan" in names
        assert "Retired Plan" not in names

    def test_requires_auth(self, api_client):
        assert api_client.get("/api/subscriptions/plans/").status_code == 401


class TestMySubscription:
    def test_creates_subscription_row_on_first_read(self, owner_client, household):
        assert not HouseholdSubscription.objects.filter(household=household).exists()
        resp = owner_client.get("/api/subscriptions/me/")
        assert resp.status_code == 200
        assert HouseholdSubscription.objects.filter(household=household).exists()


class TestCancelResume:
    @patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
    @patch("apps.subscriptions.services.stripe.Subscription.modify")
    def test_cancel_sets_cancel_at_period_end(self, mock_modify, _key, owner_client, household):
        sub = HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id="sub_live",
            status=HouseholdSubscription.Status.ACTIVE,
        )
        resp = owner_client.post("/api/subscriptions/cancel/")
        assert resp.status_code == 200
        sub.refresh_from_db()
        assert sub.cancel_at_period_end is True
        mock_modify.assert_called_once()

    def test_cancel_without_subscription_returns_400(self, owner_client):
        resp = owner_client.post("/api/subscriptions/cancel/")
        assert resp.status_code == 400

    @patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
    @patch("apps.subscriptions.services.stripe.Subscription.modify")
    def test_resume_clears_cancel_flag(self, mock_modify, _key, owner_client, household):
        sub = HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id="sub_live",
            status=HouseholdSubscription.Status.ACTIVE,
            cancel_at_period_end=True,
        )
        resp = owner_client.post("/api/subscriptions/resume/")
        assert resp.status_code == 200
        sub.refresh_from_db()
        assert sub.cancel_at_period_end is False


class TestStripeFailuresAreHandled:
    """A StripeError must never escape as a 500 (BRYSON_FIVE_REPORTS_RECON §4).

    The pre-existing cancel/resume tests above mock ``Subscription.modify`` to
    SUCCEED, so nothing covered the failure branch — which is precisely how an
    uncaught 500 reached a live household. These are the missing cases.

    ``_missing()`` builds the exact error prod produced:
    ``resource_missing / "No such subscription: 'sub_…'"``.
    """

    @staticmethod
    def _missing() -> stripe.InvalidRequestError:
        return stripe.InvalidRequestError("No such subscription: 'sub_gone'", param="id", code="resource_missing")

    @staticmethod
    def _boom() -> stripe.APIConnectionError:
        return stripe.APIConnectionError("upstream unreachable")

    @pytest.fixture()
    def live_sub(self, household) -> HouseholdSubscription:
        return HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id="sub_gone",
            stripe_customer_id="cus_gone",
            status=HouseholdSubscription.Status.ACTIVE,
        )

    # --- generic StripeError → 400 with a message, never a 500 -------------

    @pytest.mark.parametrize("endpoint", ["cancel", "resume"])
    @patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
    @patch("apps.subscriptions.services.stripe.Subscription.modify")
    def test_generic_stripe_error_returns_400_with_a_message(self, mock_modify, _key, owner_client, live_sub, endpoint):
        mock_modify.side_effect = self._boom()
        resp = owner_client.post(f"/api/subscriptions/{endpoint}/")
        assert resp.status_code == 400
        detail = resp.json()["detail"]
        assert detail, "a 400 with an empty detail is as useless to the user as the 500 was"
        # Stripe's raw diagnostic text must not be forwarded to the client.
        assert "upstream unreachable" not in detail

    @patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
    @patch("apps.subscriptions.services.stripe.SubscriptionSchedule.release")
    def test_generic_stripe_error_on_scheduled_change_returns_400(self, mock_release, _key, owner_client, household):
        plan = SubscriptionPlanFactory()
        HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id="sub_live",
            stripe_schedule_id="sub_sched_x",
            pending_plan=plan,
            status=HouseholdSubscription.Status.ACTIVE,
        )
        mock_release.side_effect = self._boom()
        resp = owner_client.post("/api/subscriptions/cancel-plan-change/")
        assert resp.status_code == 400
        assert resp.json()["detail"]

    # --- resource_missing → reconcile the local row ------------------------

    @patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
    @patch("apps.subscriptions.services.stripe.Subscription.modify")
    def test_cancel_reconciles_when_subscription_is_gone(self, mock_modify, _key, owner_client, live_sub):
        """The user's intent — stop being subscribed — is already true."""
        mock_modify.side_effect = self._missing()
        resp = owner_client.post("/api/subscriptions/cancel/")

        assert resp.status_code == 200
        live_sub.refresh_from_db()
        assert live_sub.status == HouseholdSubscription.Status.CANCELED
        assert live_sub.is_entitled is False, "a gone subscription must not keep paid access"
        assert live_sub.canceled_at is not None

    @patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
    @patch("apps.subscriptions.services.stripe.Subscription.modify")
    def test_cancel_when_gone_is_idempotent(self, mock_modify, _key, owner_client, live_sub):
        mock_modify.side_effect = self._missing()
        assert owner_client.post("/api/subscriptions/cancel/").status_code == 200
        assert owner_client.post("/api/subscriptions/cancel/").status_code == 200
        live_sub.refresh_from_db()
        assert live_sub.status == HouseholdSubscription.Status.CANCELED

    @patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
    @patch("apps.subscriptions.services.stripe.Subscription.modify")
    def test_resume_reconciles_but_still_reports_failure(self, mock_modify, _key, owner_client, live_sub):
        """Resume is the one action a missing subscription cannot satisfy.

        The row is still reconciled — the household really is not subscribed —
        but returning 200 would let the UI render "resumed" for a subscription
        that does not exist.
        """
        live_sub.cancel_at_period_end = True
        live_sub.save(update_fields=["cancel_at_period_end"])
        mock_modify.side_effect = self._missing()

        resp = owner_client.post("/api/subscriptions/resume/")

        assert resp.status_code == 400
        assert "no longer exists" in resp.json()["detail"]
        live_sub.refresh_from_db()
        assert live_sub.status == HouseholdSubscription.Status.CANCELED
        assert live_sub.is_entitled is False

    @patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
    @patch("apps.subscriptions.services.stripe.SubscriptionSchedule.release")
    def test_cancelling_a_scheduled_change_succeeds_when_the_schedule_is_gone(
        self, mock_release, _key, owner_client, household
    ):
        """Releasing an already-released schedule is the state the user wanted."""
        plan = SubscriptionPlanFactory()
        sub = HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id="sub_live",
            stripe_schedule_id="sub_sched_gone",
            pending_plan=plan,
            status=HouseholdSubscription.Status.ACTIVE,
        )
        mock_release.side_effect = self._missing()

        resp = owner_client.post("/api/subscriptions/cancel-plan-change/")

        assert resp.status_code == 200
        sub.refresh_from_db()
        assert sub.stripe_schedule_id == ""
        assert sub.pending_plan_id is None
        # The subscription itself is untouched — only the schedule was missing.
        assert sub.status == HouseholdSubscription.Status.ACTIVE

    @patch("apps.subscriptions.services._stripe_key_is_placeholder", return_value=False)
    @patch("apps.subscriptions.services.stripe.Subscription.modify")
    def test_cancel_clears_a_pending_change_when_the_subscription_is_gone(
        self, mock_modify, _key, owner_client, household
    ):
        plan = SubscriptionPlanFactory()
        sub = HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id="sub_gone",
            pending_plan=plan,
            status=HouseholdSubscription.Status.ACTIVE,
        )
        mock_modify.side_effect = self._missing()

        assert owner_client.post("/api/subscriptions/cancel/").status_code == 200
        sub.refresh_from_db()
        assert sub.pending_plan_id is None
        assert sub.pending_plan_effective_at is None


class TestCheckoutGuard:
    """PAYMENTS_SWEEP #1 — a live subscription blocks a second checkout."""

    @pytest.mark.parametrize(
        "blocking_status",
        [
            HouseholdSubscription.Status.TRIALING,
            HouseholdSubscription.Status.ACTIVE,
            HouseholdSubscription.Status.PAST_DUE,
        ],
    )
    def test_live_subscription_blocks_second_checkout(self, owner_client, household, blocking_status):
        plan = SubscriptionPlanFactory()
        HouseholdSubscription.objects.create(
            household=household,
            stripe_subscription_id="sub_live",
            status=blocking_status,
        )
        resp = owner_client.post("/api/subscriptions/checkout/", {"plan_id": str(plan.id)}, format="json")
        assert resp.status_code == 409
        assert resp.json()["code"] == "subscription_exists"

    @pytest.mark.parametrize(
        "open_status",
        [
            HouseholdSubscription.Status.NONE,
            HouseholdSubscription.Status.CANCELED,
            HouseholdSubscription.Status.INCOMPLETE_EXPIRED,
            HouseholdSubscription.Status.UNPAID,
        ],
    )
    @patch("apps.subscriptions.views.create_checkout_session")
    def test_non_live_statuses_can_check_out(self, mock_create, owner_client, household, open_status, settings):
        # R1 server-owned policy treats these as new (no started_at / no
        # SUBSCRIPTION_CREATED), so the consent checkout needs the fee price.
        settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_test"
        plan = SubscriptionPlanFactory()
        HouseholdSubscription.objects.create(household=household, status=open_status)
        mock_create.return_value = {"session_id": "cs_1", "url": "https://checkout.example/1"}
        resp = owner_client.post("/api/subscriptions/checkout/", {"plan_id": str(plan.id)}, format="json")
        assert resp.status_code == 200, resp.data
        mock_create.assert_called_once()

    @patch("apps.subscriptions.views.create_checkout_session")
    def test_no_subscription_row_can_check_out(self, mock_create, owner_client, household, settings):
        settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_test"
        plan = SubscriptionPlanFactory()
        mock_create.return_value = {"session_id": "cs_2", "url": "https://checkout.example/2"}
        resp = owner_client.post("/api/subscriptions/checkout/", {"plan_id": str(plan.id)}, format="json")
        assert resp.status_code == 200, resp.data


class TestTransactions:
    def test_lists_household_events(self, owner_client, household):
        from django.utils import timezone

        SubscriptionEvent.objects.create(
            household=household,
            type=SubscriptionEvent.Type.PAYMENT_SUCCEEDED,
            status=SubscriptionEvent.Status.PAID,
            description="Invoice INV-1",
            amount_cents=799,
            occurred_at=timezone.now(),
        )
        resp = owner_client.get("/api/subscriptions/transactions/")
        assert resp.status_code == 200
        assert len(resp.json()) == 1


class TestWebhookView:
    def test_get_method_not_allowed(self, api_client):
        assert api_client.get("/api/subscriptions/webhook/").status_code == 405

    @patch("apps.subscriptions.views.settings")
    def test_missing_secret_rejected(self, mock_settings, api_client):
        mock_settings.STRIPE_WEBHOOK_SECRET = ""
        resp = api_client.post("/api/subscriptions/webhook/", data="{}", content_type="application/json")
        assert resp.status_code == 400

    @patch("apps.subscriptions.views.handle_webhook_event")
    @patch("apps.subscriptions.views.stripe.Webhook.construct_event")
    @patch("apps.subscriptions.views.settings")
    def test_valid_signature_dispatches_handler(self, mock_settings, mock_construct, mock_handle, api_client):
        mock_settings.STRIPE_WEBHOOK_SECRET = "whsec_realish"
        mock_construct.return_value = {"id": "evt_1", "type": "invoice.paid", "data": {"object": {}}}
        resp = api_client.post(
            "/api/subscriptions/webhook/",
            data=json.dumps({"id": "evt_1"}),
            content_type="application/json",
            HTTP_STRIPE_SIGNATURE="t=1,v1=sig",
        )
        assert resp.status_code == 200
        mock_handle.assert_called_once()

    @patch("apps.subscriptions.views.stripe.Webhook.construct_event", side_effect=ValueError("bad"))
    @patch("apps.subscriptions.views.settings")
    def test_bad_payload_returns_400(self, mock_settings, _construct, api_client):
        mock_settings.STRIPE_WEBHOOK_SECRET = "whsec_realish"
        resp = api_client.post("/api/subscriptions/webhook/", data="not-json", content_type="application/json")
        assert resp.status_code == 400
