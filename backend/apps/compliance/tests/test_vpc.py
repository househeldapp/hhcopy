"""T-1 Phase B (Backend P0) — compliance VPC money/COPPA path coverage.

Covers the Stripe VPC webhook (signature-reject + coppa_vpc routing) and the
$0.50 parental-consent services (initiate / confirm), which were ~0% covered —
the highest-risk untested path (money + COPPA consent).

Stripe is never hit: `construct_event`, `PaymentIntent`, and `Refund` are mocked,
and `_stripe_key_is_placeholder` is pinned per-test to exercise the real-Stripe
path vs the dev-bypass path explicitly.
"""

from unittest.mock import Mock, patch

import pytest
import stripe
from django.test import override_settings

from apps.compliance.models import ConsentAuditEntry
from apps.compliance.services import (
    VPCError,
    confirm_stripe_vpc,
    initiate_stripe_vpc,
)
from apps.users.models import Profile
from factories import ProfileFactory

# PAYMENTS_SWEEP #6: the compliance webhook endpoint was removed; VPC events
# flow through the single subscriptions webhook (one endpoint, one secret).
WEBHOOK_URL = "/api/subscriptions/webhook/"
LEGACY_WEBHOOK_URL = "/api/compliance/stripe-webhook/"
SUBS_VIEWS = "apps.subscriptions.views"
SERVICES = "apps.compliance.services"


def _audit(action, profile):
    return ConsentAuditEntry.objects.filter(action=action, subject_profile=profile)


def _pi_event(profile, actor, *, pi_id="pi_test_123", purpose="coppa_vpc"):
    """A Stripe payment_intent.succeeded event dict (what construct_event returns)."""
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
# Webhook — VPC events through the single subscriptions endpoint
# (PAYMENTS_SWEEP #6: the compliance endpoint is gone; signature handling for
# the subscriptions endpoint itself is covered in test_subscription_endpoints)
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestStripeVPCWebhook:
    def test_legacy_compliance_endpoint_removed(self, api_client):
        resp = api_client.post(LEGACY_WEBHOOK_URL, data="{}", content_type="application/json")
        assert resp.status_code == 404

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
    @patch(f"{SERVICES}.confirm_stripe_vpc")
    @patch(f"{SUBS_VIEWS}.stripe.Webhook.construct_event")
    def test_vpc_succeeded_routes_to_confirm(self, mock_construct, mock_confirm, api_client, household, user):
        profile = ProfileFactory(household=household)
        mock_construct.return_value = _pi_event(profile, user, pi_id="pi_abc")

        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="ok")

        assert resp.status_code == 200
        mock_confirm.assert_called_once()
        kwargs = mock_confirm.call_args.kwargs
        assert kwargs["subject_profile"].id == profile.id
        assert kwargs["actor"].id == user.id
        assert kwargs["payment_intent_id"] == "pi_abc"

    @override_settings(STRIPE_WEBHOOK_SECRET="whsec_test")
    @patch(f"{SERVICES}.confirm_stripe_vpc")
    @patch(f"{SUBS_VIEWS}.stripe.Webhook.construct_event")
    def test_idempotent_when_already_verified(self, mock_construct, mock_confirm, api_client, household, user):
        profile = ProfileFactory(household=household, coppa_verification_ref="pi_abc")
        mock_construct.return_value = _pi_event(profile, user, pi_id="pi_abc")

        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="ok")

        assert resp.status_code == 200
        mock_confirm.assert_not_called()

    @override_settings(STRIPE_WEBHOOK_SECRET="whsec_test")
    @patch(f"{SERVICES}.confirm_stripe_vpc")
    @patch(f"{SUBS_VIEWS}.stripe.Webhook.construct_event")
    def test_non_vpc_payment_intent_ignored(self, mock_construct, mock_confirm, api_client, household, user):
        profile = ProfileFactory(household=household)
        mock_construct.return_value = _pi_event(profile, user, purpose="something_else")

        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="ok")

        assert resp.status_code == 200
        mock_confirm.assert_not_called()

    @override_settings(STRIPE_WEBHOOK_SECRET="whsec_test")
    @patch(f"{SERVICES}.confirm_stripe_vpc")
    @patch(f"{SUBS_VIEWS}.stripe.Webhook.construct_event")
    def test_unknown_subject_skips_with_200(self, mock_construct, mock_confirm, api_client, user):
        # Subscriptions-handler semantics: a missing profile is permanent
        # (deleted row), so it logs + 200 rather than 500-ing for a retry
        # that can never succeed. No consent is stamped.
        fake = Mock(id="00000000-0000-0000-0000-000000000000")
        mock_construct.return_value = _pi_event(fake, user, pi_id="pi_x")

        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="ok")
        assert resp.status_code == 200
        mock_confirm.assert_not_called()

    @override_settings(STRIPE_WEBHOOK_SECRET="whsec_test")
    @patch(f"{SERVICES}.confirm_stripe_vpc")
    @patch(f"{SUBS_VIEWS}.stripe.Webhook.construct_event")
    def test_other_event_type_noop_200(self, mock_construct, mock_confirm, api_client):
        mock_construct.return_value = {"id": "evt_2", "type": "charge.refunded", "data": {"object": {}}}
        resp = api_client.post(WEBHOOK_URL, data="{}", content_type="application/json", HTTP_STRIPE_SIGNATURE="ok")
        assert resp.status_code == 200
        mock_confirm.assert_not_called()


