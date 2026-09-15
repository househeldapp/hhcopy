"""The two client-facing Apple endpoints (design a1, item 5).

``/apple/account-token/`` closes the first-purchase binding gap item 3 surfaced.
``/apple/sync/`` is the client-triggered verification path — and the place where
"a device-local read may trigger a check, never assert one" is enforced.
"""

from __future__ import annotations

import uuid
from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from apps.subscriptions import assn
from apps.subscriptions.apple import AppleSubscriptionAlreadyBoundError, VerifiedAppleTransaction
from apps.subscriptions.models import HouseholdSubscription
from factories.users import HouseholdFactory

pytestmark = pytest.mark.django_db

TOKEN_URL = "/api/subscriptions/apple/account-token/"
SYNC_URL = "/api/subscriptions/apple/sync/"


def _auth(household):
    c = APIClient()
    c.force_authenticate(user=household.owner)
    return c


class TestAccountTokenEndpoint:
    def test_requires_authentication(self):
        assert APIClient().post(TOKEN_URL).status_code in (401, 403)

    def test_mints_a_token_on_first_call(self):
        household = HouseholdFactory()

        resp = _auth(household).post(TOKEN_URL)

        assert resp.status_code == 200
        token = resp.data["appAccountToken"]
        uuid.UUID(token)  # raises if not a UUID
        assert HouseholdSubscription.objects.get(household=household).apple_account_token == uuid.UUID(token)

    def test_is_idempotent(self):
        """★ The client asks before every purchase rather than caching, so this
        must be free to call repeatedly."""
        household = HouseholdFactory()
        client = _auth(household)

        first = client.post(TOKEN_URL).data["appAccountToken"]
        second = client.post(TOKEN_URL).data["appAccountToken"]

        assert first == second

    def test_is_not_the_household_id(self):
        """★ Reusing the pk would ship an internal identifier to Apple and could
        never be rotated to break a binding."""
        household = HouseholdFactory()

        token = _auth(household).post(TOKEN_URL).data["appAccountToken"]

        assert token != str(household.id)

    def test_two_households_get_different_tokens(self):
        a, b = HouseholdFactory(), HouseholdFactory()

        ta = _auth(a).post(TOKEN_URL).data["appAccountToken"]
        tb = _auth(b).post(TOKEN_URL).data["appAccountToken"]

        assert ta != tb


class TestSyncEndpoint:
    def test_requires_authentication(self):
        assert APIClient().post(SYNC_URL, {"signedTransaction": "x"}, format="json").status_code in (401, 403)

    def test_rejects_a_body_without_a_signed_transaction(self):
        household = HouseholdFactory()

        resp = _auth(household).post(SYNC_URL, {}, format="json")

        assert resp.status_code == 400

    def test_a_verified_transaction_binds_and_returns_server_state(self):
        household = HouseholdFactory()
        txn = VerifiedAppleTransaction(
            original_transaction_id="2000000444444444",
            product_id="com.benmore.househeld.sub.monthly",
            expires_at=None,
            environment="Production",
        )

        with patch.object(assn, "verify_signed_transaction", return_value=txn):
            resp = _auth(household).post(SYNC_URL, {"signedTransaction": "jws"}, format="json")

        assert resp.status_code == 200
        sub = HouseholdSubscription.objects.get(household=household)
        assert sub.apple_original_transaction_id == "2000000444444444"

    def test_an_unverifiable_transaction_is_400_and_changes_nothing(self):
        """★ The client's claim is worth nothing without the signature."""
        household = HouseholdFactory()

        with patch.object(
            assn,
            "verify_signed_transaction",
            side_effect=assn.AssnVerificationError("bad sig", our_fault=False),
        ):
            resp = _auth(household).post(SYNC_URL, {"signedTransaction": "forged"}, format="json")

        assert resp.status_code == 400
        sub = HouseholdSubscription.objects.filter(household=household).first()
        assert sub is None or sub.apple_original_transaction_id == ""

    def test_a_series_bound_elsewhere_is_refused_with_409(self):
        """★ The caller never wins by asking. Gate A rule 3, over HTTP.

        409 rather than 400 so the client can show the account-recovery copy
        instead of a generic failure — the likeliest cause is a duplicate signup.
        """
        household = HouseholdFactory()

        # ★ Patch the VIEW's binding, not assn's. `views.py` does
        # `from .assn import sync_signed_transaction`, which creates a second
        # binding that `patch.object(assn, ...)` cannot reach — the same
        # second-binding trap that made five command tests vacuously pass in
        # #706. If you patch the wrong one here the test goes green while
        # asserting nothing.
        with patch(
            "apps.subscriptions.views.sync_signed_transaction",
            side_effect=AppleSubscriptionAlreadyBoundError(),
        ):
            resp = _auth(household).post(SYNC_URL, {"signedTransaction": "jws"}, format="json")

        assert resp.status_code == 409
        assert resp.data["code"] == "apple_subscription_already_bound"
        assert "sign in" in resp.data["detail"].lower()
