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

from datetime import timedelta

import pytest
from django.test import override_settings
from django.utils import timezone

from factories.subscriptions import HouseholdSubscriptionFactory

pytestmark = pytest.mark.django_db


def _sandbox_sub(**kwargs):
    """A subscription whose ONLY disqualifying property is the environment."""
    sub = HouseholdSubscriptionFactory()
    sub.apple_original_transaction_id = "2000000000000001"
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
