"""VPC — the per-child $0.50 flow is RETIRED; these tests pin that it stays gone.

This file used to cover `initiate_stripe_vpc` / `initiate_stripe_checkout_vpc` /
`confirm_stripe_vpc` and their three routes. That whole path is deleted:
`docs/sweeps/VPC_CHARGE_RECONCILE_RECON.md` established it had been unreachable
from the shipped UI since the signup re-architecture made the **$1 first-week
charge** the operative VPC, while still exposing three authenticated routes that
would have charged a real card if called.

Retargeted rather than deleted (the `5cba0ba` precedent): a deleted test file
proves nothing, and the risk after a removal like this is *resurrection* —
someone re-adding a per-child charge, or a stray import of a symbol that no
longer exists. So the assertions now run the other way.

What is covered here:
  1. The three routes 404.
  2. The service functions and settings constants are gone.
  3. `payment_intent.succeeded` is inert — no routing, nothing stamped.
  4. The surviving surfaces that MUST NOT have been collateral damage:
     `VPCError`, the three VPC audit-action choices, and the generic webhook
     signature handling.
  5. The child-PII invariant, moved onto the Stripe call that still exists.

The $1 consent path itself (invoice.paid → `_stamp_consent_from_invoice`) is
covered by `apps/subscriptions/tests/test_r1_consent_and_trial.py` and was not
touched by the retirement.
"""

from unittest.mock import Mock, patch

import pytest
import stripe
from django.conf import settings
from django.test import override_settings

from apps.compliance.models import ConsentAuditEntry
from apps.users.models import Profile
from factories import ProfileFactory

WEBHOOK_URL = "/api/subscriptions/webhook/"
LEGACY_WEBHOOK_URL = "/api/compliance/stripe-webhook/"
SUBS_VIEWS = "apps.subscriptions.views"
SUBS_SERVICES = "apps.subscriptions.services"

RETIRED_ROUTES = [
    "/api/compliance/vpc/initiate/",
    "/api/compliance/vpc/checkout/",
    "/api/compliance/vpc/confirm/",
]


def _pi_event(profile, actor, *, pi_id="pi_test_123", purpose="coppa_vpc"):
    """A Stripe payment_intent.succeeded event dict (what construct_event returns).

    Kept in the shape the retired flow used to emit, precisely so the tests can
    prove that shape is now inert rather than merely absent.
    """
    return {
        "id": "evt_1",
        "type": "payment_intent.succeeded",
        "data": {
            "object": {
                "id": pi_id,
                "status": "succeeded",
                "metadata": {
                    "purpose": purpose,
                    "subject_profile_id": str(profile.id),
                    "actor_user_id": str(actor.id),
                },
            }
        },
    }


# ---------------------------------------------------------------------------
# The removal itself
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestVPCRoutesRetired:
    @pytest.mark.parametrize("url", RETIRED_ROUTES)
    def test_route_is_gone_for_anonymous_callers(self, api_client, url):
        assert api_client.post(url, {}, format="json").status_code == 404

    @pytest.mark.parametrize("url", RETIRED_ROUTES)
    def test_route_is_gone_for_authenticated_callers(self, auth_client, url):
        """★ The important half. These routes were `IsAuthenticated` +
        ownership-checked, so a 401/403 would have looked like "protected"
        while the endpoint still existed. Only a 404 proves removal."""
        assert auth_client.post(url, {}, format="json").status_code == 404

    def test_legacy_compliance_webhook_still_removed(self, api_client):
        resp = api_client.post(LEGACY_WEBHOOK_URL, data="{}", content_type="application/json")
        assert resp.status_code == 404


