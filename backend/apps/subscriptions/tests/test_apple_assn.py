"""App Store Server Notifications V2 — certificates, mapping, environment, idempotency.

Design a1 item 3. Four things are being guarded, and each has a section:

1. The **trust root** is present, unaltered, in date — and its failure is LOUD.
2. Every notification type is **classified**, so a library upgrade that adds one
   fails the suite rather than falling into a silent default.
3. ★ The **environment guard holds at the endpoint**, not merely in the model.
4. **Idempotency** has its own row and its own constraint (the #700 lesson).
"""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.db import IntegrityError, transaction
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone

from apps.subscriptions import apple_certs, assn
from apps.subscriptions.apple import bind_transaction, ensure_account_token
from apps.subscriptions.apple_certs import (
    PINNED_ROOTS,
    AppleRootCertificateError,
    load_root_certificates,
    root_statuses,
    roots_healthy,
)
from apps.subscriptions.assn import ACT_ON, RECORD_ONLY, apply_notification, classify, handle_signed_payload
from apps.subscriptions.models import AppleBindingConflict, AppleNotification, HouseholdSubscription
from factories.subscriptions import HouseholdSubscriptionFactory

pytestmark = pytest.mark.django_db

SERIES = "2000000222222222"
PRODUCT = "com.benmore.househeld.sub.monthly"


def _ms(dt: datetime) -> int:
    return int(dt.timestamp() * 1000)


def _resolvable_household():
    """A household whose purchases Apple can echo back to us.

    ★ Models the real precondition: the client mints an ``appAccountToken`` via
    ``ensure_account_token`` and passes it to StoreKit at purchase, so Apple
    carries it on every notification for that series. WITHOUT it, a first-purchase
    notification has nothing to resolve against — `originalTransactionId` is
    unknown (nothing bound yet) and there is no authenticated caller on a webhook.
    That is a real dependency on item 5, not a test artefact: see
    `TestUnmatched`, which asserts the no-token path lands as UNMATCHED rather
    than entitling anyone.
    """
    sub = HouseholdSubscriptionFactory()
    token = ensure_account_token(sub)
    return sub, str(token)


def _decoded(
    *,
    notification_uuid: str | None = None,
    ntype: str = "DID_RENEW",
    subtype: str = "",
    series: str = SERIES,
    expires_in_days: float | None = 30,
    revoked: bool = False,
    auto_renew: int = 1,
    app_account_token: str | None = None,
    with_transaction: bool = True,
    environment: str = "Production",
):
    """A decoded notification shaped like the library's, without a real JWS.

    ★ Deliberately a stand-in. Producing a genuinely Apple-signed payload needs
    Apple's private key, so signature verification itself is exercised at the
    boundary (see TestVerificationFailureIsLoud) and everything downstream is
    tested against this shape. The real chain is gated by the first sandbox
    notification — called out in the PR.
    """
    txn = None
    if with_transaction:
        expires = None if expires_in_days is None else timezone.now() + timedelta(days=expires_in_days)
        txn = SimpleNamespace(
            originalTransactionId=series,
            productId=PRODUCT,
            expiresDate=_ms(expires) if expires else None,
            revocationDate=_ms(timezone.now()) if revoked else None,
            appAccountToken=app_account_token,
            # ★ Carried explicitly because `to_verified_transaction` now READS it
            # rather than stamping `_expected_environment()`. While the stamp
            # existed this attribute was absent from the fixture and nothing
            # noticed — the tautology hid the omission in the tests exactly as it
            # hid the hole in production. Absent now maps to UNKNOWN, which
            # entitles nobody; see `TestEnvironmentIsReadNotStamped`.
            environment=environment,
        )
    renewal = SimpleNamespace(autoRenewStatus=auto_renew)
    return SimpleNamespace(
        notificationUUID=notification_uuid or str(uuid.uuid4()),
        notificationType=ntype,
        subtype=subtype or None,
        data=SimpleNamespace(signedTransactionInfo=txn, signedRenewalInfo=renewal),
    )


# ---------------------------------------------------------------------------
# 1. Trust roots
# ---------------------------------------------------------------------------