# ---------------------------------------------------------------------------
# initiate_stripe_vpc — the $0.50 PaymentIntent
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestInitiateVPC:
    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SERVICES}.stripe.PaymentIntent.create")
    def test_creates_intent_and_logs(self, mock_create, _ph, household, user):
        profile = ProfileFactory(household=household)
        mock_create.return_value = Mock(id="pi_live", client_secret="cs_live")

        result = initiate_stripe_vpc(actor=user, subject_profile=profile)

        assert result == {"payment_intent_id": "pi_live", "client_secret": "cs_live"}
        # 50-cent coppa_vpc intent with routing metadata
        _, kwargs = mock_create.call_args
        assert kwargs["amount"] == 50
        assert kwargs["metadata"]["purpose"] == "coppa_vpc"
        assert kwargs["metadata"]["subject_profile_id"] == str(profile.id)
        assert _audit(ConsentAuditEntry.Action.VPC_INITIATED, profile).exists()

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SERVICES}.stripe.PaymentIntent.create")
    def test_child_name_never_reaches_stripe(self, mock_create, _ph, household, user):
        """APPLE_KIDS_1_3 §B2/§B3 + the COPPA direct notice.

        direct-notice.tsx tells parents "Stripe never receives your child's
        data". Nothing sent to Stripe on this path may carry the child's name;
        `subject_profile_id` is the pseudonymous handle support uses instead.
        """
        profile = ProfileFactory(household=household, name="Bartholomew")
        mock_create.return_value = Mock(id="pi_live", client_secret="cs_live")

        initiate_stripe_vpc(actor=user, subject_profile=profile)

        _, kwargs = mock_create.call_args
        assert profile.name not in str(kwargs)
        assert kwargs["description"] == "COPPA parental consent verification"

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=True)
    def test_dev_bypass_returns_sentinel(self, _ph, household, user):
        profile = ProfileFactory(household=household)
        result = initiate_stripe_vpc(actor=user, subject_profile=profile)
        assert result["payment_intent_id"] == f"pi_dev_{profile.id}"
        assert result["client_secret"] == "dev_bypass"
        assert _audit(ConsentAuditEntry.Action.VPC_INITIATED, profile).exists()

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(
        f"{SERVICES}.stripe.PaymentIntent.create",
        side_effect=stripe.StripeError("card_declined"),
    )
    def test_stripe_error_logs_failed_and_raises(self, _create, _ph, household, user):
        profile = ProfileFactory(household=household)
        with pytest.raises(VPCError):
            initiate_stripe_vpc(actor=user, subject_profile=profile)
        assert _audit(ConsentAuditEntry.Action.VPC_FAILED, profile).exists()

    def test_rejects_other_households_profile(self, household, user, django_user_model):
        other_owner = django_user_model.objects.create_user(email="other@x.com", password="testpass123")
        profile = ProfileFactory(household=household)
        with pytest.raises(VPCError):
            initiate_stripe_vpc(actor=other_owner, subject_profile=profile)


