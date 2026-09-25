"""PR2 — the server half of making Apple failures legible.

Covers four changes, each of which closes a check that could not fail for the
reason it existed:

* **D17** ``POST /subscriptions/apple/client-error/`` — the only production
  diagnostic the purchase path has, since mobile telemetry is a no-op shim.
* **H4(a)** production→sandbox verification fallback — environment becomes an
  OUTPUT of verification rather than a pinned input.
* **D11** ``AppleNotification.environment`` stamped from the payload.
* **D12/#739** ``auto_renew`` is tri-state; a payload that says nothing no
  longer overwrites what a notification established.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from django.test import override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from apps.subscriptions.apple import VerifiedAppleTransaction, bind_transaction
from apps.subscriptions.models import AppleClientError, HouseholdSubscription

pytestmark = pytest.mark.django_db


@pytest.fixture()
def other_household(db):
    """A second household, to prove the report cannot be filed against it."""
    from factories import HouseholdFactory, UserFactory

    return HouseholdFactory(owner=UserFactory())


# ---------------------------------------------------------------------------
# D17 — the client-error endpoint
# ---------------------------------------------------------------------------


class TestAppleClientErrorEndpoint:
    def _client(self, user):
        c = APIClient()
        c.force_authenticate(user=user)
        return c

    def test_records_the_report_and_returns_its_id(self, household):
        client = self._client(household.owner)

        resp = client.post(
            reverse("subscription-apple-client-error"),
            {
                "stage": "preflight-missing-sku",
                "code": "products-unavailable",
                "message": "The App Store did not return our subscription products.",
                "sku": "com.benmore.househeld.sub.monthly",
                "storefront": "USA",
                "deviceModel": "iPad14,3",
                "osVersion": "27.0",
                "interfaceIdiom": "pad",
            },
            format="json",
        )

        assert resp.status_code == 201
        # ★ READ THE ROW BACK. A 2xx from a view that silently dropped the write
        # is the exact shape that has cost rounds here, and asserting on the
        # response alone cannot tell the two apart.
        entry = AppleClientError.objects.get(id=resp.data["id"])
        assert entry.household_id == household.pk
        assert entry.stage == "preflight-missing-sku"
        assert entry.code == "products-unavailable"
        assert entry.sku == "com.benmore.househeld.sub.monthly"
        assert entry.storefront == "USA"
        assert entry.device_model == "iPad14,3"
        assert entry.os_version == "27.0"
        assert entry.interface_idiom == "pad"

    def test_requires_authentication(self):
        resp = APIClient().post(reverse("subscription-apple-client-error"), {"stage": "x"}, format="json")
        assert resp.status_code in (401, 403)
        assert AppleClientError.objects.count() == 0

    def test_household_comes_from_the_caller_not_the_body(self, household, other_household):
        """A client must not be able to file a report against someone else."""
        client = self._client(household.owner)

        resp = client.post(
            reverse("subscription-apple-client-error"),
            {"stage": "request-purchase", "household": str(other_household.pk)},
            format="json",
        )

        assert resp.status_code == 201
        assert AppleClientError.objects.get(id=resp.data["id"]).household_id == household.pk

    def test_a_malformed_report_is_still_recorded(self, household):
        """★ Fail-soft, deliberately.

        A malformed report is still evidence that something went wrong. An
        endpoint that 400s the report it exists to collect goes silent in
        exactly the situation it was built for.
        """
        client = self._client(household.owner)

        resp = client.post(
            reverse("subscription-apple-client-error"),
            {"code": "sku-not-found"},  # no stage at all
            format="json",
        )

        assert resp.status_code == 201
        assert AppleClientError.objects.get(id=resp.data["id"]).stage == "unknown"

    def test_overlong_free_text_is_truncated_not_rejected(self, household):
        client = self._client(household.owner)

        resp = client.post(
            reverse("subscription-apple-client-error"),
            {"stage": "request-purchase", "message": "x" * 9000},
            format="json",
        )

        assert resp.status_code == 201
        entry = AppleClientError.objects.get(id=resp.data["id"])
        assert len(entry.message) <= 2000

    def test_a_blank_storefront_stays_blank_rather_than_inventing_one(self, household):
        """The client normalises an unreadable storefront to null; we keep that.

        ★ A row reading "" must mean "asked and could not answer", never "never
        asked" — and must never be quietly filled in with a plausible default.
        """
        client = self._client(household.owner)

        resp = client.post(
            reverse("subscription-apple-client-error"),
            {"stage": "preflight", "storefront": None, "sku": "com.x.y"},
            format="json",
        )

        assert resp.status_code == 201
        assert AppleClientError.objects.get(id=resp.data["id"]).storefront == ""


# ---------------------------------------------------------------------------
# H4(a) — production→sandbox verification fallback
# ---------------------------------------------------------------------------


class _Verified:
    """Stand-in for Apple's decoded transaction info."""

    def __init__(self, environment="Sandbox"):
        self.originalTransactionId = "1000000999"  # noqa: N815
        self.productId = "com.benmore.househeld.sub.monthly"  # noqa: N815
        self.expiresDate = int(  # noqa: N815
            (datetime.now(UTC) + timedelta(days=30)).timestamp() * 1000
        )
        self.environment = environment
        self.appAccountToken = None  # noqa: N815
        self.revocationDate = None  # noqa: N815


