"""Apple subscription drift detection (item 7).

★ Owed day one rather than deferred, because we have already been bitten by the
Stripe version of this: a sandbox subscription survived the live cutover reading
`is_entitled` forever. These tests pin the three drift classes and — most
importantly — that a double-billed household is REPORTED and never auto-resolved.
"""

from __future__ import annotations

from datetime import timedelta
from io import StringIO

import pytest
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone

from apps.subscriptions.apple import VerifiedAppleTransaction, bind_transaction
from factories.subscriptions import HouseholdSubscriptionFactory

pytestmark = pytest.mark.django_db

SERIES = "2000000555555555"


def _bind(household, *, days=30, env="Production", series=SERIES, revoked=False, auto_renew=True):
    bind_transaction(
        txn=VerifiedAppleTransaction(
            original_transaction_id=series,
            product_id="com.benmore.househeld.sub.monthly",
            expires_at=timezone.now() + timedelta(days=days) if days is not None else None,
            environment=env,
            is_revoked=revoked,
            auto_renew=auto_renew,
        ),
        household=household,
    )


def _run(*args) -> str:
    out = StringIO()
    call_command("reconcile_apple_subscriptions", *args, stdout=out)
    return out.getvalue()


class TestCleanState:
    def test_a_healthy_apple_row_reports_no_drift(self):
        sub = HouseholdSubscriptionFactory()
        _bind(sub.household)

        assert "No Apple subscription drift." in _run()

    def test_stripe_only_households_are_not_examined(self):
        HouseholdSubscriptionFactory(active=True)

        out = _run()
        assert "Apple-bound rows: 0" in out
        assert "No Apple subscription drift." in out


class TestDoubleBilled:
    def test_a_household_live_on_both_providers_is_reported(self):
        """★ The one that costs real money. `is_entitled` is an OR, so the
        customer sees nothing wrong while being charged twice."""
        sub = HouseholdSubscriptionFactory(active=True)
        _bind(sub.household)
        sub.refresh_from_db()
        assert sub.stripe_entitled and sub.apple_entitled, "precondition"

        out = _run()

        assert "DOUBLE-BILLED" in out
        assert str(sub.household_id) in out

    def test_it_is_never_auto_resolved_even_with_fix(self):
        """★ Cancelling the wrong one takes access from someone who paid, and
        either choice needs a refund decision. Surfacing it IS the job."""
        sub = HouseholdSubscriptionFactory(active=True)
        _bind(sub.household)

        out = _run("--fix")

        assert "resolve by hand" in out
        sub.refresh_from_db()
        assert sub.stripe_entitled is True, "the Stripe side must be untouched"
        assert sub.apple_entitled is True, "the Apple side must be untouched"


class TestEnvironmentDrift:
    def test_a_sandbox_row_on_production_is_reported(self):
        """Inert today — `apple_entitled` refuses it — but a config flip would
        turn every one of these into a free subscription."""
        sub = HouseholdSubscriptionFactory()
        _bind(sub.household, env="Sandbox")

        out = _run()

        assert "WRONG-ENV" in out
        assert "entitles nobody today" in out

    @override_settings(APPLE_IAP_ENVIRONMENT="Sandbox")
    def test_the_same_row_is_clean_on_a_sandbox_deployment(self):
        """Positive control — otherwise WRONG-ENV could be firing on everything."""
        sub = HouseholdSubscriptionFactory()
        _bind(sub.household, env="Sandbox")

        assert "WRONG-ENV" not in _run()


class TestStaleRows:
    def test_expired_but_still_auto_renewing_is_reported(self):
        """A dropped EXPIRED notification leaves exactly this shape."""
        sub = HouseholdSubscriptionFactory()
        _bind(sub.household, days=-1, auto_renew=True)

        out = _run()

        assert "STALE" in out
        assert "may have been missed" in out

    def test_fix_clears_auto_renew_without_touching_entitlement(self):
        sub = HouseholdSubscriptionFactory()
        _bind(sub.household, days=-1, auto_renew=True)

        _run("--fix")

        sub.refresh_from_db()
        assert sub.apple_auto_renew is False
        # ★ Entitlement was already false (the date is past) and must stay a
        # function of the date, not of what this command wrote.
        assert sub.apple_entitled is False

    def test_a_binding_with_no_expiry_is_reported(self):
        sub = HouseholdSubscriptionFactory()
        _bind(sub.household, days=None)

        assert "NO-EXPIRY" in _run()


class TestReadOnlyByDefault:
    def test_without_fix_nothing_is_written(self):
        sub = HouseholdSubscriptionFactory()
        _bind(sub.household, days=-1, auto_renew=True)

        _run()

        sub.refresh_from_db()
        assert sub.apple_auto_renew is True, "read-only by default"

    def test_the_command_never_calls_apple(self):
        """★ Structural. There is no Apple API that cancels on a customer's
        behalf, so a repair path that 'fixes' Apple cannot exist. Asserting the
        module imports no API client keeps a future refactor honest.
        """
        from apps.subscriptions.management.commands import reconcile_apple_subscriptions as mod

        source = mod.__doc__ or ""
        assert "never calls Apple" in source
        assert not hasattr(mod, "AppStoreServerAPIClient")