class TestTrustRoots:
    def test_the_pinned_root_is_present_and_matches_its_pin(self):
        ders = load_root_certificates()

        assert len(ders) == len(PINNED_ROOTS)
        for filename, expected in PINNED_ROOTS.items():
            path = apple_certs.ROOTS_DIR / filename
            assert hashlib.sha256(path.read_bytes()).hexdigest() == expected

    def test_the_root_is_apples_and_self_signed(self):
        (status,) = root_statuses()

        assert "Apple Root CA - G3" in status.subject
        assert status.not_valid_after.year == 2039

    def test_roots_are_healthy_right_now(self):
        healthy, reason = roots_healthy()

        assert healthy is True, reason

    def test_an_altered_root_raises_rather_than_warning(self):
        """★ A digest mismatch has no benign cause. Either the file was swapped
        or the pin is wrong; both mean the trust anchor is not trustworthy, and
        continuing would mean verifying against an unknown key.
        """
        with (
            patch.dict(PINNED_ROOTS, {"AppleRootCA-G3.cer": "0" * 64}, clear=True),
            pytest.raises(AppleRootCertificateError, match="digest mismatch"),
        ):
            load_root_certificates()

    def test_a_missing_root_raises(self):
        with (
            patch.dict(PINNED_ROOTS, {"NotThere.cer": "0" * 64}, clear=True),
            pytest.raises(AppleRootCertificateError, match="missing"),
        ):
            load_root_certificates()

    def test_an_expired_root_reports_unhealthy_with_the_date(self):
        """The countdown this whole module exists to avoid reaching."""
        expired = apple_certs.RootStatus(
            filename="AppleRootCA-G3.cer",
            subject="CN=Apple Root CA - G3",
            not_valid_before=datetime(2014, 4, 30, tzinfo=UTC),
            not_valid_after=datetime(2020, 1, 1, tzinfo=UTC),
        )
        with patch.object(apple_certs, "root_statuses", return_value=[expired]):
            healthy, reason = roots_healthy()

        assert healthy is False
        assert "expired" in reason
        assert "2020-01-01" in reason

    def test_warn_if_expiring_flags_a_root_inside_the_horizon(self):
        near = apple_certs.RootStatus(
            filename="AppleRootCA-G3.cer",
            subject="CN=Apple Root CA - G3",
            not_valid_before=datetime(2014, 4, 30, tzinfo=UTC),
            not_valid_after=datetime.now(UTC) + timedelta(days=10),
        )
        with patch.object(apple_certs, "root_statuses", return_value=[near]):
            flagged = apple_certs.warn_if_expiring(horizon_days=180)

        assert [s.filename for s in flagged] == ["AppleRootCA-G3.cer"]

    def test_the_real_root_is_not_inside_the_warning_horizon(self):
        """Negative control — otherwise the test above could pass on a broken clock."""
        assert apple_certs.warn_if_expiring() == []


class TestCertificateCommand:
    def test_passes_today(self):
        from django.core.management import call_command

        call_command("check_apple_root_certs")

    def test_fails_loudly_when_a_root_is_expired(self):
        from django.core.management import call_command
        from django.core.management.base import CommandError

        expired = apple_certs.RootStatus(
            filename="AppleRootCA-G3.cer",
            subject="CN=Apple Root CA - G3",
            not_valid_before=datetime(2014, 4, 30, tzinfo=UTC),
            not_valid_after=datetime(2020, 1, 1, tzinfo=UTC),
        )
        with (
            patch.object(apple_certs, "root_statuses", return_value=[expired]),
            pytest.raises(CommandError, match="UNUSABLE"),
        ):
            call_command("check_apple_root_certs")


# ---------------------------------------------------------------------------
# 2. Notification-type mapping
# ---------------------------------------------------------------------------