# ---------------------------------------------------------------------------
# PAYMENTS_SWEEP #8 — the dev bypass is DEBUG-gated; production fails CLOSED
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestVPCFailClosedInProduction:
    @override_settings(COPPA_VPC_DEV_BYPASS=False)
    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=True)
    def test_initiate_with_placeholder_key_raises(self, _ph, household, user):
        profile = ProfileFactory(household=household)
        with pytest.raises(VPCError):
            initiate_stripe_vpc(actor=user, subject_profile=profile)
        # No sentinel was fabricated, no VPC_INITIATED audit pretends it ran.
        assert not _audit(ConsentAuditEntry.Action.VPC_INITIATED, profile).exists()

    @override_settings(COPPA_VPC_DEV_BYPASS=False)
    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=True)
    def test_confirm_with_placeholder_key_raises_and_stamps_nothing(self, _ph, household, user):
        profile = ProfileFactory(household=household)
        with pytest.raises(VPCError):
            confirm_stripe_vpc(
                actor=user,
                subject_profile=profile,
                payment_intent_id=f"pi_dev_{profile.id}",  # the would-be sentinel
            )
        profile.refresh_from_db()
        assert profile.coppa_consent_given is False
        assert profile.coppa_verification_method == Profile.VerificationMethod.NONE
        assert profile.coppa_verification_ref == ""
        assert not _audit(ConsentAuditEntry.Action.VPC_VERIFIED, profile).exists()

    @override_settings(COPPA_VPC_DEV_BYPASS=True)
    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=True)
    def test_dev_bypass_flag_keeps_local_workflow(self, _ph, household, user):
        # The local-dev workflow (no Stripe key) still works under the flag.
        profile = ProfileFactory(household=household)
        result = initiate_stripe_vpc(actor=user, subject_profile=profile)
        assert result["client_secret"] == "dev_bypass"


