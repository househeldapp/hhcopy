"""The App Review sandbox exception — and, mostly, everything it must still refuse.

★ Why this exception exists. Apple's own guidance is that an app *in review by
App Review* receives TEST-environment receipts (the classic `21007`
fall-back-to-sandbox rule). With a strict Production-only gate the reviewer's
purchase completes at Apple and is then refused entitlement here, so the app
never unlocks — which reads as "the in-app purchase does not work" and is a 2.1
rejection on the exact feature the submission exists to add.

★ Why it is an allow-list and not a flag. NOTHING in a signed transaction
distinguishes an App Review purchase from any other sandbox purchase — not
`environment`, not `storefront`, not `appAccountToken`. So "accept Sandbox on
production" would necessarily mean "accept every sandbox purchase on earth",
which is the free-subscription hole `APPLE_IAP_ENVIRONMENT` is defaulted closed
to prevent.

★ The ablation these tests exist for: the SAME Sandbox transaction must entitle
a listed household and NOT entitle an unlisted one. Asserting only the refusal
would pass just as happily against a gate that refuses everything; asserting only
the grant would pass against a gate that grants everything. Both directions, on
identical input, or neither proves anything.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.subscriptions import assn
from factories.subscriptions import HouseholdSubscriptionFactory

pytestmark = pytest.mark.django_db


def _sandbox_sub(**kwargs):
    """A subscription whose ONLY disqualifying property is the environment.

    The transaction id is unique per call — `apple_original_transaction_id`
    carries a unique constraint (the anti-bleed control), so a fixed literal
    makes any test that builds two subscriptions fail on the constraint rather
    than on the behaviour under test.
    """
    sub = HouseholdSubscriptionFactory()
    sub.apple_original_transaction_id = str(uuid.uuid4().int)[:16]
    sub.apple_expires_at = timezone.now() + timedelta(days=30)
    sub.apple_is_revoked = False
    sub.apple_environment = kwargs.pop("environment", "Sandbox")
    for k, v in kwargs.items():
        setattr(sub, k, v)
    sub.save()
    return sub


class TestTheAblation:
    """Identical Sandbox transaction, one listed household and one not."""

    def test_listed_household_is_entitled_by_a_sandbox_transaction(self):
        sub = _sandbox_sub()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[str(sub.household_id)],
        ):
            assert sub.apple_entitled is True
            assert sub.is_entitled is True

    def test_unlisted_household_is_not_entitled_by_the_same_transaction(self):
        sub = _sandbox_sub()
        other = HouseholdSubscriptionFactory()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            # Someone else is listed — proves the list is consulted per household
            # rather than behaving as an on/off switch once it is non-empty.
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[str(other.household_id)],
        ):
            assert sub.apple_entitled is False
            assert sub.is_entitled is False

    def test_empty_allowlist_refuses_everyone(self):
        sub = _sandbox_sub()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
        ):
            assert sub.apple_entitled is False

    def test_default_settings_have_an_empty_allowlist(self):
        """Closed until someone opts a household in — no deploy is 'accidentally open'."""
        from django.conf import settings

        assert list(getattr(settings, "APPLE_IAP_SANDBOX_HOUSEHOLD_IDS", [])) == []


class TestWhatTheExceptionStillRefuses:
    """Being on the allow-list relaxes the ENVIRONMENT check and nothing else."""

    def test_unknown_environment_never_entitles_even_when_listed(self):
        sub = _sandbox_sub(environment="UNKNOWN")
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[str(sub.household_id)],
        ):
            assert sub.apple_entitled is False

    def test_revoked_never_entitles_even_when_listed(self):
        sub = _sandbox_sub(apple_is_revoked=True)
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[str(sub.household_id)],
        ):
            assert sub.apple_entitled is False

    def test_expired_never_entitles_even_when_listed(self):
        sub = _sandbox_sub()
        sub.apple_expires_at = timezone.now() - timedelta(minutes=1)
        sub.save()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[str(sub.household_id)],
        ):
            assert sub.apple_entitled is False

    def test_no_expiry_recorded_never_entitles_even_when_listed(self):
        sub = _sandbox_sub()
        sub.apple_expires_at = None
        sub.save()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[str(sub.household_id)],
        ):
            assert sub.apple_entitled is False


class TestTheNormalPathIsUnchanged:
    """Control: the exception must not have altered the ordinary rule."""

    def test_production_transaction_still_entitles_without_any_allowlist(self):
        sub = _sandbox_sub(environment="Production")
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
        ):
            assert sub.apple_entitled is True

    def test_staging_opted_into_sandbox_needs_no_allowlist(self):
        """A box whose APPLE_IAP_ENVIRONMENT is already Sandbox is unaffected."""
        sub = _sandbox_sub()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Sandbox",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
        ):
            assert sub.apple_entitled is True

    def test_a_production_transaction_on_a_listed_household_is_unaffected(self):
        sub = _sandbox_sub(environment="Production")
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[str(sub.household_id)],
        ):
            assert sub.apple_entitled is True


class TestConfigShapes:
    def test_ids_match_as_strings_whatever_the_config_type(self):
        """UUID column vs a config value that is always a string."""
        sub = _sandbox_sub()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[f"  {sub.household_id}  "],
        ):
            assert sub.apple_entitled is True, "surrounding whitespace must not break a match"

    def test_blank_entries_do_not_match_a_household(self):
        sub = _sandbox_sub()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=["", "   "],
        ):
            assert sub.apple_entitled is False


class TestTheTimeBoxedWindow:
    """★ The second exception: covers a reviewer who ignores the notes.

    Ablated the same way as the allow-list — the SAME Sandbox transaction on the
    SAME unlisted household, entitled with the window open and refused with it
    closed. Either assertion alone would pass against a gate that answers
    identically every time.
    """

    def test_open_window_entitles_an_unlisted_household(self):
        sub = _sandbox_sub()
        future = (timezone.now() + timedelta(days=3)).isoformat()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL=future,
        ):
            assert sub.apple_entitled is True

    def test_closed_window_refuses_the_same_unlisted_household(self):
        sub = _sandbox_sub()
        past = (timezone.now() - timedelta(minutes=1)).isoformat()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL=past,
        ):
            assert sub.apple_entitled is False

    def test_unset_window_is_closed(self):
        sub = _sandbox_sub()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL="",
        ):
            assert sub.apple_entitled is False

    def test_unparseable_window_fails_closed(self):
        """★ A typo must fail towards the locked door, never leave it propped open."""
        sub = _sandbox_sub()
        # ★ Two DIFFERENT failure modes, and only the second one bites.
        # parse_datetime RETURNS None for unrecognisable input but RAISES
        # ValueError for well-formed-and-impossible input. The raising cases
        # were absent from this list originally and the bug they expose --
        # every admin write 500ing on a config typo, because is_entitled gates
        # them all -- shipped past a green suite as a result.
        for garbage in (
            "soon",
            "2026-13-45",
            "next tuesday",
            "0",
            "2026-02-30T00:00:00Z",  # raises: day out of range for February
            "2026-01-32T00:00:00Z",  # raises: day out of range
        ):
            with override_settings(
                APPLE_IAP_ENVIRONMENT="Production",
                APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
                APPLE_IAP_SANDBOX_UNTIL=garbage,
            ):
                assert sub.apple_entitled is False, f"{garbage!r} must not open the window"

    def test_naive_timestamps_are_treated_as_utc(self):
        sub = _sandbox_sub()
        naive_future = (timezone.now() + timedelta(days=3)).replace(tzinfo=None).isoformat()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL=naive_future,
        ):
            assert sub.apple_entitled is True

    def test_window_does_not_relax_anything_except_environment(self):
        future = (timezone.now() + timedelta(days=3)).isoformat()
        settings_kwargs = {
            "APPLE_IAP_ENVIRONMENT": "Production",
            "APPLE_IAP_SANDBOX_HOUSEHOLD_IDS": [],
            "APPLE_IAP_SANDBOX_UNTIL": future,
        }
        with override_settings(**settings_kwargs):
            assert _sandbox_sub(environment="UNKNOWN").apple_entitled is False
            assert _sandbox_sub(apple_is_revoked=True).apple_entitled is False
            expired = _sandbox_sub()
            expired.apple_expires_at = timezone.now() - timedelta(minutes=1)
            expired.save()
            assert expired.apple_entitled is False

    def test_closing_the_window_revokes_with_no_data_change(self):
        """★ The whole revocation procedure is a config change.

        apple_entitled is computed at read time with no denormalised copy, so
        the SAME unmodified row flips to un-entitled the moment the window
        closes. No sweep, no migration, no deploy.
        """
        sub = _sandbox_sub()
        snapshot = (sub.apple_expires_at, sub.apple_environment, sub.apple_is_revoked)

        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL=(timezone.now() + timedelta(days=3)).isoformat(),
        ):
            assert sub.apple_entitled is True

        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL="",
        ):
            assert sub.apple_entitled is False

        sub.refresh_from_db()
        assert (sub.apple_expires_at, sub.apple_environment, sub.apple_is_revoked) == snapshot


class TestConfigTypoCannotBreakUnrelatedTraffic:
    """★ The blast radius, not just the feature.

    `_sandbox_window_open` is reached from `is_entitled`, which gates every
    admin write in the app. So a malformed APPLE_IAP_SANDBOX_UNTIL must not be
    able to raise — a typo has to leave the window closed, never take down
    chore creation for households that have nothing to do with Apple.
    """

    IMPOSSIBLE_DATES = ("2026-02-30T00:00:00Z", "2026-01-32T00:00:00Z", "2026-04-31T12:00:00Z")

    def test_a_stripe_subscribed_household_is_unaffected_by_a_malformed_window(self):
        sub = HouseholdSubscriptionFactory()
        sub.status = sub.Status.ACTIVE
        sub.save()
        for bad in self.IMPOSSIBLE_DATES:
            with override_settings(APPLE_IAP_ENVIRONMENT="Production", APPLE_IAP_SANDBOX_UNTIL=bad):
                assert sub.is_entitled is True, f"{bad!r} must not disturb a Stripe household"

    def test_an_unsubscribed_household_still_evaluates_rather_than_raising(self):
        sub = HouseholdSubscriptionFactory()
        for bad in self.IMPOSSIBLE_DATES:
            with override_settings(APPLE_IAP_ENVIRONMENT="Production", APPLE_IAP_SANDBOX_UNTIL=bad):
                assert sub.is_entitled is False

    def test_a_sandbox_household_is_refused_not_crashed(self):
        sub = _sandbox_sub()
        for bad in self.IMPOSSIBLE_DATES:
            with override_settings(
                APPLE_IAP_ENVIRONMENT="Production",
                APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
                APPLE_IAP_SANDBOX_UNTIL=bad,
            ):
                assert sub.apple_entitled is False


# ---------------------------------------------------------------------------
# ★ The exception applied at the VERIFIER, not only at the model
# ---------------------------------------------------------------------------


class TestTheVerifierPin:
    """★ Why this layer needed the exception too, and why the model alone was not enough.

    `apple_entitled` refuses a Sandbox transaction for an unlisted household.
    That is the second layer. The FIRST layer is `build_verifier`, which pins
    Apple's `SignedDataVerifier` to one environment — and a pin of `Production`
    makes the library raise `INVALID_ENVIRONMENT` before the payload decodes at
    all. So a reviewer's TestFlight purchase (always Sandbox) died one layer
    ABOVE the allow-list written to let it through: the allow-list was correct,
    consulted nothing, and the app never unlocked. See
    docs/sweeps/APPLE_IAP_SANDBOX_ENV_PIN_BUILD.md.

    The pin now asks the same question the model asks, of the same settings, so
    the two layers cannot disagree about WHO the exception covers. They remain
    independent — either can still refuse.
    """

    def _pin(self, household_id) -> str:
        """The environment the verifier was actually constructed with.

        Returned as its string value rather than the enum so the assertions read
        as the thing under test ("Sandbox"/"Production") — the same two literals
        the model layer compares — instead of an import handle.
        """
        with patch("appstoreserverlibrary.signed_data_verifier.SignedDataVerifier") as mock:
            assn.build_verifier(sandbox_for_household=household_id)
        return str(mock.call_args.kwargs["environment"].value)

    def test_listed_household_gets_the_sandbox_pin(self):
        hh = uuid.uuid4()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[str(hh)],
            APPLE_IAP_SANDBOX_UNTIL="",
        ):
            env = self._pin(hh)
        assert env == "Sandbox"

    def test_open_window_gets_the_sandbox_pin_for_an_unlisted_household(self):
        future = (timezone.now() + timedelta(days=3)).isoformat()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL=future,
        ):
            env = self._pin(uuid.uuid4())
        assert env == "Sandbox"

    def test_neither_listed_nor_in_window_keeps_the_production_pin(self):
        """★ THE negative control. Without this the two assertions above would
        pass just as happily against a pin hardcoded to Sandbox — which is the
        free-subscription hole, not the fix."""
        past = (timezone.now() - timedelta(days=1)).isoformat()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL=past,
        ):
            env = self._pin(uuid.uuid4())
        assert env == "Production"

    def test_no_household_keeps_the_production_pin_even_with_the_window_open(self):
        """★ The webhook path, which has no authenticated caller and therefore
        cannot name a household. It must be unchanged by this work: a Sandbox
        notification aimed at the production webhook is still refused."""
        future = (timezone.now() + timedelta(days=3)).isoformat()
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Production",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL=future,
        ):
            env = self._pin(None)
        assert env == "Production"

    def test_default_call_is_unchanged(self):
        """No argument at all behaves exactly as before this change.

        ★ Every existing caller — `verify_notification` above all — reaches
        `build_verifier` with no argument. This asserts the new parameter did not
        quietly widen them, even with the window standing open.
        """
        future = (timezone.now() + timedelta(days=3)).isoformat()
        with (
            override_settings(
                APPLE_IAP_ENVIRONMENT="Production",
                APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
                APPLE_IAP_SANDBOX_UNTIL=future,
            ),
            patch("appstoreserverlibrary.signed_data_verifier.SignedDataVerifier") as mock,
        ):
            assn.build_verifier()
        assert mock.call_args.kwargs["environment"].value == "Production"

    def test_sandbox_deployment_still_pins_sandbox_for_everyone(self):
        """Staging opted the whole deployment in; no allow-list required."""
        with override_settings(
            APPLE_IAP_ENVIRONMENT="Sandbox",
            APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
            APPLE_IAP_SANDBOX_UNTIL="",
        ):
            env = self._pin(None)
        assert env == "Sandbox"

    def test_malformed_window_keeps_the_production_pin(self):
        """A config typo must fail towards the locked door at this layer too."""
        for bad in ("soon", "2026-13-45", "2026-02-30T00:00:00Z", "yesterday"):
            with override_settings(
                APPLE_IAP_ENVIRONMENT="Production",
                APPLE_IAP_SANDBOX_HOUSEHOLD_IDS=[],
                APPLE_IAP_SANDBOX_UNTIL=bad,
            ):
                env = self._pin(uuid.uuid4())
            assert env == "Production", f"{bad!r} must not open the pin"
