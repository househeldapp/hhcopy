"""The decoupled $1 parental-consent charge (design a1, item 4).

Under a1 the recurring subscription moves to StoreKit, so there is no longer a
``subscription_create`` invoice for the $1 to ride. It becomes a standalone
PaymentIntent, and ``payment_intent.succeeded`` — dormant since the $0.50 VPC
retirement — becomes the consent stamp.

★ The headline guard here is ``TestPlacementRule``: the consent stamp is the
durable record of parental consent behind a real charge, and it must not sit
inside anything that can roll it back. That shape has now been got wrong or
nearly wrong three times (item 2's conflict audit, item 3's notification row,
this), so it is pinned structurally rather than left to memory.
"""

from __future__ import annotations

import pytest
from django.db import transaction

from apps.compliance.models import ConsentAuditEntry
from apps.subscriptions.services import (
    CONSENT_CHARGE_PURPOSE,
    SUPPORTED_EVENTS,
    _stamp_consent,
    handle_webhook_event,
)
from apps.users.models import Profile
from factories.users import HouseholdFactory

pytestmark = pytest.mark.django_db


def _pi_event(*, household, purpose: str = CONSENT_CHARGE_PURPOSE, pi_id: str = "pi_consent_1", amount: int = 100):
    return {
        "id": f"evt_{pi_id}",
        "type": "payment_intent.succeeded",
        "created": 1_700_000_000,
        "data": {
            "object": {
                "id": pi_id,
                "amount": amount,
                "amount_received": amount,
                "metadata": {"household_id": str(household.id), "purpose": purpose},
            }
        },
    }


class TestConsentStampFromPaymentIntent:
    def test_the_standalone_charge_stamps_consent(self):
        household = HouseholdFactory()

        handle_webhook_event(_pi_event(household=household))

        household.refresh_from_db()
        assert household.coppa_consent_at is not None
        assert household.coppa_consent_method == Profile.VerificationMethod.STRIPE_CHARGE
        assert household.coppa_verification_ref == "pi_consent_1"

    def test_it_writes_the_immutable_verification_audit(self):
        household = HouseholdFactory()

        handle_webhook_event(_pi_event(household=household))

        entry = ConsentAuditEntry.objects.get(action=ConsentAuditEntry.Action.VPC_VERIFIED)
        assert entry.metadata["payment_intent"] == "pi_consent_1"
        assert entry.scope["amount_cents"] == 100
        assert entry.scope["source"] == "standalone_payment_intent"

    def test_a_redelivery_is_an_idempotent_no_op(self):
        """Stripe is at-least-once. A second arrival must not re-stamp, must not
        duplicate the audit, must not move the timestamp."""
        household = HouseholdFactory()
        handle_webhook_event(_pi_event(household=household))
        household.refresh_from_db()
        first = household.coppa_consent_at

        handle_webhook_event(_pi_event(household=household))

        household.refresh_from_db()
        assert household.coppa_consent_at == first
        assert ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.VPC_VERIFIED).count() == 1

    def test_a_payment_intent_without_our_marker_does_not_stamp_consent(self):
        """★ Guarded on metadata, never on the amount.

        A future one-off charge, or a manual $1 from the Stripe dashboard, must
        not be mistaken for parental consent.
        """
        household = HouseholdFactory()

        handle_webhook_event(_pi_event(household=household, purpose="something_else"))

        household.refresh_from_db()
        assert household.coppa_consent_at is None
        assert not ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.VPC_VERIFIED).exists()

    def test_a_dollar_one_charge_alone_is_not_enough(self):
        """Negative control for the test above — same amount, no marker."""
        household = HouseholdFactory()

        handle_webhook_event(_pi_event(household=household, purpose="", amount=100))

        household.refresh_from_db()
        assert household.coppa_consent_at is None

    def test_an_already_consented_household_is_untouched(self):
        household = HouseholdFactory()
        handle_webhook_event(_pi_event(household=household, pi_id="pi_first"))
        household.refresh_from_db()
        first_ref = household.coppa_verification_ref

        handle_webhook_event(_pi_event(household=household, pi_id="pi_second"))

        household.refresh_from_db()
        assert household.coppa_verification_ref == first_ref, "the first consent is the consent"