class TestProductionToSandboxFallback:
    """★ Environment as an OUTPUT of verification, not an input to it."""

    @override_settings(APPLE_IAP_ENVIRONMENT="Production", APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[])
    def test_falls_back_to_sandbox_on_invalid_environment(self, household):
        from apps.subscriptions import assn

        class _VerificationError(Exception):
            def __init__(self):
                self.status = type("S", (), {"name": "INVALID_ENVIRONMENT"})()

        calls: list[object] = []

        def _build(*, sandbox_for_household=None):
            calls.append(sandbox_for_household)

            class _V:
                def verify_and_decode_signed_transaction(self, _payload):
                    # Production attempt (first call) refuses; Sandbox succeeds.
                    if len(calls) == 1:
                        raise _VerificationError()
                    return _Verified()

            return _V()

        with (
            patch.object(assn, "build_verifier", _build),
            patch.object(assn, "roots_healthy", lambda: (True, "")),
            patch(
                "appstoreserverlibrary.signed_data_verifier.VerificationException",
                _VerificationError,
                create=True,
            ),
        ):
            txn = assn.verify_signed_transaction("jws", household=household)

        assert len(calls) == 2, "expected a second, sandbox-pinned attempt"
        # ★ The environment is whatever VERIFIED — read from the payload, not
        # from config. Pre-fix this raised instead of returning anything.
        assert txn.environment == "Sandbox"

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_a_genuinely_bad_signature_is_not_retried(self, household):
        """★ The fallback must not soften a real verification failure."""
        from apps.subscriptions import assn

        class _VerificationError(Exception):
            def __init__(self):
                self.status = type("S", (), {"name": "INVALID_SIGNATURE"})()

        calls: list[object] = []

        def _build(*, sandbox_for_household=None):
            calls.append(sandbox_for_household)

            class _V:
                def verify_and_decode_signed_transaction(self, _payload):
                    raise _VerificationError()

            return _V()

        with (
            patch.object(assn, "build_verifier", _build),
            patch.object(assn, "roots_healthy", lambda: (True, "")),
            patch(
                "appstoreserverlibrary.signed_data_verifier.VerificationException",
                _VerificationError,
                create=True,
            ),
            pytest.raises(assn.AssnVerificationError),
        ):
            assn.verify_signed_transaction("jws", household=household)

        assert len(calls) == 1, "a bad signature must not trigger the sandbox retry"


# ---------------------------------------------------------------------------
# D12 / #739 — auto_renew is tri-state
# ---------------------------------------------------------------------------


class TestAutoRenewIsNotFabricated:
    def _txn(self, *, auto_renew):
        return VerifiedAppleTransaction(
            original_transaction_id="1000000777",
            product_id="com.benmore.househeld.sub.monthly",
            expires_at=datetime.now(UTC) + timedelta(days=30),
            environment="Production",
            app_account_token=uuid.uuid4(),
            is_revoked=False,
            auto_renew=auto_renew,
        )

    def test_a_notification_that_says_renewal_is_off_is_recorded(self, household):
        bind_transaction(txn=self._txn(auto_renew=False), household=household)

        sub = HouseholdSubscription.objects.get(household=household)
        assert sub.apple_auto_renew is False

    def test_a_client_sync_does_not_overwrite_it_back_to_true(self, household):
        """★ THE #739 REGRESSION.

        A bare JWSTransaction carries no renewal info. Pre-fix, `auto_renew`
        defaulted to True and was written unconditionally, so the next client
        sync silently reverted a customer who had genuinely cancelled back to
        "renewing" — the sync path destroyed good data from the notification
        path, not merely failed to add any.
        """
        bind_transaction(txn=self._txn(auto_renew=False), household=household)
        assert HouseholdSubscription.objects.get(household=household).apple_auto_renew is False

        # The client-sync shape: renewal info absent → None.
        bind_transaction(txn=self._txn(auto_renew=None), household=household)

        sub = HouseholdSubscription.objects.get(household=household)
        assert sub.apple_auto_renew is False, "a payload with no renewal info must not assert one"

    def test_other_fields_still_refresh_on_a_renewal_sync(self, household):
        """The narrowed write must not stop the renewal path moving expiry."""
        bind_transaction(txn=self._txn(auto_renew=None), household=household)
        first = HouseholdSubscription.objects.get(household=household).apple_expires_at

        later = self._txn(auto_renew=None)
        object.__setattr__(later, "expires_at", datetime.now(UTC) + timedelta(days=60))
        bind_transaction(txn=later, household=household)

        sub = HouseholdSubscription.objects.get(household=household)
        assert first is not None and sub.apple_expires_at is not None
        assert sub.apple_expires_at > first