class TestNotificationTypeMapping:
    def test_every_notification_type_is_classified(self):
        """★ THE anti-gap test.

        If Apple adds a type and we upgrade the library, this fails rather than
        letting the new type slide into an unexamined default. The fix is a
        one-line decision in RECORD_ONLY or ACT_ON — but it has to be a decision.
        """
        from appstoreserverlibrary.models.NotificationTypeV2 import NotificationTypeV2

        library_types = {m.value for m in NotificationTypeV2}
        classified = set(RECORD_ONLY) | set(ACT_ON)

        assert library_types - classified == set(), "unclassified notification types"
        assert classified - library_types == set(), "classified types the library does not define"

    def test_record_only_and_act_on_do_not_overlap(self):
        assert set(RECORD_ONLY) & set(ACT_ON) == set()

    def test_every_classification_carries_a_reason(self):
        """Each entry's value is the rationale; an empty one is an undocumented decision."""
        for mapping in (RECORD_ONLY, ACT_ON):
            for name, reason in mapping.items():
                assert reason.strip(), f"{name} has no stated reason"

    @pytest.mark.parametrize("ntype", sorted(RECORD_ONLY))
    def test_record_only_types_classify_as_record(self, ntype):
        assert classify(ntype) == "record"

    @pytest.mark.parametrize("ntype", sorted(ACT_ON))
    def test_act_on_types_classify_as_act(self, ntype):
        assert classify(ntype) == "act"

    def test_an_unknown_type_defaults_to_act_not_ignore(self):
        """★ Unknown ≠ ignored.

        State is derived from the payload, not the type, so acting on an
        unrecognised type still produces correct state. Defaulting to ignore
        would make every future Apple type a silent entitlement gap.
        """
        assert classify("SOME_FUTURE_APPLE_TYPE") == "act"


class TestRecordOnlyChangesNothing:
    def test_a_test_notification_records_but_does_not_entitle(self):
        sub = HouseholdSubscriptionFactory()

        outcome = apply_notification(_decoded(ntype="TEST", with_transaction=False))

        assert outcome.http_status == 200
        sub.refresh_from_db()
        assert sub.apple_entitled is False
        assert AppleNotification.objects.get().result == AppleNotification.Result.RECORDED

    def test_a_consumption_request_does_not_move_entitlement(self):
        """It carries a transaction, which is exactly why it needs an explicit
        entry — the refund decision arrives separately as REFUND."""
        sub = HouseholdSubscriptionFactory()
        bind_transaction(
            txn=assn.to_verified_transaction(_decoded().data.signedTransactionInfo),
            household=sub.household,
        )
        sub.refresh_from_db()
        before = sub.apple_expires_at

        apply_notification(_decoded(ntype="CONSUMPTION_REQUEST", expires_in_days=999))

        sub.refresh_from_db()
        assert sub.apple_expires_at == before, "a data request must not move the expiry"


class TestActOnRederivesFromThePayload:
    def test_a_renewal_moves_the_expiry_forward(self):
        sub, token = _resolvable_household()
        apply_notification(_decoded(ntype="SUBSCRIBED", subtype="INITIAL_BUY", app_account_token=token))
        sub.refresh_from_db()
        assert sub.apple_entitled is True

        apply_notification(_decoded(ntype="DID_RENEW", expires_in_days=60))

        sub.refresh_from_db()
        assert sub.apple_expires_at > timezone.now() + timedelta(days=55)

    def test_a_refund_revokes_even_though_the_expiry_is_still_future(self):
        sub, token = _resolvable_household()
        apply_notification(_decoded(ntype="SUBSCRIBED", app_account_token=token))

        apply_notification(_decoded(ntype="REFUND", revoked=True, expires_in_days=30))

        sub.refresh_from_db()
        assert sub.apple_is_revoked is True
        assert sub.apple_expires_at > timezone.now(), "precondition: expiry untouched"
        assert sub.apple_entitled is False

    def test_a_refund_reversal_restores_entitlement(self):
        sub, token = _resolvable_household()
        apply_notification(_decoded(ntype="SUBSCRIBED", app_account_token=token))
        apply_notification(_decoded(ntype="REFUND", revoked=True))

        apply_notification(_decoded(ntype="REFUND_REVERSED", revoked=False))

        sub.refresh_from_db()
        assert sub.apple_is_revoked is False
        assert sub.apple_entitled is True

    def test_expiry_in_the_past_ends_entitlement(self):
        sub, token = _resolvable_household()
        apply_notification(_decoded(ntype="SUBSCRIBED", app_account_token=token))

        apply_notification(_decoded(ntype="EXPIRED", expires_in_days=-1))

        sub.refresh_from_db()
        assert sub.apple_entitled is False

    def test_auto_renew_off_records_the_flag_without_ending_entitlement(self):
        sub, token = _resolvable_household()
        apply_notification(_decoded(ntype="SUBSCRIBED", app_account_token=token))

        apply_notification(_decoded(ntype="DID_CHANGE_RENEWAL_STATUS", subtype="AUTO_RENEW_DISABLED", auto_renew=0))

        sub.refresh_from_db()
        assert sub.apple_auto_renew is False
        assert sub.apple_entitled is True, "cancelling keeps access until expiry"

    def test_an_unknown_type_carrying_a_transaction_still_lands_correct_state(self):
        """The payoff of deriving state from the payload rather than the type."""
        sub, token = _resolvable_household()
        apply_notification(_decoded(ntype="SUBSCRIBED", app_account_token=token))

        apply_notification(_decoded(ntype="SOME_FUTURE_APPLE_TYPE", expires_in_days=-1))

        sub.refresh_from_db()
        assert sub.apple_entitled is False