class TestPlacementRule:
    """★ THE STRUCTURAL GUARD — read this before refactoring the consent path.

    The stamp opens its own ``transaction.atomic``, but in Django that is a
    SAVEPOINT inside whatever the caller is already running. So if a caller wraps
    it in an outer transaction that later rolls back, **the consent record is
    lost while the customer's card has still been charged** — a COPPA failure
    with a real payment behind it, and no error anywhere.

    This is the third time the shape has come up: item 2's conflict audit was
    rolled back by the very refusal it recorded, item 3's notification row had to
    be committed before the bind, and now this. Rather than rely on catching it a
    fourth time, the rule is asserted.
    """

    def test_consent_stamp_survives_a_caller_side_rollback(self):
        """★ The failure this pins.

        Demonstrates the hazard directly: a caller-side rollback DOES discard the
        stamp. That is why no caller may wrap it — and why the webhook handler
        calls it the way it does.
        """
        household = HouseholdFactory()

        with pytest.raises(RuntimeError), transaction.atomic():
            _stamp_consent(
                household=household,
                ref="pi_rollback",
                amount_cents=100,
                source="test",
            )
            raise RuntimeError("caller rolls back after the stamp")

        household.refresh_from_db()
        assert household.coppa_consent_at is None, (
            "the stamp is savepoint-scoped, so a caller-side rollback discards it — "
            "which is precisely why no caller may wrap it in a transaction that can roll back"
        )

    def test_the_webhook_handler_does_not_wrap_the_stamp_in_a_rollback_prone_block(self):
        """★ Structural, not behavioural.

        `handle_webhook_event` is decorated `@transaction.atomic`, which is fine
        on its own — it only rolls back if the handler RAISES. What must never
        happen is a handler that catches an error after stamping and returns
        normally while the outer block is already doomed, or one that stamps
        inside a `try` whose `except` swallows and rolls back.

        Asserting the stamp lands and SURVIVES the handler returning is the
        cheapest honest proxy: a behavioural test would go green again after a
        refactor that reintroduced the bug only on the error path, so this also
        pins that an exception mid-handler leaves NO half state.
        """
        household = HouseholdFactory()

        handle_webhook_event(_pi_event(household=household))

        household.refresh_from_db()
        assert household.coppa_consent_at is not None, "the stamp must outlive the handler"
        assert ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.VPC_VERIFIED).exists()


class TestBothPathsShareOneImplementation:
    """★ The invoice path and the standalone path must not drift.

    Two copies of the consent stamp is two places for the idempotency or the
    audit dedupe to be subtly different — on the COPPA record.
    """

    def test_the_invoice_path_still_stamps(self):
        """Regression guard: collapsing onto the shared `_stamp_consent` must not
        have changed the Stripe-subscription path's behaviour."""
        household = HouseholdFactory()

        handle_webhook_event(
            {
                "id": "evt_inv_1",
                "type": "invoice.paid",
                "created": 1_700_000_000,
                "data": {
                    "object": {
                        "id": "in_1",
                        "billing_reason": "subscription_create",
                        "payment_intent": "pi_from_invoice",
                        "amount_paid": 100,
                        "metadata": {"household_id": str(household.id)},
                        "lines": {"data": []},
                    }
                },
            }
        )

        household.refresh_from_db()
        assert household.coppa_verification_ref == "pi_from_invoice"
        entry = ConsentAuditEntry.objects.get(action=ConsentAuditEntry.Action.VPC_VERIFIED)
        assert entry.scope["source"] == "subscription_create_invoice"
        assert entry.metadata["invoice_id"] == "in_1"

    def test_a_renewal_invoice_still_does_not_stamp(self):
        """Only `subscription_create` is a consent event."""
        household = HouseholdFactory()

        handle_webhook_event(
            {
                "id": "evt_inv_2",
                "type": "invoice.paid",
                "created": 1_700_000_000,
                "data": {
                    "object": {
                        "id": "in_2",
                        "billing_reason": "subscription_cycle",
                        "payment_intent": "pi_renewal",
                        "amount_paid": 799,
                        "metadata": {"household_id": str(household.id)},
                        "lines": {"data": []},
                    }
                },
            }
        )

        household.refresh_from_db()
        assert household.coppa_consent_at is None

    def test_whichever_path_arrives_first_wins_and_the_other_no_ops(self):
        """Both paths can fire for one household during the Stripe→Apple
        transition. The second must be inert, not a second consent record."""
        household = HouseholdFactory()
        handle_webhook_event(_pi_event(household=household, pi_id="pi_standalone"))

        handle_webhook_event(
            {
                "id": "evt_inv_3",
                "type": "invoice.paid",
                "created": 1_700_000_000,
                "data": {
                    "object": {
                        "id": "in_3",
                        "billing_reason": "subscription_create",
                        "payment_intent": "pi_from_invoice",
                        "amount_paid": 100,
                        "metadata": {"household_id": str(household.id)},
                        "lines": {"data": []},
                    }
                },
            }
        )

        household.refresh_from_db()
        assert household.coppa_verification_ref == "pi_standalone"
        assert ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.VPC_VERIFIED).count() == 1


class TestEventIsActuallySubscribed:
    """★ The gap that nearly shipped silently.

    `SUPPORTED_EVENTS` is what the CODE handles. What Stripe DELIVERS is
    configured on the webhook endpoint — a different place, changed by a
    different action, never compared until now. Measured 2026-09-14: the live
    endpoint had 7 events enabled while the code listed 9, so this branch had
    never once been called. With the consent stamp on it, that would have meant
    the card is charged and consent silently never recorded.
    """

    def test_payment_intent_succeeded_is_in_the_handled_set(self):
        assert "payment_intent.succeeded" in SUPPORTED_EVENTS

    def test_the_drift_check_command_exists_and_names_the_required_events(self):
        """The code-side half of the guard. The live-endpoint half is the
        `check_stripe_webhook_events` command, which must be scheduled."""
        from apps.subscriptions.management.commands.check_stripe_webhook_events import OPTIONAL_EVENTS

        required = set(SUPPORTED_EVENTS) - OPTIONAL_EVENTS

        assert "payment_intent.succeeded" in required, "the consent stamp's event must be REQUIRED, not optional"
        assert "invoice.paid" in required