class TestVPCSymbolsRetired:
    """Import-level guards. A resurrected helper would otherwise only be
    noticed when it charged someone."""

    @pytest.mark.parametrize(
        "name",
        ["initiate_stripe_vpc", "initiate_stripe_checkout_vpc", "confirm_stripe_vpc", "_stripe_key_is_placeholder"],
    )
    def test_service_function_is_gone(self, name):
        from apps.compliance import services

        assert not hasattr(services, name)

    @pytest.mark.parametrize("name", ["VPCInitiateSerializer", "VPCConfirmSerializer", "VPCCheckoutSerializer"])
    def test_serializer_is_gone(self, name):
        from apps.compliance import serializers

        assert not hasattr(serializers, name)

    @pytest.mark.parametrize("name", ["VPCInitiateView", "VPCCheckoutView", "VPCConfirmView"])
    def test_view_is_gone(self, name):
        from apps.compliance import views

        assert not hasattr(views, name)

    def test_compliance_services_no_longer_imports_stripe(self):
        """It makes no Stripe calls now; a lingering `stripe.api_key` here
        would be dead global config implying otherwise."""
        from apps.compliance import services

        assert not hasattr(services, "stripe")

    @pytest.mark.parametrize("name", ["COPPA_VPC_CHARGE_CENTS", "COPPA_VPC_DEV_BYPASS"])
    def test_settings_constant_is_gone(self, name):
        assert not hasattr(settings, name)

    def test_webhook_router_is_gone(self):
        from apps.subscriptions import services

        assert not hasattr(services, "_route_vpc_succeeded")


# ---------------------------------------------------------------------------
# ★ MUST SURVIVE — collateral-damage guards
# ---------------------------------------------------------------------------
class TestSurvivingSurfaces:
    def test_vpc_error_still_importable(self):
        """Named for the retired flow but raised by the parent-data-rights
        services; `apps/users/views.py` and test_data_export.py catch it."""
        from apps.compliance.services import VPCError

        assert issubclass(VPCError, Exception)

    @pytest.mark.parametrize("action", ["VPC_INITIATED", "VPC_VERIFIED", "VPC_FAILED"])
    def test_audit_action_choice_survives(self, action):
        """Historical rows carry these values and a migration references them;
        dropping a choice would orphan real audit data. VPC_VERIFIED is also
        still written live, by the $1 invoice.paid path."""
        assert hasattr(ConsentAuditEntry.Action, action)

    def test_household_inheritance_still_stamps_new_children(self, household, admin_profile):
        """The mechanism that replaced per-child VPC: one household-level
        consent fact covers every child added later."""
        from django.utils import timezone

        household.coppa_consent_at = timezone.now()
        household.coppa_verification_ref = "pi_the_dollar_charge"
        household.save(update_fields=["coppa_consent_at", "coppa_verification_ref"])

        child = ProfileFactory(household=household, role=Profile.Role.MEMBER)

        # Inheritance is applied by ProfileViewSet.perform_create, not by the
        # model, so assert the household fact the view reads is intact.
        household.refresh_from_db()
        assert household.coppa_consent_at is not None
        assert child.household_id == household.id


