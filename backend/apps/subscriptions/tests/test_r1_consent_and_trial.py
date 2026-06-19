"""R1 — webhook consent stamping (idempotent) + server-owned trial policy + promo.

The $1 `invoice.paid` (billing_reason=subscription_create) is the consent writer:
it stamps the household + writes audit, idempotently. The checkout view ignores
client trial params and disables promo codes on the consent checkout.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from apps.compliance.models import ConsentAuditEntry
from apps.subscriptions.models import HouseholdSubscription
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
