"""Checkout handoff codes — mint, redeem, lifetime, and the prune sweep.

The Android link-out hands Play a `linkUri` that **Play shows to the parent**.
These codes are what let that URL be ours instead of
`checkout.stripe.com/c/pay/cs_live_…`. See `CheckoutHandoff` for the full
argument and the exact lifetime semantics.

★ The two windows are anchored differently and the tests pin both, because the
distinction is the one thing a later reader is most likely to "simplify":

* `expires_at` = mint + 30 min, bounding the FIRST redeem.
* `redeemed_at` + 10 min, bounding RETRIES of that redeem.

★ Every expiry test moves the CLOCK, never the assertion. A test that proved
expiry by asking for a code that was never minted would pass against code with
no expiry logic at all.
"""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.subscriptions.handoff import (
    HANDOFF_GRACE,
    HANDOFF_RETENTION,
    HANDOFF_TTL,
    HandoffUnavailableError,
    generate_code,
    mint_handoff,
    prune_expired_handoffs,
    redeem_handoff,
)
from apps.subscriptions.models import CheckoutHandoff
from factories import SubscriptionPlanFactory

pytestmark = pytest.mark.django_db

CHECKOUT_URL = "/api/subscriptions/checkout/"
REDEEM_URL = "/api/subscriptions/checkout-handoff/redeem/"
STRIPE_URL = "https://checkout.stripe.com/c/pay/cs_test_a1b2c3"


@pytest.fixture()
def handoff(household):
    return mint_handoff(household=household, checkout_url=STRIPE_URL, stripe_session_id="cs_test_a1b2c3")


@pytest.fixture()
def owner_client(api_client: APIClient, household) -> APIClient:
    api_client.force_authenticate(user=household.owner)
    return api_client


@pytest.fixture()
def plan():
    return SubscriptionPlanFactory(stripe_price_id="price_recurring", is_active=True)


# ---------------------------------------------------------------------------
# Codes
# ---------------------------------------------------------------------------


class TestCodeGeneration:
    def test_code_is_the_declared_length_and_alphabet(self):
        code = generate_code()
        assert len(code) == CheckoutHandoff.CODE_LENGTH
        assert set(code) <= set(CheckoutHandoff.CODE_ALPHABET)

    def test_the_alphabet_excludes_characters_that_misread(self):
        # These are the point of using Crockford base32 rather than plain
        # base32: a parent reads this code off Play's screen.
        for ambiguous in "ILOU":
            assert ambiguous not in CheckoutHandoff.CODE_ALPHABET

    def test_codes_do_not_repeat(self):
        assert len({generate_code() for _ in range(200)}) == 200


# ---------------------------------------------------------------------------
# Mint
# ---------------------------------------------------------------------------


class TestMint:
    def test_stores_the_url_against_a_fresh_code(self, household):
        handoff = mint_handoff(household=household, checkout_url=STRIPE_URL)
        assert handoff.checkout_url == STRIPE_URL
        assert handoff.household_id == household.id
        assert handoff.redeemed_at is None

    def test_expiry_is_thirty_minutes_out(self, household):
        before = timezone.now()
        handoff = mint_handoff(household=household, checkout_url=STRIPE_URL)
        assert handoff.expires_at - before >= HANDOFF_TTL - timedelta(seconds=5)
        assert handoff.expires_at - before <= HANDOFF_TTL + timedelta(seconds=5)

    def test_thirty_minutes_is_long_enough_for_a_family_link_consent_detour(self, household):
        """The TTL's whole justification, pinned so a later tightening is loud.

        HouseHeld is child-directed, so Play renders its Family Link consent
        screen between our mint and the parent's arrival — and that can mean a
        second device and a second person. A TTL under about five minutes breaks
        precisely the case we cannot afford to break.
        """
        assert timedelta(minutes=15) <= HANDOFF_TTL


# ---------------------------------------------------------------------------
# Redeem
# ---------------------------------------------------------------------------


class TestRedeem:
    def test_returns_the_stripe_url(self, handoff):
        assert redeem_handoff(handoff.code) == STRIPE_URL

    def test_marks_the_code_redeemed(self, handoff):
        redeem_handoff(handoff.code)
        handoff.refresh_from_db()
        assert handoff.redeemed_at is not None

    def test_unknown_code_is_unavailable(self):
        with pytest.raises(HandoffUnavailableError):
            redeem_handoff("ZZZZZZZZZZZZZZZZ")

    def test_expired_code_is_unavailable(self, handoff):
        handoff.expires_at = timezone.now() - timedelta(seconds=1)
        handoff.save(update_fields=["expires_at"])
        with pytest.raises(HandoffUnavailableError):
            redeem_handoff(handoff.code)

    def test_an_expired_code_is_never_marked_redeemed(self, handoff):
        """Expiry must be checked BEFORE the burn, not after."""
        handoff.expires_at = timezone.now() - timedelta(seconds=1)
        handoff.save(update_fields=["expires_at"])
        with pytest.raises(HandoffUnavailableError):
            redeem_handoff(handoff.code)
        handoff.refresh_from_db()
        assert handoff.redeemed_at is None