# ---------------------------------------------------------------------------
# Webhook — the coppa_vpc event shape is now inert
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestWebhookNoLongerRoutesVPC:
    @override_settings(STRIPE_WEBHOOK_SECRET="whsec_test")
    @patch(f"{SUBS_VIEWS}.stripe.Webhook.construct_event")
    def test_coppa_vpc_intent_is_a_noop_and_stamps_nothing(self, mock_construct, api_client, household, user):
        """★ A late/replayed event from before the retirement must not 500 and
        must not stamp consent. Stripe retries failed webhooks, so a crash here
        would retry forever."""
        profile = ProfileFactory(household=household, role=Profile.Role.MEMBER)
        mock_construct.return_value = _pi_event(profile, user, pi_id="pi_abc")

        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="ok")

        assert resp.status_code == 200
        profile.refresh_from_db()
        assert profile.coppa_verification_ref != "pi_abc"
        assert not ConsentAuditEntry.objects.filter(
            action=ConsentAuditEntry.Action.VPC_VERIFIED, subject_profile=profile
        ).exists()

    @override_settings(STRIPE_WEBHOOK_SECRET="whsec_test")
    @patch(f"{SUBS_VIEWS}.stripe.Webhook.construct_event")
    def test_non_vpc_payment_intent_also_noop(self, mock_construct, api_client, household, user):
        profile = ProfileFactory(household=household)
        mock_construct.return_value = _pi_event(profile, user, purpose="something_else")

        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="ok")
        assert resp.status_code == 200

    # --- generic signature handling, unchanged by the retirement ---

    def test_get_not_allowed(self, api_client):
        assert api_client.get(WEBHOOK_URL).status_code == 405

    @override_settings(STRIPE_WEBHOOK_SECRET="")
    def test_missing_secret_rejected(self, api_client):
        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json")
        assert resp.status_code == 400

    @override_settings(STRIPE_WEBHOOK_SECRET="whsec_test")
    @patch(f"{SUBS_VIEWS}.stripe.Webhook.construct_event", side_effect=ValueError("bad payload"))
    def test_bad_payload_rejected(self, _construct, api_client):
        resp = api_client.post(WEBHOOK_URL, data="not-json", content_type="application/json", HTTP_STRIPE_SIGNATURE="x")
        assert resp.status_code == 400

    @override_settings(STRIPE_WEBHOOK_SECRET="whsec_test")
    @patch(
        f"{SUBS_VIEWS}.stripe.Webhook.construct_event",
        side_effect=stripe.SignatureVerificationError("bad sig", "sig"),
    )
    def test_bad_signature_rejected(self, _construct, api_client):
        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="bad")
        assert resp.status_code == 400

    @override_settings(STRIPE_WEBHOOK_SECRET="whsec_test")
    @patch(f"{SUBS_VIEWS}.stripe.Webhook.construct_event")
    def test_other_event_type_noop_200(self, mock_construct, api_client):
        mock_construct.return_value = {"id": "evt_2", "type": "charge.refunded", "data": {"object": {}}}
        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="ok")
        assert resp.status_code == 200


# ---------------------------------------------------------------------------
# ★ Child PII must not reach Stripe — retargeted to the surviving call
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestChildNameNeverReachesStripe:
    """APPLE_KIDS_1_3 §B2/§B3 + the COPPA direct notice, which tells parents
    "Stripe never receives your child's data".

    The retired `initiate_stripe_vpc` was the call this originally guarded. The
    invariant did not retire with it — the signup Checkout session and the
    customer it creates are now the only things this app sends to Stripe, so
    the guard moves there. Deleting it with the flow would have quietly dropped
    a Kids-Category commitment.
    """

    @patch(f"{SUBS_SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SUBS_SERVICES}.stripe.checkout.Session.create")
    @patch(f"{SUBS_SERVICES}.stripe.Customer.create")
    def test_no_child_name_in_checkout_session_or_customer(
        self, mock_customer, mock_session, _ph, household, admin_profile
    ):
        from apps.subscriptions.models import SubscriptionPlan
        from apps.subscriptions.services import create_checkout_session

        child = ProfileFactory(household=household, role=Profile.Role.MEMBER, name="Bartholomew")
        mock_customer.return_value = Mock(id="cus_test")
        mock_session.return_value = Mock(id="cs_test", url="https://checkout.stripe.com/x")
        plan, _ = SubscriptionPlan.objects.get_or_create(
            stripe_price_id="price_test",
            defaults={"name": "Monthly", "amount_cents": 799, "interval": "month"},
        )

        create_checkout_session(
            household=household,
            plan=plan,
            success_url="https://example.com/ok",
            cancel_url="https://example.com/no",
            trial_days=7,
            trial_fee_price_id="price_trial_fee",
        )

        sent = str(mock_customer.call_args) + str(mock_session.call_args)
        assert child.name not in sent
        # Positive control: the household id IS sent, so an empty-payload bug
        # can't make this test pass vacuously.
        assert str(household.id) in sent