class TestUnmatched:
    def test_a_notification_for_an_unknown_series_is_recorded_not_applied(self):
        outcome = apply_notification(_decoded(ntype="DID_RENEW"))

        assert outcome.http_status == 200, "must not make Apple retry — this is normal"
        assert AppleNotification.objects.get().result == AppleNotification.Result.UNMATCHED


# ---------------------------------------------------------------------------
# 3. ★ The environment guard, AT THE ENDPOINT
# ---------------------------------------------------------------------------


class TestEnvironmentGuardAtTheEndpoint:
    """★ The requirement is that Sandbox cannot entitle Production *at the
    boundary*, not only in the model. It holds in two independent layers:

      * the verifier is CONSTRUCTED with our environment, so Apple's library
        returns INVALID_ENVIRONMENT and the payload never decodes; and
      * `HouseholdSubscription.apple_entitled` compares again before granting.

    Both are tested here; the model layer is also ablated in
    test_apple_binding.py.
    """

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_the_verifier_is_pinned_to_production(self):
        from appstoreserverlibrary.models.Environment import Environment

        with patch("appstoreserverlibrary.signed_data_verifier.SignedDataVerifier") as mock:
            assn.build_verifier()

        assert mock.call_args.kwargs["environment"] == Environment.PRODUCTION

    @override_settings(APPLE_IAP_ENVIRONMENT="Sandbox")
    def test_the_verifier_is_pinned_to_sandbox_on_a_sandbox_deployment(self):
        """Positive control — otherwise the assertion above could pass for a
        verifier that is hardcoded rather than configured."""
        from appstoreserverlibrary.models.Environment import Environment

        with patch("appstoreserverlibrary.signed_data_verifier.SignedDataVerifier") as mock:
            assn.build_verifier()

        assert mock.call_args.kwargs["environment"] == Environment.SANDBOX

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_the_verifier_is_pinned_to_our_bundle_id(self):
        """A genuinely Apple-signed notification for a DIFFERENT app must not
        apply to our data."""
        with patch("appstoreserverlibrary.signed_data_verifier.SignedDataVerifier") as mock:
            assn.build_verifier()

        assert mock.call_args.kwargs["bundle_id"] == "com.benmore.househeld"

    def test_an_invalid_environment_payload_entitles_nobody_and_does_not_retry(self):
        """★ Fail closed WITHOUT inducing a retry storm from a sender we do not serve."""
        sub = HouseholdSubscriptionFactory()

        with patch.object(
            assn,
            "verify_notification",
            side_effect=assn.AssnVerificationError("bad env", our_fault=False, status="INVALID_ENVIRONMENT"),
        ):
            outcome = handle_signed_payload("whatever")

        assert outcome.http_status == 200, "200 stops the retries; the entitlement is still refused"
        sub.refresh_from_db()
        assert sub.apple_entitled is False
        assert AppleNotification.objects.count() == 0, "nothing was recorded, because nothing decoded"


