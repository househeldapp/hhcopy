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

    def test_the_view_maps_the_bound_error_to_409(self):
        """★ RENAMED (#773). This tests the VIEW's error mapping and nothing else.

        It used to be called ``test_a_series_bound_elsewhere_is_refused_with_409``
        and it was green for two weeks while that behaviour did not exist: it
        patches ``sync_signed_transaction`` to raise, so it never constructs a
        series bound elsewhere and never asks whether the refusal is reachable.
        It could not have been — see ``TestClientSyncRefusesAForeignSeries``.

        The name was the defect. A test that patches the unit under test can
        only ever assert the wiring around it, and naming it after the behaviour
        it skips is how a missing guard looks covered. Kept, because the mapping
        IS worth pinning — 409 rather than 400 is what lets the client show the
        account-recovery copy — but named for what it actually does.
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


class TestClientSyncRefusesAForeignSeries:
    """★ #773 — the refusal must be REACHABLE, not merely translatable.

    The test above patches ``sync_signed_transaction`` to raise, so it proves
    the view maps the exception to 409 and nothing more. It never constructs a
    series bound elsewhere, so it never asked whether that exception can be
    raised at all — and it could not be. ``sync_signed_transaction`` resolved
    the series to its EXISTING owner and handed that household to
    ``bind_transaction``, whose collision check then compared a value against
    itself and passed. The caller got 200, the client read that as delivery and
    called ``finishTransaction``, and a paying customer was left entitled to
    nothing with no replay.

    Every case here builds the real condition and patches only the signature
    verifier, which is the one thing a test cannot legitimately perform.
    """

    @staticmethod
    def _txn(otid="2000001236861649", token=None):
        return VerifiedAppleTransaction(
            original_transaction_id=otid,
            product_id="com.benmore.househeld.sub.monthly",
            expires_at=None,
            environment="Production",
            app_account_token=token,
        )

    def test_a_series_owned_by_another_household_is_refused(self):
        incumbent = HouseholdFactory()
        HouseholdSubscription.objects.update_or_create(
            household=incumbent,
            defaults={
                "provider": HouseholdSubscription.Provider.APPLE,
                "apple_original_transaction_id": "2000001236861649",
            },
        )
        claimant = HouseholdFactory()

        with patch.object(assn, "verify_signed_transaction", return_value=self._txn()):
            resp = _auth(claimant).post(SYNC_URL, {"signedTransaction": "jws"}, format="json")

        assert resp.status_code == 409
        assert resp.data["code"] == "apple_subscription_already_bound"

    def test_the_claimant_is_not_bound_and_gains_nothing(self):
        incumbent = HouseholdFactory()
        HouseholdSubscription.objects.update_or_create(
            household=incumbent,
            defaults={
                "provider": HouseholdSubscription.Provider.APPLE,
                "apple_original_transaction_id": "2000001236861649",
            },
        )
        claimant = HouseholdFactory()

        with patch.object(assn, "verify_signed_transaction", return_value=self._txn()):
            _auth(claimant).post(SYNC_URL, {"signedTransaction": "jws"}, format="json")

        sub = HouseholdSubscription.objects.filter(household=claimant).first()
        assert sub is None or sub.apple_original_transaction_id == ""
        assert sub is None or sub.is_entitled is False

    def test_the_refusal_is_recorded(self):
        """★ The conflict row must SURVIVE the refusal — the rollback trap."""
        from apps.subscriptions.models import AppleBindingConflict

        incumbent = HouseholdFactory()
        HouseholdSubscription.objects.update_or_create(
            household=incumbent,
            defaults={
                "provider": HouseholdSubscription.Provider.APPLE,
                "apple_original_transaction_id": "2000001236861649",
            },
        )
        claimant = HouseholdFactory()

        with patch.object(assn, "verify_signed_transaction", return_value=self._txn()):
            _auth(claimant).post(SYNC_URL, {"signedTransaction": "jws"}, format="json")

        conflict = AppleBindingConflict.objects.get(apple_original_transaction_id="2000001236861649")
        assert conflict.incumbent_household_id == incumbent.pk
        assert conflict.claimant_household_id == claimant.pk
        assert conflict.source == AppleBindingConflict.Source.CLIENT_SYNC

    def test_a_token_owned_by_another_household_is_also_refused(self):
        """★ Resolution order is otid → token → caller. The token path is the
        duplicate-signup case: a parent who forgot their password and made a
        second account presents a transaction minted under the first one."""
        token = uuid.uuid4()
        incumbent = HouseholdFactory()
        HouseholdSubscription.objects.update_or_create(
            household=incumbent,
            defaults={
                "provider": HouseholdSubscription.Provider.APPLE,
                "apple_account_token": token,
            },
        )
        claimant = HouseholdFactory()

        with patch.object(assn, "verify_signed_transaction", return_value=self._txn(otid="2000009999", token=token)):
            resp = _auth(claimant).post(SYNC_URL, {"signedTransaction": "jws"}, format="json")

        assert resp.status_code == 409

    # ── The other side of the guard: what must STILL work ────────────────────

    def test_the_owner_re_presenting_their_own_series_still_succeeds(self):
        """★ The renewal / restore path. Refusing here would break the endpoint
        for every legitimate caller — a guard that fires on everything is as
        useless as one that never fires."""
        owner = HouseholdFactory()
        HouseholdSubscription.objects.update_or_create(
            household=owner,
            defaults={
                "provider": HouseholdSubscription.Provider.APPLE,
                "apple_original_transaction_id": "2000001236861649",
            },
        )

        with patch.object(assn, "verify_signed_transaction", return_value=self._txn()):
            resp = _auth(owner).post(SYNC_URL, {"signedTransaction": "jws"}, format="json")

        assert resp.status_code == 200

    def test_an_unbound_series_still_binds_to_the_caller(self):
        """★ The webhook-race rescue this endpoint exists for: nothing resolves,
        so the caller is the fallback and wins it."""
        household = HouseholdFactory()

        with patch.object(assn, "verify_signed_transaction", return_value=self._txn(otid="2000007777")):
            resp = _auth(household).post(SYNC_URL, {"signedTransaction": "jws"}, format="json")

        assert resp.status_code == 200
        sub = HouseholdSubscription.objects.get(household=household)
        assert sub.apple_original_transaction_id == "2000007777"