class TestGraceWindow:
    """Single-use means one session forever — not that the second request 500s.

    The failure this window exists for: redeem marks the row consumed and then
    the response is lost in flight (tab closed, tunnel dropped). Under strict
    burn-once that is a dead end for a parent who did nothing wrong.
    """

    def test_a_second_redeem_inside_the_window_returns_the_same_url(self, handoff):
        first = redeem_handoff(handoff.code)
        second = redeem_handoff(handoff.code)
        assert first == second == STRIPE_URL

    def test_the_second_redeem_does_not_move_the_window(self, handoff):
        redeem_handoff(handoff.code)
        handoff.refresh_from_db()
        first_redeemed_at = handoff.redeemed_at

        redeem_handoff(handoff.code)
        handoff.refresh_from_db()
        assert handoff.redeemed_at == first_redeemed_at

    def test_past_the_grace_window_it_is_unavailable(self, handoff):
        redeem_handoff(handoff.code)
        handoff.refresh_from_db()
        handoff.redeemed_at = timezone.now() - HANDOFF_GRACE - timedelta(seconds=1)
        handoff.save(update_fields=["redeemed_at"])

        with pytest.raises(HandoffUnavailableError):
            redeem_handoff(handoff.code)

    def test_the_grace_window_survives_the_mint_ttl(self, handoff):
        """A redeem at minute 29 still gets its retries — the windows are
        anchored independently, and this is the case that proves it."""
        redeem_handoff(handoff.code)
        handoff.refresh_from_db()
        # The mint-anchored TTL has now passed, but the redeem was in time.
        handoff.expires_at = timezone.now() - timedelta(seconds=1)
        handoff.save(update_fields=["expires_at"])

        assert redeem_handoff(handoff.code) == STRIPE_URL


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


class TestRedeemEndpoint:
    def test_redeems_without_authentication(self, api_client: APIClient, handoff):
        """★ AllowAny is the design, not an oversight. The caller is a browser
        Play just opened mid-payment: no session, no JWT, no cookie."""
        response = api_client.post(REDEEM_URL, {"code": handoff.code}, format="json")
        assert response.status_code == 200
        assert response.data["url"] == STRIPE_URL

    def test_unknown_code_is_410(self, api_client: APIClient):
        response = api_client.post(REDEEM_URL, {"code": "ZZZZZZZZZZZZZZZZ"}, format="json")
        assert response.status_code == 410
        assert response.data["code"] == "handoff_unavailable"

    def test_expired_code_is_410(self, api_client: APIClient, handoff):
        handoff.expires_at = timezone.now() - timedelta(seconds=1)
        handoff.save(update_fields=["expires_at"])
        response = api_client.post(REDEEM_URL, {"code": handoff.code}, format="json")
        assert response.status_code == 410

    def test_unknown_and_expired_are_indistinguishable(self, api_client: APIClient, handoff):
        """Same status and same body, so a prober cannot enumerate live codes."""
        handoff.expires_at = timezone.now() - timedelta(seconds=1)
        handoff.save(update_fields=["expires_at"])

        expired = api_client.post(REDEEM_URL, {"code": handoff.code}, format="json")
        unknown = api_client.post(REDEEM_URL, {"code": "ZZZZZZZZZZZZZZZZ"}, format="json")

        assert expired.status_code == unknown.status_code
        assert expired.data == unknown.data

    def test_missing_code_is_rejected(self, api_client: APIClient):
        response = api_client.post(REDEEM_URL, {}, format="json")
        assert response.status_code == 400

    def test_the_response_carries_nothing_but_the_url(self, api_client: APIClient, handoff):
        """No household id, no session id, no plan — this is an unauthenticated
        endpoint and the URL is the only thing the page needs."""
        response = api_client.post(REDEEM_URL, {"code": handoff.code}, format="json")
        assert set(response.data.keys()) == {"url"}