# ---------------------------------------------------------------------------
# confirm_stripe_vpc — retrieve + refund + stamp consent
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestConfirmVPC:
    def _succeeded_intent(self, profile, pi_id="pi_live"):
        return Mock(
            id=pi_id,
            status="succeeded",
            metadata={"purpose": "coppa_vpc", "subject_profile_id": str(profile.id)},
        )

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SERVICES}.stripe.Refund.create")
    @patch(f"{SERVICES}.stripe.PaymentIntent.retrieve")
    def test_confirm_stamps_consent_and_refunds(self, mock_retrieve, mock_refund, _ph, household, user):
        profile = ProfileFactory(household=household)
        mock_retrieve.return_value = self._succeeded_intent(profile, "pi_live")
        mock_refund.return_value = Mock(id="re_1")

        confirm_stripe_vpc(actor=user, subject_profile=profile, payment_intent_id="pi_live")

        profile.refresh_from_db()
        assert profile.coppa_consent_given is True
        assert profile.coppa_verification_method == Profile.VerificationMethod.STRIPE_CHARGE
        assert profile.coppa_verification_ref == "pi_live"
        mock_refund.assert_called_once()  # charge is refunded immediately
        household.refresh_from_db()
        assert household.coppa_consent_at is not None
        assert _audit(ConsentAuditEntry.Action.VPC_VERIFIED, profile).exists()
        assert _audit(ConsentAuditEntry.Action.CONSENT_GRANTED, profile).exists()

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SERVICES}.stripe.Refund.create")
    @patch(f"{SERVICES}.stripe.PaymentIntent.retrieve")
    def test_third_party_disclosure_logged(self, mock_retrieve, mock_refund, _ph, household, user):
        profile = ProfileFactory(household=household)
        mock_retrieve.return_value = self._succeeded_intent(profile)
        mock_refund.return_value = Mock(id="re_1")

        confirm_stripe_vpc(
            actor=user,
            subject_profile=profile,
            payment_intent_id="pi_live",
            consent_third_party_disclosure=True,
        )
        profile.refresh_from_db()
        assert profile.consent_third_party_disclosure is True
        assert _audit(ConsentAuditEntry.Action.THIRD_PARTY_DISCLOSURE_CONSENT, profile).exists()

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SERVICES}.stripe.Refund.create", side_effect=stripe.StripeError("refund failed"))
    @patch(f"{SERVICES}.stripe.PaymentIntent.retrieve")
    def test_refund_failure_still_grants_consent(self, mock_retrieve, _refund, _ph, household, user):
        # Refund is best-effort: a refund error must NOT block the consent stamp.
        profile = ProfileFactory(household=household)
        mock_retrieve.return_value = self._succeeded_intent(profile)

        confirm_stripe_vpc(actor=user, subject_profile=profile, payment_intent_id="pi_live")
        profile.refresh_from_db()
        assert profile.coppa_consent_given is True

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SERVICES}.stripe.PaymentIntent.retrieve")
    def test_unsucceeded_intent_raises_and_logs_failed(self, mock_retrieve, _ph, household, user):
        profile = ProfileFactory(household=household)
        mock_retrieve.return_value = Mock(
            id="pi_x",
            status="requires_payment_method",
            metadata={"purpose": "coppa_vpc", "subject_profile_id": str(profile.id)},
        )
        with pytest.raises(VPCError):
            confirm_stripe_vpc(actor=user, subject_profile=profile, payment_intent_id="pi_x")
        profile.refresh_from_db()
        assert profile.coppa_consent_given is False
        # COPPA audit-trail durability (P1 fix): the VPC_FAILED record is written
        # OUTSIDE the success-path atomic block, so it survives the business-
        # transaction rollback — a failed confirm leaves a PERSISTED audit row.
        assert _audit(ConsentAuditEntry.Action.VPC_FAILED, profile).exists()

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SERVICES}.stripe.PaymentIntent.retrieve")
    def test_wrong_purpose_rejected(self, mock_retrieve, _ph, household, user):
        profile = ProfileFactory(household=household)
        mock_retrieve.return_value = Mock(id="pi_x", status="succeeded", metadata={"purpose": "subscription"})
        with pytest.raises(VPCError):
            confirm_stripe_vpc(actor=user, subject_profile=profile, payment_intent_id="pi_x")

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SERVICES}.stripe.PaymentIntent.retrieve")
    def test_subject_mismatch_rejected(self, mock_retrieve, _ph, household, user):
        profile = ProfileFactory(household=household)
        mock_retrieve.return_value = Mock(
            id="pi_x",
            status="succeeded",
            metadata={"purpose": "coppa_vpc", "subject_profile_id": "00000000-0000-0000-0000-000000000000"},
        )
        with pytest.raises(VPCError):
            confirm_stripe_vpc(actor=user, subject_profile=profile, payment_intent_id="pi_x")

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=True)
    def test_dev_bypass_confirm_stamps_without_network(self, _ph, household, user):
        profile = ProfileFactory(household=household)
        sentinel = f"pi_dev_{profile.id}"
        confirm_stripe_vpc(actor=user, subject_profile=profile, payment_intent_id=sentinel)
        profile.refresh_from_db()
        assert profile.coppa_consent_given is True
        assert profile.coppa_verification_ref == sentinel

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=True)
    def test_dev_bypass_rejects_wrong_sentinel(self, _ph, household, user):
        profile = ProfileFactory(household=household)
        with pytest.raises(VPCError):
            confirm_stripe_vpc(actor=user, subject_profile=profile, payment_intent_id="pi_wrong")

    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    @patch(f"{SERVICES}.stripe.Refund.create")
    @patch(f"{SERVICES}.stripe.PaymentIntent.retrieve")
    def test_household_consent_set_once_then_inherited(self, mock_retrieve, mock_refund, _ph, household, user):
        mock_refund.return_value = Mock(id="re_1")
        first = ProfileFactory(household=household)
        second = ProfileFactory(household=household)

        mock_retrieve.return_value = self._succeeded_intent(first, "pi_1")
        confirm_stripe_vpc(actor=user, subject_profile=first, payment_intent_id="pi_1")
        household.refresh_from_db()
        first_stamp = household.coppa_consent_at
        assert first_stamp is not None

        mock_retrieve.return_value = self._succeeded_intent(second, "pi_2")
        confirm_stripe_vpc(actor=user, subject_profile=second, payment_intent_id="pi_2")
        household.refresh_from_db()
        # First confirm owns the household stamp; the second doesn't overwrite it.
        assert household.coppa_consent_at == first_stamp

    def test_rejects_other_households_profile(self, household, user, django_user_model):
        other = django_user_model.objects.create_user(email="o@x.com", password="testpass123")
        profile = ProfileFactory(household=household)
        with pytest.raises(VPCError):
            confirm_stripe_vpc(actor=other, subject_profile=profile, payment_intent_id="pi_x")