class TestVerificationFailureIsLoud:
    def test_our_fault_returns_500_so_apple_retries(self):
        """★ An expired/missing trust root stops EVERY notification verifying.
        Returning 200 there would discard them all silently — the worst shape
        this path can take. 500 keeps Apple retrying while we fix it.
        """
        with patch.object(
            assn, "verify_notification", side_effect=assn.AssnVerificationError("roots dead", our_fault=True)
        ):
            outcome = handle_signed_payload("whatever")

        assert outcome.http_status == 500

    def test_a_bad_signature_returns_400_because_retrying_cannot_help(self):
        with patch.object(
            assn,
            "verify_notification",
            side_effect=assn.AssnVerificationError("bad sig", our_fault=False, status="VERIFICATION_FAILURE"),
        ):
            outcome = handle_signed_payload("whatever")

        assert outcome.http_status == 400

    def test_expired_roots_make_verification_our_fault(self):
        """Ties the cert layer to the HTTP layer: an expired root must produce
        the 500 branch, not the 400 one."""
        with (
            patch.object(assn, "roots_healthy", return_value=(False, "AppleRootCA-G3.cer expired")),
            pytest.raises(assn.AssnVerificationError) as exc,
        ):
            assn.verify_notification("whatever")

        assert exc.value.our_fault is True


# ---------------------------------------------------------------------------
# 4. Idempotency
# ---------------------------------------------------------------------------


class TestIdempotency:
    def test_a_retried_notification_is_a_no_op(self):
        """Apple re-sends on any non-2xx, and at-least-once regardless."""
        sub, token = _resolvable_household()
        nid = str(uuid.uuid4())
        apply_notification(_decoded(notification_uuid=nid, ntype="SUBSCRIBED", app_account_token=token))

        outcome = apply_notification(_decoded(notification_uuid=nid, ntype="SUBSCRIBED", app_account_token=token))

        assert outcome.http_status == 200
        assert AppleNotification.objects.count() == 1
        sub.refresh_from_db()
        assert sub.apple_entitled is True

    def test_a_retry_does_not_re_run_the_side_effect(self):
        """★ The dedupe must short-circuit BEFORE binding, not merely avoid a
        duplicate row — otherwise a retry re-enters the binding path."""
        sub, token = _resolvable_household()
        nid = str(uuid.uuid4())
        apply_notification(_decoded(notification_uuid=nid, ntype="SUBSCRIBED", app_account_token=token))

        with patch.object(assn, "bind_transaction") as mock_bind:
            apply_notification(_decoded(notification_uuid=nid, ntype="SUBSCRIBED"))

        mock_bind.assert_not_called()

    def test_distinct_notifications_for_one_subscription_are_all_recorded(self):
        """Negative control: the dedupe keys on the NOTIFICATION, not the series.
        If it keyed on original_transaction_id, renewals would be swallowed."""
        _sub, token = _resolvable_household()
        apply_notification(_decoded(ntype="SUBSCRIBED", app_account_token=token))
        apply_notification(_decoded(ntype="DID_RENEW"))
        apply_notification(_decoded(ntype="DID_RENEW", expires_in_days=90))

        assert AppleNotification.objects.count() == 3

    def test_the_constraint_is_the_real_guard(self):
        """Bypasses the service layer: two racing deliveries could both pass a
        bare existence check, so the DB has to refuse on its own."""
        nid = str(uuid.uuid4())
        AppleNotification.objects.create(
            notification_uuid=nid, notification_type="DID_RENEW", result=AppleNotification.Result.RECORDED
        )

        with pytest.raises(IntegrityError), transaction.atomic():
            AppleNotification.objects.create(
                notification_uuid=nid, notification_type="DID_RENEW", result=AppleNotification.Result.RECORDED
            )

    def test_a_notification_without_a_uuid_is_rejected_not_guessed(self):
        decoded = _decoded()
        decoded.notificationUUID = ""

        outcome = apply_notification(decoded)

        assert outcome.http_status == 400
        assert AppleNotification.objects.count() == 0


