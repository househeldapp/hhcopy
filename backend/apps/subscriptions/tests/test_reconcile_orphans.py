"""Orphan pass of `reconcile_stripe_subscriptions` (BRYSON_FIVE_REPORTS_RECON §4).

The default reconciliation walks Stripe's listing and matches DOWNWARD onto
local rows, so a local `stripe_subscription_id` that does not exist at Stripe
is never visited. That blind spot is why 12 rows carrying ids from the retired
sandbox account survived the live cutover reading `is_entitled` forever, each
with a Cancel button that returned a 500.

The whole risk of healing that blind spot is the inverse mistake: deactivating
a LIVE payer because the listing happened not to include their subscription.
`test_a_live_subscription_absent_from_the_listing_is_never_touched` is the
guard for exactly that and should be the last test anyone deletes.
"""

from __future__ import annotations

from io import StringIO
from unittest.mock import patch

import pytest
import stripe
from django.core.management import call_command

from apps.subscriptions.models import HouseholdSubscription
from factories import HouseholdFactory

pytestmark = pytest.mark.django_db


def _missing_error() -> stripe.InvalidRequestError:
    """The exact error prod returned for a sandbox id under the live key."""
    return stripe.InvalidRequestError("No such subscription: 'sub_sandbox'", param="id", code="resource_missing")


def _make_sub(*, sub_id: str, status: str = HouseholdSubscription.Status.ACTIVE) -> HouseholdSubscription:
    # `stripe_customer_id` carries a unique constraint, so derive it from the
    # subscription id rather than sharing a literal across rows.
    return HouseholdSubscription.objects.create(
        household=HouseholdFactory(),
        stripe_subscription_id=sub_id,
        stripe_customer_id=f"cus_{sub_id}",
        status=status,
    )


def _run(*args: str) -> str:
    out = StringIO()
    call_command("reconcile_stripe_subscriptions", *args, stdout=out, stderr=StringIO())
    return out.getvalue()


@pytest.fixture(autouse=True)
def _stripe_configured():
    with patch(
        "apps.subscriptions.management.commands.reconcile_stripe_subscriptions._stripe_key_is_placeholder",
        return_value=False,
    ):
        yield


@pytest.fixture()
def empty_listing():
    """Stripe's listing returns nothing — every local row looks 'absent'."""
    with patch(
        "apps.subscriptions.management.commands.reconcile_stripe_subscriptions.stripe.Subscription.list"
    ) as mock_list:
        mock_list.return_value.auto_paging_iter.return_value = iter([])
        yield mock_list


class TestOrphanHealing:
    def test_an_orphan_is_reconciled_to_canceled(self, empty_listing):
        sub = _make_sub(sub_id="sub_sandbox")
        assert sub.is_entitled is True

        with patch(
            "apps.subscriptions.management.commands.reconcile_stripe_subscriptions.stripe.Subscription.retrieve",
            side_effect=_missing_error(),
        ):
            out = _run("--heal-orphans")

        sub.refresh_from_db()
        assert sub.status == HouseholdSubscription.Status.CANCELED
        assert sub.is_entitled is False, "the whole point: entitled-forever must end"
        assert "ORPHAN" in out
        assert "healed 1" in out

    def test_a_live_subscription_absent_from_the_listing_is_never_touched(self, empty_listing):
        """★ THE GUARD THAT PROTECTS A LIVE PAYER.

        `Subscription.list(status="all")` surfaces canceled subscriptions for a
        limited window only, and any future filter or pagination change would
        shrink it further — so absence from the listing is NOT evidence of
        absence at Stripe. Here the listing is empty but the direct retrieve
        SUCCEEDS, which means the row is alive and the listing was incomplete.
        Touching it would deactivate a paying household.
        """
        sub = _make_sub(sub_id="sub_1U4suM5AfCUnwbxw3t49oaGi")

        with patch(
            "apps.subscriptions.management.commands.reconcile_stripe_subscriptions.stripe.Subscription.retrieve",
            return_value={"id": "sub_1U4suM5AfCUnwbxw3t49oaGi", "status": "active"},
        ):
            out = _run("--heal-orphans")

        sub.refresh_from_db()
        assert sub.status == HouseholdSubscription.Status.ACTIVE, "a live payer must survive an incomplete listing"
        assert sub.is_entitled is True
        assert "ALIVE" in out
        assert "healed 0" in out

    def test_an_inconclusive_stripe_error_leaves_the_row_alone(self, empty_listing):
        """ "Cannot tell right now" must read as "change nothing"."""
        sub = _make_sub(sub_id="sub_unknown")

        with patch(
            "apps.subscriptions.management.commands.reconcile_stripe_subscriptions.stripe.Subscription.retrieve",
            side_effect=stripe.APIConnectionError("network down"),
        ):
            out = _run("--heal-orphans")

        sub.refresh_from_db()
        assert sub.status == HouseholdSubscription.Status.ACTIVE
        assert "INDETERMINATE" in out
        assert "1 indeterminate" in out


class TestOrphanPassIsOptIn:
    def test_off_by_default(self, empty_listing):
        sub = _make_sub(sub_id="sub_sandbox")
        with patch(
            "apps.subscriptions.management.commands.reconcile_stripe_subscriptions.stripe.Subscription.retrieve",
            side_effect=_missing_error(),
        ) as mock_retrieve:
            out = _run()
        sub.refresh_from_db()
        assert sub.status == HouseholdSubscription.Status.ACTIVE
        assert mock_retrieve.call_count == 0, "no orphan probing without the flag"
        assert "Orphan pass" not in out

    def test_dry_run_reports_without_writing(self, empty_listing):
        sub = _make_sub(sub_id="sub_sandbox")
        with patch(
            "apps.subscriptions.management.commands.reconcile_stripe_subscriptions.stripe.Subscription.retrieve",
            side_effect=_missing_error(),
        ):
            out = _run("--heal-orphans", "--dry-run")
        sub.refresh_from_db()
        assert sub.status == HouseholdSubscription.Status.ACTIVE, "dry run must not write"
        assert "ORPHAN" in out
        assert "would heal 1" in out


class TestSkipList:
    def test_a_skipped_household_is_untouched_and_reported(self, empty_listing):
        kept = _make_sub(sub_id="sub_sandbox_a")
        skipped = _make_sub(sub_id="sub_sandbox_b")

        with patch(
            "apps.subscriptions.management.commands.reconcile_stripe_subscriptions.stripe.Subscription.retrieve",
            side_effect=_missing_error(),
        ):
            out = _run("--heal-orphans", "--skip-households", str(skipped.household_id))

        kept.refresh_from_db()
        skipped.refresh_from_db()
        assert kept.status == HouseholdSubscription.Status.CANCELED
        assert skipped.status == HouseholdSubscription.Status.ACTIVE, "excluded row must survive"
        # Visible in the output, not silently dropped.
        assert f"SKIP household={skipped.household_id}" in out
        assert "healed 1" in out
