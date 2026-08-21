"""R1 — webhook consent stamping (idempotent) + server-owned trial policy + promo.

The $1 `invoice.paid` (billing_reason=subscription_create) is the consent writer:
it stamps the household + writes audit, idempotently. The checkout view ignores
client trial params and disables promo codes on the consent checkout.
"""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest
from rest_framework.test import APIClient

from apps.compliance.models import ConsentAuditEntry
from apps.subscriptions.models import HouseholdSubscription, SubscriptionPlan
from apps.subscriptions.services import handle_webhook_event
from factories import HouseholdFactory, HouseholdSubscriptionFactory, SubscriptionPlanFactory

pytestmark = pytest.mark.django_db

CHECKOUT_URL = "/api/subscriptions/checkout/"


def _invoice_paid_event(household, *, event_id="evt_inv_1", pi="pi_consent_123", billing_reason="subscription_create"):
    return {
        "id": event_id,
        "type": "invoice.paid",
        "created": 1_700_000_000,
        "data": {
            "object": {
                "id": "in_123",
                "customer": "cus_x",
                "metadata": {"household_id": str(household.id)},
                "billing_reason": billing_reason,
                "payment_intent": pi,
                "amount_paid": 100,
            }
        },
    }


class TestWebhookConsentStamp:
    @patch("apps.subscriptions.services._email_payment_receipt")
    def test_stamps_consent_and_audit_on_subscription_create_invoice(self, _email):
        hh = HouseholdFactory()
        handle_webhook_event(_invoice_paid_event(hh))
        hh.refresh_from_db()
        assert hh.coppa_consent_at is not None
        assert hh.coppa_verification_ref == "pi_consent_123"
        assert ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.VPC_VERIFIED).count() == 1

    @patch("apps.subscriptions.services._email_payment_receipt")
    def test_idempotent_on_webhook_retry_same_event(self, _email):
        hh = HouseholdFactory()
        evt = _invoice_paid_event(hh)
        handle_webhook_event(evt)
        handle_webhook_event(evt)  # Stripe redelivery, same event id
        hh.refresh_from_db()
        assert ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.VPC_VERIFIED).count() == 1

    @patch("apps.subscriptions.services._email_payment_receipt")
    def test_idempotent_on_second_arrival_different_event(self, _email):
        # A second invoice.paid for the same household (e.g. direct-confirm
        # landing after the webhook) must not re-stamp or duplicate the audit.
        hh = HouseholdFactory()
        handle_webhook_event(_invoice_paid_event(hh, event_id="evt_a", pi="pi_consent_123"))
        hh.refresh_from_db()
        stamped_at = hh.coppa_consent_at
        handle_webhook_event(_invoice_paid_event(hh, event_id="evt_b", pi="pi_other_456"))
        hh.refresh_from_db()
        assert hh.coppa_consent_at == stamped_at  # not re-stamped
        assert hh.coppa_verification_ref == "pi_consent_123"  # original ref kept
        assert ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.VPC_VERIFIED).count() == 1

    @patch("apps.subscriptions.services._email_payment_receipt")
    def test_renewal_invoice_does_not_stamp(self, _email):
        # subscription_cycle (renewal) invoices carry no consent — must not stamp.
        hh = HouseholdFactory()
        handle_webhook_event(_invoice_paid_event(hh, billing_reason="subscription_cycle"))
        hh.refresh_from_db()
        assert hh.coppa_consent_at is None
        assert ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.VPC_VERIFIED).count() == 0


class TestServerOwnedTrialPolicy:
    def _client(self, household):
        c = APIClient()
        c.force_authenticate(user=household.owner)
        return c

    def _plan(self):
        return SubscriptionPlanFactory(stripe_price_id="price_recurring", is_active=True)

    @patch("apps.subscriptions.views.create_checkout_session")
    def test_never_subscribed_gets_trial_and_fee_ignoring_client(self, mock_ckout, settings):
        settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_test"
        mock_ckout.return_value = {"session_id": "cs", "url": "https://x"}
        hh = HouseholdFactory()
        plan = self._plan()
        # Client tries to skip the fee + trial; server must override.
        self._client(hh).post(
            CHECKOUT_URL,
            {"plan_id": str(plan.id), "trial_days": 0, "with_trial_fee": False},
            format="json",
        )
        _, kwargs = mock_ckout.call_args
        assert kwargs["trial_days"] == 7
        assert kwargs["trial_fee_price_id"] == "price_trial_fee_test"
        assert kwargs["allow_promotion_codes"] is False  # promo disabled on consent checkout

    @patch("apps.subscriptions.views.create_checkout_session")
    def test_previously_subscribed_gets_no_trial_no_fee(self, mock_ckout, settings):
        settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_test"
        mock_ckout.return_value = {"session_id": "cs", "url": "https://x"}
        # Canceled prior subscription (started_at set) → repeat: no trial/fee.
        sub = HouseholdSubscriptionFactory(status=HouseholdSubscription.Status.CANCELED)
        from django.utils import timezone

        sub.started_at = timezone.now()
        sub.save(update_fields=["started_at"])
        plan = self._plan()
        self._client(sub.household).post(
            CHECKOUT_URL,
            {"plan_id": str(plan.id), "trial_days": 7, "with_trial_fee": True},
            format="json",
        )
        _, kwargs = mock_ckout.call_args
        assert not kwargs["trial_days"]
        assert kwargs["trial_fee_price_id"] is None


