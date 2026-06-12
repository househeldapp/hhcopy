"""Critical-path tests for the Stripe webhook handler.

Covers handle_webhook_event end to end: household resolution, every
supported event type, idempotency, and the trial_will_end + invoice.paid
EMAIL paths (regression armor for the Django-5 `timezone.utc` P0 fixed in
PR #207 — these assert the handler does not raise and the email lands).

No real Stripe calls: events are constructed as plain dicts matching the
Stripe payload shape. Expo push is patched out to avoid network.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from django.core import mail

from apps.subscriptions.models import HouseholdSubscription, SubscriptionEvent
from apps.subscriptions.services import handle_webhook_event
from factories import (
    HouseholdFactory,
    HouseholdSubscriptionFactory,
    ProfileFactory,
    SubscriptionPlanFactory,
)

pytestmark = pytest.mark.django_db


def make_event(event_type, obj, *, event_id="evt_test_1", created=1_700_000_000):
    return {"id": event_id, "type": event_type, "created": created, "data": {"object": obj}}


# ---------------------------------------------------------------------------
# Household resolution
# ---------------------------------------------------------------------------


class TestHouseholdResolution:
    def test_resolves_via_metadata_household_id(self):
        household = HouseholdFactory()
        event = make_event(
            "checkout.session.completed",
            {"metadata": {"household_id": str(household.id)}, "amount_total": 799},
        )
        handle_webhook_event(event)
        assert SubscriptionEvent.objects.filter(household=household).count() == 1

    def test_resolves_via_stripe_customer_id(self):
        sub = HouseholdSubscriptionFactory()
        sub.stripe_customer_id = "cus_resolve_me"
        sub.save(update_fields=["stripe_customer_id"])
        event = make_event(
            "checkout.session.completed",
            {"customer": "cus_resolve_me", "amount_total": 0},
        )
        handle_webhook_event(event)
        assert SubscriptionEvent.objects.filter(household=sub.household).count() == 1

    def test_unresolvable_household_is_a_noop(self):
        event = make_event(
            "checkout.session.completed",
            {"customer": "cus_nonexistent", "amount_total": 0},
        )
        handle_webhook_event(event)
        assert SubscriptionEvent.objects.count() == 0


# ---------------------------------------------------------------------------
# Subscription lifecycle
# ---------------------------------------------------------------------------


class TestSubscriptionLifecycle:
    def test_created_sets_status_and_logs(self):
        household = HouseholdFactory()
        plan = SubscriptionPlanFactory()
        event = make_event(
            "customer.subscription.created",
            {
                "id": "sub_123",
                "customer": "cus_123",
                "status": "trialing",
                "metadata": {"household_id": str(household.id)},
                "items": {"data": [{"price": {"id": plan.stripe_price_id}}]},
            },
        )
        handle_webhook_event(event)
        sub = HouseholdSubscription.objects.get(household=household)
        assert sub.status == HouseholdSubscription.Status.TRIALING
        assert sub.plan == plan
        assert sub.stripe_subscription_id == "sub_123"
        assert SubscriptionEvent.objects.filter(
            household=household, type=SubscriptionEvent.Type.SUBSCRIPTION_CREATED
        ).exists()

    def test_updated_transitions_to_active(self):
        household = HouseholdFactory()
        event = make_event(
            "customer.subscription.updated",
            {
                "id": "sub_123",
                "customer": "cus_123",
                "status": "active",
                "metadata": {"household_id": str(household.id)},
            },
        )
        handle_webhook_event(event)
        sub = HouseholdSubscription.objects.get(household=household)
        assert sub.status == HouseholdSubscription.Status.ACTIVE

    @patch("apps.subscriptions.services.sentry_sdk.capture_message")
    def test_overwrite_of_live_subscription_id_fires_tripwire(self, mock_capture):
        # PAYMENTS_SWEEP #1 belt-and-braces: an event for a different
        # subscription id while the mirror is still live must be reported
        # loudly — the displaced subscription may still be billing.
        sub = HouseholdSubscriptionFactory(active=True)
        sub.stripe_subscription_id = "sub_old"
        sub.save(update_fields=["stripe_subscription_id"])
        event = make_event(
            "customer.subscription.updated",
            {
                "id": "sub_new",
                "status": "trialing",
                "metadata": {"household_id": str(sub.household.id)},
            },
        )
        handle_webhook_event(event)
        mock_capture.assert_called_once()
        assert "sub_old" in mock_capture.call_args.args[0]
        # State is still applied — Stripe remains the mirror's source of truth.
        sub.refresh_from_db()
        assert sub.stripe_subscription_id == "sub_new"
        assert sub.status == HouseholdSubscription.Status.TRIALING

    @patch("apps.subscriptions.services.sentry_sdk.capture_message")
    def test_same_subscription_id_update_does_not_fire_tripwire(self, mock_capture):
        sub = HouseholdSubscriptionFactory(active=True)
        sub.stripe_subscription_id = "sub_same"
        sub.save(update_fields=["stripe_subscription_id"])
        event = make_event(
            "customer.subscription.updated",
            {
                "id": "sub_same",
                "status": "active",
                "metadata": {"household_id": str(sub.household.id)},
            },
        )
        handle_webhook_event(event)
        mock_capture.assert_not_called()

    def test_deleted_marks_canceled(self):
        sub = HouseholdSubscriptionFactory(active=True)
        event = make_event(
            "customer.subscription.deleted",
            {"metadata": {"household_id": str(sub.household.id)}},
        )
        handle_webhook_event(event)
        sub.refresh_from_db()
        assert sub.status == HouseholdSubscription.Status.CANCELED
        assert sub.cancel_at_period_end is False


# ---------------------------------------------------------------------------
# Idempotency
# ---------------------------------------------------------------------------


class TestIdempotency:
    def test_duplicate_event_id_does_not_double_log(self):
        household = HouseholdFactory()
        event = make_event(
            "checkout.session.completed",
            {"metadata": {"household_id": str(household.id)}, "amount_total": 100},
            event_id="evt_dupe",
        )
        handle_webhook_event(event)
        handle_webhook_event(event)
        assert SubscriptionEvent.objects.filter(stripe_event_id="evt_dupe").count() == 1


# ---------------------------------------------------------------------------
# trial_will_end — regression armor for the timezone.utc P0 (#207)
# ---------------------------------------------------------------------------


class TestTrialWillEndWebhook:
    @patch("apps.notifications.services.send_expo_push")
    def test_logs_event_and_emails_owner_without_raising(self, _push, django_capture_on_commit_callbacks):
        household = HouseholdFactory()
        ProfileFactory(household=household, admin=True)  # so notify_admins fans out
        event = make_event(
            "customer.subscription.trial_will_end",
            {
                "id": "sub_trial",
                "metadata": {"household_id": str(household.id)},
                "trial_end": 1_700_600_000,
            },
        )
        # Must not raise (the P0 was an AttributeError on django timezone.utc).
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event)

        assert SubscriptionEvent.objects.filter(household=household, type=SubscriptionEvent.Type.TRIAL_ENDING).exists()
        # Email to the household owner.
        assert len(mail.outbox) == 1
        assert household.owner.email in mail.outbox[0].to

    @patch("apps.notifications.services.send_expo_push")
    def test_redelivery_sends_exactly_one_email(self, _push, django_capture_on_commit_callbacks):
        # PAYMENTS_SWEEP #3: a Stripe redelivery of the same event id must
        # not re-send the trial-ending email (push already dedupes itself).
        household = HouseholdFactory()
        ProfileFactory(household=household, admin=True)
        event = make_event(
            "customer.subscription.trial_will_end",
            {
                "id": "sub_trial",
                "metadata": {"household_id": str(household.id)},
                "trial_end": 1_700_600_000,
            },
            event_id="evt_trial_redelivered",
        )
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event)
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event)

        assert SubscriptionEvent.objects.filter(stripe_event_id="evt_trial_redelivered").count() == 1
        assert len(mail.outbox) == 1


# ---------------------------------------------------------------------------
# invoice.paid — receipt email (also P0 regression armor)
# ---------------------------------------------------------------------------


class TestInvoicePaidWebhook:
    def test_logs_payment_and_emails_receipt_without_raising(self, django_capture_on_commit_callbacks):
        household = HouseholdFactory()
        event = make_event(
            "invoice.paid",
            {
                "id": "in_123",
                "metadata": {"household_id": str(household.id)},
                "amount_paid": 799,
                "number": "INV-001",
                "status_transitions": {"paid_at": 1_700_500_000},
            },
        )
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event)
        assert SubscriptionEvent.objects.filter(
            household=household, type=SubscriptionEvent.Type.PAYMENT_SUCCEEDED
        ).exists()
        assert len(mail.outbox) == 1
        assert household.owner.email in mail.outbox[0].to

    def test_redelivery_sends_exactly_one_receipt(self, django_capture_on_commit_callbacks):
        # PAYMENTS_SWEEP #3: the known duplicate-receipt-on-redelivery bug —
        # _log_event deduped the ledger row but the email fired regardless.
        household = HouseholdFactory()
        event = make_event(
            "invoice.paid",
            {
                "id": "in_redeliver",
                "metadata": {"household_id": str(household.id)},
                "amount_paid": 799,
            },
            event_id="evt_receipt_redelivered",
        )
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event)
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event)

        assert SubscriptionEvent.objects.filter(stripe_event_id="evt_receipt_redelivered").count() == 1
        assert len(mail.outbox) == 1

    def test_no_email_when_owner_has_no_email(self, django_capture_on_commit_callbacks):
        # Defensive: blank owner email → no send, no crash.
        household = HouseholdFactory()
        household.owner.email = ""
        household.owner.save(update_fields=["email"])
        event = make_event(
            "invoice.paid",
            {
                "id": "in_124",
                "metadata": {"household_id": str(household.id)},
                "amount_paid": 799,
            },
            event_id="evt_no_email",
        )
        with django_capture_on_commit_callbacks(execute=True):
            handle_webhook_event(event)
        assert len(mail.outbox) == 0


# ---------------------------------------------------------------------------
# payment_failed / charge.refunded / unsupported
# ---------------------------------------------------------------------------


class TestOtherWebhooks:
    def test_payment_failed_logs(self):
        household = HouseholdFactory()
        event = make_event(
            "invoice.payment_failed",
            {
                "id": "in_fail",
                "metadata": {"household_id": str(household.id)},
                "amount_due": 799,
            },
        )
        handle_webhook_event(event)
        assert SubscriptionEvent.objects.filter(
            household=household, type=SubscriptionEvent.Type.PAYMENT_FAILED
        ).exists()

    def test_charge_refunded_logs(self):
        household = HouseholdFactory()
        event = make_event(
            "charge.refunded",
            {"metadata": {"household_id": str(household.id)}, "amount_refunded": 799},
        )
        handle_webhook_event(event)
        assert SubscriptionEvent.objects.filter(household=household, type=SubscriptionEvent.Type.REFUNDED).exists()

    def test_unsupported_event_is_noop(self):
        household = HouseholdFactory()
        event = make_event(
            "customer.updated",  # not in SUPPORTED_EVENTS
            {"metadata": {"household_id": str(household.id)}},
        )
        handle_webhook_event(event)
        assert SubscriptionEvent.objects.count() == 0