class TestCheckoutMintsHandoff:
    """`with_handoff` on the existing checkout call.

    ★ The URL is captured from the session we just created, never from the
    request body. A client-supplied URL would make redeem an open redirect
    wearing our own domain — the precise opposite of what this change is for.
    """

    @patch("apps.subscriptions.views.create_checkout_session")
    def test_handoff_is_absent_unless_requested(self, mock_checkout, owner_client, plan, settings):
        """iOS and web must keep getting exactly what they got before."""
        settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_test"
        mock_checkout.return_value = {"session_id": "cs_test_stub", "url": STRIPE_URL}

        response = owner_client.post(CHECKOUT_URL, {"plan_id": str(plan.id)}, format="json")

        assert response.status_code == 200
        assert "handoff_code" not in response.data
        assert CheckoutHandoff.objects.count() == 0

    @patch("apps.subscriptions.views.create_checkout_session")
    def test_requesting_it_returns_a_code_bound_to_the_stripe_url(
        self, mock_checkout, owner_client, plan, household, settings
    ):
        settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_test"
        mock_checkout.return_value = {"session_id": "cs_test_stub", "url": STRIPE_URL}

        response = owner_client.post(
            CHECKOUT_URL,
            {"plan_id": str(plan.id), "with_handoff": True},
            format="json",
        )
        assert response.status_code == 200

        stored = CheckoutHandoff.objects.get(code=response.data["handoff_code"])
        assert stored.checkout_url == response.data["url"] == STRIPE_URL
        assert stored.household_id == household.id

    @patch("apps.subscriptions.views.create_checkout_session")
    def test_a_client_supplied_url_cannot_become_the_redirect_target(self, mock_checkout, owner_client, plan, settings):
        """The open-redirect guard, stated as a test rather than a comment.

        Redeem forwards a browser to whatever `checkout_url` holds, under our
        own hostname. If a request body could steer that, this change would have
        replaced an ugly-but-honest Stripe URL with a phishing primitive
        wearing our domain.
        """
        settings.STRIPE_PRICE_ID_TRIAL_FEE = "price_trial_fee_test"
        mock_checkout.return_value = {"session_id": "cs_test_stub", "url": STRIPE_URL}

        response = owner_client.post(
            CHECKOUT_URL,
            {
                "plan_id": str(plan.id),
                "with_handoff": True,
                "checkout_url": "https://evil.example.com/phish",
                "url": "https://evil.example.com/phish",
            },
            format="json",
        )
        assert response.status_code == 200

        stored = CheckoutHandoff.objects.get(code=response.data["handoff_code"])
        assert "evil.example.com" not in stored.checkout_url
        assert stored.checkout_url == STRIPE_URL


# ---------------------------------------------------------------------------
# Housekeeping
# ---------------------------------------------------------------------------


class TestPrune:
    def test_keeps_rows_inside_retention(self, handoff):
        assert prune_expired_handoffs() == 0
        assert CheckoutHandoff.objects.filter(pk=handoff.pk).exists()

    def test_deletes_rows_past_retention(self, handoff):
        CheckoutHandoff.objects.filter(pk=handoff.pk).update(
            created_at=timezone.now() - HANDOFF_RETENTION - timedelta(days=1)
        )
        assert prune_expired_handoffs() == 1
        assert not CheckoutHandoff.objects.filter(pk=handoff.pk).exists()

    def test_retention_outlives_usability_by_a_margin(self):
        """Rows stay readable long after they stop working, so anyone
        diagnosing a failed link-out has something to look at."""
        assert HANDOFF_RETENTION > HANDOFF_TTL + HANDOFF_GRACE


class TestPruneIsWiredIntoTheDrain:
    """★ The sweep runs from `drain_outbox`, which is already scheduled.

    A new sweep with its own scheduler entry is a sweep that silently never
    runs — this repo has been bitten by exactly that. This test is the wiring's
    only proof.
    """

    def test_draining_prunes_expired_handoffs(self, household):
        from apps.subscriptions.reporting import drain_outbox

        stale = mint_handoff(household=household, checkout_url=STRIPE_URL)
        CheckoutHandoff.objects.filter(pk=stale.pk).update(
            created_at=timezone.now() - HANDOFF_RETENTION - timedelta(days=1)
        )
        fresh = mint_handoff(household=household, checkout_url=STRIPE_URL)

        summary = drain_outbox(limit=10, max_attempts=5)

        assert summary.handoffs_pruned == 1
        assert not CheckoutHandoff.objects.filter(pk=stale.pk).exists()
        assert CheckoutHandoff.objects.filter(pk=fresh.pk).exists()