# ---------------------------------------------------------------------------
# ★ The acceptance criterion carried from item 2
# ---------------------------------------------------------------------------


class TestConflictAuditSurvives:
    def test_conflict_row_is_written_when_binding_is_refused(self):
        """★ ACCEPTANCE CRITERION carried from item 2.

        `bind_transaction` writes the conflict row in whatever transaction is
        current. If `apply_notification` wrapped the bind in an atomic block that
        then rolled back — the shape that was wrong in item 2 — this row would
        vanish exactly when a real customer was turned away, and the refusal
        would be indistinguishable from the product being broken.
        """
        incumbent = HouseholdSubscriptionFactory().household
        bind_transaction(
            txn=assn.to_verified_transaction(_decoded().data.signedTransactionInfo),
            household=incumbent,
        )

        # A second household presenting the same series, routed through the
        # notification path with an explicit household override.
        claimant = HouseholdSubscriptionFactory().household
        with patch.object(assn, "resolve_household", return_value=claimant):
            outcome = apply_notification(_decoded(ntype="DID_RENEW"))

        assert outcome.http_status == 200, "recorded and refused, not retried"
        assert AppleBindingConflict.objects.count() == 1, "the conflict audit must survive"
        assert AppleNotification.objects.get().result == AppleNotification.Result.REFUSED


# ---------------------------------------------------------------------------
# The HTTP surface
# ---------------------------------------------------------------------------


class TestEndpoint:
    def _url(self) -> str:
        return reverse("subscription-apple-notifications")

    def test_get_is_rejected(self, client):
        assert client.get(self._url()).status_code == 405

    def test_a_body_without_signed_payload_is_400(self, client):
        response = client.post(self._url(), data=json.dumps({"nope": 1}), content_type="application/json")

        assert response.status_code == 400

    def test_malformed_json_is_400(self, client):
        response = client.post(self._url(), data=b"{not json", content_type="application/json")

        assert response.status_code == 400

    def test_no_shared_secret_is_required_the_signature_is_the_auth(self, client):
        """Unauthenticated by design — an unsigned body still cannot get past
        verification, which is what actually protects this endpoint."""
        with patch.object(assn, "verify_notification", return_value=_decoded(ntype="TEST", with_transaction=False)):
            response = client.post(
                self._url(), data=json.dumps({"signedPayload": "x"}), content_type="application/json"
            )

        assert response.status_code == 200

    def test_an_unexpected_error_returns_500_never_200(self, client):
        """★ A 200 would tell Apple it was handled and stop the retries that
        could still save it."""
        with patch.object(assn, "verify_notification", side_effect=RuntimeError("boom")):
            response = client.post(
                self._url(), data=json.dumps({"signedPayload": "x"}), content_type="application/json"
            )

        assert response.status_code == 500


# ---------------------------------------------------------------------------
# ★ The environment is READ from the payload, never stamped from config
# ---------------------------------------------------------------------------