# ---------------------------------------------------------------------------
# initiate_stripe_checkout_vpc — Stripe Checkout session (mobile web)
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestCheckoutVPC:
    @patch(f"{SERVICES}.stripe.checkout.Session.create")
    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    def test_creates_checkout_session(self, _ph, mock_session, household, user):
        from apps.compliance.services import initiate_stripe_checkout_vpc

        profile = ProfileFactory(household=household)
        mock_session.return_value = Mock(id="cs_1", url="https://checkout.stripe/cs_1")

        result = initiate_stripe_checkout_vpc(
            actor=user,
            subject_profile=profile,
            success_url="https://app/ok",
            cancel_url="https://app/no",
        )

        assert result["session_id"] == "cs_1"
        assert result["url"] == "https://checkout.stripe/cs_1"
        assert result["amount_cents"] == 50
        _, kwargs = mock_session.call_args
        assert kwargs["metadata"]["purpose"] == "coppa_vpc"
        assert _audit(ConsentAuditEntry.Action.VPC_INITIATED, profile).exists()

    @patch(
        f"{SERVICES}.stripe.checkout.Session.create",
        side_effect=stripe.StripeError("no such customer"),
    )
    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    def test_checkout_error_logs_failed_and_raises(self, _ph, _session, household, user):
        from apps.compliance.services import initiate_stripe_checkout_vpc

        profile = ProfileFactory(household=household)
        with pytest.raises(VPCError):
            initiate_stripe_checkout_vpc(actor=user, subject_profile=profile, success_url="s", cancel_url="c")
        assert _audit(ConsentAuditEntry.Action.VPC_FAILED, profile).exists()


# ---------------------------------------------------------------------------
# VPC HTTP endpoints (DRF) — run the services in dev-bypass (no real Stripe).
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestVPCEndpoints:
    def test_initiate_requires_auth(self, api_client, household):
        profile = ProfileFactory(household=household)
        resp = api_client.post("/api/compliance/vpc/initiate/", {"profile_id": str(profile.id)})
        assert resp.status_code in (401, 403)

    def test_initiate_endpoint(self, auth_client, household):
        profile = ProfileFactory(household=household)
        resp = auth_client.post("/api/compliance/vpc/initiate/", {"profile_id": str(profile.id)})
        assert resp.status_code == 200
        assert resp.data["payment_intent_id"] == f"pi_dev_{profile.id}"
        assert resp.data["amount_cents"] == 50

    def test_confirm_endpoint_stamps_consent(self, auth_client, household):
        profile = ProfileFactory(household=household)
        resp = auth_client.post(
            "/api/compliance/vpc/confirm/",
            {"profile_id": str(profile.id), "payment_intent_id": f"pi_dev_{profile.id}"},
        )
        assert resp.status_code == 200
        profile.refresh_from_db()
        assert profile.coppa_consent_given is True

    def test_confirm_endpoint_bad_intent_returns_400(self, auth_client, household):
        profile = ProfileFactory(household=household)
        resp = auth_client.post(
            "/api/compliance/vpc/confirm/",
            {"profile_id": str(profile.id), "payment_intent_id": "pi_not_the_sentinel"},
        )
        assert resp.status_code == 400

    @patch(f"{SERVICES}.stripe.checkout.Session.create")
    @patch(f"{SERVICES}._stripe_key_is_placeholder", return_value=False)
    def test_checkout_endpoint(self, _ph, mock_session, auth_client, household):
        profile = ProfileFactory(household=household)
        mock_session.return_value = Mock(id="cs_9", url="https://checkout/cs_9")
        resp = auth_client.post(
            "/api/compliance/vpc/checkout/",
            {
                "profile_id": str(profile.id),
                "success_url": "https://app.example.com/ok",
                "cancel_url": "https://app.example.com/no",
            },
        )
        assert resp.status_code == 200
        assert resp.data["session_id"] == "cs_9"