class TestAnnualConsentCheckout:
    """★ The annual plan gets the IDENTICAL $1 + 7-day consent checkout.

    The signup payment screen can now select annual (XP_EFFORT_DECOUPLE_RECON
    §7), and that plan has never been bought through the consent funnel before.
    The claim being verified is that no server change was needed: `is_new` is
    household-scoped and never reads `plan.interval`, and
    `create_checkout_session` appends the one-time fee to whatever recurring
    price it is handed.

    These assert at the Stripe SDK boundary, not at the service boundary, so a
    session that carried only ONE of the two line items would fail here — that
    is the specific failure the recon flagged as unverified.
    """

    # A test-shaped key: long enough and sk_test_-prefixed, so it clears
    # services._stripe_key_is_placeholder() without being a real credential.
    STRIPE_KEY = "sk_test_51TXMhwFakeKeyForUnitTestsOnly_PLACEHOLDER1234"

    def _client(self, household):
        c = APIClient()
        c.force_authenticate(user=household.owner)
        return c

    def _post(self, household, plan):
        return self._client(household).post(
            CHECKOUT_URL,
            {
                "plan_id": str(plan.id),
                "success_url": "https://www.househeld.app/payment-return?flow=setup&status=success",
                "cancel_url": "https://www.househeld.app/payment-return?flow=setup&status=cancel",
            },
            format="json",
        )

    @pytest.fixture
    def stripe_env(self, settings):
        settings.STRIPE_SECRET_KEY = self.STRIPE_KEY
        settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_100"
        return settings

    @patch("apps.subscriptions.services.stripe.checkout.Session.create")
    @patch("apps.subscriptions.services.stripe.Customer.create")
    def test_annual_session_carries_both_the_annual_price_and_the_1_fee(self, mock_customer, mock_session, stripe_env):
        mock_customer.return_value = MagicMock(id="cus_annual")
        mock_session.return_value = MagicMock(id="cs_annual", url="https://checkout.example/annual")
        hh = HouseholdFactory()
        annual = SubscriptionPlanFactory(
            name="Annual",
            interval=SubscriptionPlan.Interval.YEARLY,
            amount_cents=3999,
            stripe_price_id="price_annual_3999",
            is_active=True,
        )

        resp = self._post(hh, annual)
        assert resp.status_code == 200

        kwargs = mock_session.call_args.kwargs
        price_ids = [item["price"] for item in kwargs["line_items"]]
        # ★ BOTH, not one or the other.
        assert len(price_ids) == 2
        assert "price_annual_3999" in price_ids
        assert "price_trial_fee_100" in price_ids
        # The 7-day trial applies to the recurring item; the $1 bills immediately.
        assert kwargs["subscription_data"]["trial_period_days"] == 7
        # Promo codes stay off — a 100%-off code would zero the $1 and void the
        # monetary transaction the COPPA consent record depends on.
        assert kwargs["allow_promotion_codes"] is False
        assert kwargs["mode"] == "subscription"

    @patch("apps.subscriptions.services.stripe.checkout.Session.create")
    @patch("apps.subscriptions.services.stripe.Customer.create")
    def test_annual_and_monthly_consent_checkouts_differ_only_in_the_recurring_price(
        self, mock_customer, mock_session, stripe_env
    ):
        """The parity assertion: same fee, same trial, same promo policy."""
        # stripe_customer_id is UNIQUE on household_subscriptions, so the two
        # households in this test need distinct customer ids.
        mock_customer.side_effect = [MagicMock(id="cus_parity_m"), MagicMock(id="cus_parity_y")]
        mock_session.return_value = MagicMock(id="cs", url="https://checkout.example/x")
        monthly = SubscriptionPlanFactory(
            name="Monthly",
            interval=SubscriptionPlan.Interval.MONTHLY,
            amount_cents=799,
            stripe_price_id="price_monthly_799",
            is_active=True,
        )
        annual = SubscriptionPlanFactory(
            name="Annual",
            interval=SubscriptionPlan.Interval.YEARLY,
            amount_cents=3999,
            stripe_price_id="price_annual_3999",
            is_active=True,
        )

        # Separate households: each must be never-subscribed to get the consent
        # checkout at all, and HouseholdSubscription is OneToOne.
        self._post(HouseholdFactory(), monthly)
        monthly_kwargs = mock_session.call_args.kwargs
        self._post(HouseholdFactory(), annual)
        annual_kwargs = mock_session.call_args.kwargs

        def fee_items(kwargs):
            return [i for i in kwargs["line_items"] if i["price"] == "price_trial_fee_100"]

        assert (
            fee_items(monthly_kwargs) == fee_items(annual_kwargs) == [{"price": "price_trial_fee_100", "quantity": 1}]
        )
        assert (
            monthly_kwargs["subscription_data"]["trial_period_days"]
            == annual_kwargs["subscription_data"]["trial_period_days"]
            == 7
        )
        assert monthly_kwargs["allow_promotion_codes"] is annual_kwargs["allow_promotion_codes"] is False
        # The only difference: which recurring price rides along.
        assert monthly_kwargs["line_items"][0]["price"] == "price_monthly_799"
        assert annual_kwargs["line_items"][0]["price"] == "price_annual_3999"