# ---------------------------------------------------------------------------
# D11 — the audit row records what Apple sent, not what we expected
# ---------------------------------------------------------------------------


class TestNotificationEnvironmentStamp:
    """★ A column that always agrees with config cannot reveal a mismatch.

    `AppleNotification.environment` was stamped from `_expected_environment()` —
    the deployment's expectation — onto a record of what Apple actually sent.
    It is the field triage reads first, and it was structurally incapable of
    disagreeing with settings. Same tautology `_environment_str` closed on the
    entitlement path.
    """

    @override_settings(APPLE_IAP_ENVIRONMENT="Production")
    def test_a_sandbox_payload_is_stamped_sandbox_on_a_production_box(self):
        from apps.subscriptions import assn
        from apps.subscriptions.models import AppleNotification

        decoded = type(
            "N",
            (),
            {
                "notificationUUID": str(uuid.uuid4()),
                "notificationType": "TEST",
                "subtype": None,
                "data": type("D", (), {"signedTransactionInfo": _Verified("Sandbox")})(),
            },
        )()

        assn.apply_notification(decoded)

        note = AppleNotification.objects.get(notification_uuid=decoded.notificationUUID)
        # Pre-fix this read "Production" — the setting, not the payload.
        assert note.environment == "Sandbox"


# ---------------------------------------------------------------------------
# D21a — resolved_period_end must not return None for an Apple row with no expiry
# ---------------------------------------------------------------------------


class TestResolvedPeriodEndFallback:
    """★ Fixing the CLASS, not the instance.

    `resolved_period_end` already had one fix recorded in its docstring: Stripe
    columns are unwritten on an Apple row, so serialising `current_period_end`
    raw sent null and dates rendered blank. That closed the instance.

    The class came back. An Apple row whose `apple_expires_at` is NULL — every
    household that has never completed an Apple purchase, the review demo
    account included — still resolved to None, and the client rendered a
    dangling "Access until " with nothing after it.
    """

    def test_apple_row_with_no_expiry_falls_back_to_the_stripe_column(self, household):
        now = datetime.now(UTC)
        sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
        sub.provider = HouseholdSubscription.Provider.APPLE
        sub.apple_expires_at = None
        sub.current_period_end = now + timedelta(days=9)
        sub.save()

        # Pre-fix this returned None and the screen rendered "Access until ".
        assert sub.resolved_period_end == sub.current_period_end

    def test_a_verified_apple_expiry_still_wins(self, household):
        """The fallback must not override a real Apple expiry."""
        now = datetime.now(UTC)
        sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
        sub.provider = HouseholdSubscription.Provider.APPLE
        sub.apple_expires_at = now + timedelta(days=30)
        sub.current_period_end = now + timedelta(days=9)  # stale Stripe value
        sub.save()

        assert sub.resolved_period_end == sub.apple_expires_at

    def test_no_date_anywhere_is_still_none_and_must_not_be_invented(self, household):
        """★ The serializer cannot manufacture a date it does not have.

        A household with no expiry on either side genuinely has none. The fix
        here is to stop returning None *when a date exists elsewhere* — not to
        fabricate one. Rendering that absence as words rather than as an empty
        string is the client's half, covered in index.tsx's `accessLine`.
        """
        sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
        sub.provider = HouseholdSubscription.Provider.APPLE
        sub.apple_expires_at = None
        sub.current_period_end = None
        sub.save()

        assert sub.resolved_period_end is None