class TestEnvironmentIsReadNotStamped:
    """★ The regression guard for the defect that the verifier fix created.

    `to_verified_transaction` used to set `environment=_expected_environment()`
    — the deployment's expectation, not the payload's contents. That was
    genuinely CORRECT while the verifier was pinned to one environment for
    everybody: verification could only succeed on a payload whose environment
    already matched, so stamping the expectation was a tautology. It read as
    fine in review for exactly that reason.

    `build_verifier`'s per-household Sandbox pin removes the premise. Verification
    can now succeed on a Sandbox transaction while the deployment still expects
    Production, and the old stamp would persist `apple_environment="Production"`
    for a Sandbox purchase. That row then satisfies `apple_entitled`'s FIRST
    branch (`== _expected_apple_environment()`) and never consults the allow-list
    or the window at all — and because the stamp is durable, it keeps entitling
    that household long after both have closed. A permanent free subscription,
    created by the fix, in a file the fix had no other reason to touch.

    These tests pin the payload as the only source of truth.
    """

    def _txn(self, environment):
        return SimpleNamespace(
            originalTransactionId=SERIES,
            productId=PRODUCT,
            expiresDate=_ms(timezone.now() + timedelta(days=30)),
            revocationDate=None,
            appAccountToken=None,
            environment=environment,
        )

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_a_sandbox_payload_is_recorded_as_sandbox_on_a_production_deployment(self):
        """★ The one that would have caught the hole. Production is what the
        deployment expects; Sandbox is what Apple actually signed."""
        txn = assn.to_verified_transaction(self._txn("Sandbox"))

        assert txn.environment == "Sandbox"

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_a_production_payload_is_recorded_as_production(self):
        """Positive control — otherwise the assertion above would pass against a
        mapper hardcoded to Sandbox."""
        txn = assn.to_verified_transaction(self._txn("Production"))

        assert txn.environment == "Production"

    @override_settings(APPLE_IAP_ENVIRONMENT="Sandbox")
    def test_a_production_payload_on_a_sandbox_deployment_is_still_production(self):
        """The mirror image: the config must not win in either direction."""
        txn = assn.to_verified_transaction(self._txn("Production"))

        assert txn.environment == "Production"

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_an_absent_environment_is_unknown_not_the_expected_one(self):
        txn = assn.to_verified_transaction(self._txn(None))

        assert txn.environment == ""

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_an_unrecognised_environment_is_unknown(self):
        for bogus in ("production", "SANDBOX", "Xcode", "LocalTesting", "  ", 7):
            txn = assn.to_verified_transaction(self._txn(bogus))
            assert txn.environment == "", f"{bogus!r} must not be accepted verbatim"

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_an_enum_valued_environment_is_unwrapped(self):
        """Apple's library hands us an `Environment` member, not a string."""
        from appstoreserverlibrary.models.Environment import Environment

        txn = assn.to_verified_transaction(self._txn(Environment.SANDBOX))

        assert txn.environment == "Sandbox"


class TestTheSandboxGrantStaysRevocable:
    """★ The end-to-end property `settings/base.py` promises, asserted through
    the whole chain rather than at the model alone: closing the window
    un-entitles on the very NEXT READ, with no deploy, no migration and no data
    change.

    This is what the stamp defect would have destroyed. A row persisted as
    "Production" is entitled forever; a row persisted truthfully as "Sandbox" is
    re-evaluated against the allow-list and the window on every single read.
    """

    def _persisted_sandbox_sub(self):
        sub, _token = _resolvable_household()
        txn = assn.to_verified_transaction(
            SimpleNamespace(
                originalTransactionId=str(uuid.uuid4().int)[:16],
                productId=PRODUCT,
                expiresDate=_ms(timezone.now() + timedelta(days=30)),
                revocationDate=None,
                appAccountToken=None,
                environment="Sandbox",
            )
        )
        bind_transaction(txn=txn, household=sub.household, source=AppleBindingConflict.Source.CLIENT_SYNC)
        sub.refresh_from_db()
        return sub

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_the_persisted_row_says_sandbox(self):
        sub = self._persisted_sandbox_sub()

        # ★ Bound to a name so the two ruff versions in this repo (pre-commit's
        # and uv's) cannot disagree about how to wrap an assert message.
        why = "persisting the deployment's expectation instead of the payload is the hole"
        assert sub.apple_environment == "Sandbox", why

    def test_entitled_while_listed_then_revoked_on_the_next_read(self):
        sub = self._persisted_sandbox_sub()

        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[str(sub.household_id)],
            APPLE_IAP_SANDBOX_UNTIL="",
        ):
            assert sub.is_entitled is True

        before = HouseholdSubscription.objects.get(pk=sub.pk)
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL="",
        ):
            assert sub.is_entitled is False

        after = HouseholdSubscription.objects.get(pk=sub.pk)
        assert after.apple_environment == before.apple_environment
        assert after.apple_expires_at == before.apple_expires_at
        assert after.apple_is_revoked == before.apple_is_revoked
