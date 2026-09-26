"""``release_apple_binding`` — the reset that ships with the #773 fix.

★ Every case here drives the command through ``call_command``, i.e. through the
real argument parsing and the real ``handle``. The five command tests in #706
went vacuously green by patching a second import binding, and the 409 test this
PR replaces asserted an exception mapping while never constructing the condition
it was named for. Same family of mistake, so: no patching of the thing under
test.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone

from apps.subscriptions.models import HouseholdSubscription
from factories.users import HouseholdFactory

pytestmark = pytest.mark.django_db

OTID = "2000001236861649"


def _bind(household, *, expires_at, token=None, environment="Sandbox"):
    sub, _ = HouseholdSubscription.objects.update_or_create(
        household=household,
        defaults={
            "provider": HouseholdSubscription.Provider.APPLE,
            "apple_original_transaction_id": OTID,
            "apple_product_id": "com.benmore.househeld.sub.monthly",
            "apple_expires_at": expires_at,
            "apple_environment": environment,
            "apple_account_token": token or uuid.uuid4(),
        },
    )
    return sub


def _run(**kwargs):
    out = StringIO()
    call_command("release_apple_binding", original_transaction_id=OTID, stdout=out, **kwargs)
    return out.getvalue()


class TestDryRunIsTheDefault:
    def test_reports_without_writing(self):
        past = timezone.now() - timedelta(days=1)
        sub = _bind(HouseholdFactory(), expires_at=past)

        output = _run()

        assert "DRY RUN" in output
        sub.refresh_from_db()
        assert sub.apple_original_transaction_id == OTID

    def test_names_the_household_it_would_touch(self):
        past = timezone.now() - timedelta(days=1)
        household = HouseholdFactory()
        _bind(household, expires_at=past)

        assert str(household.id) in _run()


class TestExecute:
    def test_clears_every_resolution_field(self):
        """★ The series id AND the account token.

        Resolution order is originalTransactionId → appAccountToken → caller,
        so a release that clears only the series id leaves the row still
        answering "this series is mine" for any transaction minted under that
        token. The binding would look released and behave bound.
        """
        past = timezone.now() - timedelta(days=1)
        sub = _bind(HouseholdFactory(), expires_at=past)

        _run(execute=True)

        sub.refresh_from_db()
        assert sub.apple_original_transaction_id == ""
        assert sub.apple_account_token is None
        assert sub.apple_expires_at is None
        assert sub.apple_product_id == ""
        assert sub.apple_environment == ""
        assert sub.apple_is_revoked is False

    def test_the_released_series_can_then_be_claimed_by_another_household(self):
        """★ The end-to-end point of the reset: not "fields are blank" but
        "somebody else can now bind it". Asserting the fields alone would pass
        even if resolution still found the old row by some other column."""
        from apps.subscriptions.apple import VerifiedAppleTransaction, resolve_household

        past = timezone.now() - timedelta(days=1)
        incumbent = HouseholdFactory()
        _bind(incumbent, expires_at=past)
        newcomer = HouseholdFactory()

        txn = VerifiedAppleTransaction(
            original_transaction_id=OTID,
            product_id="com.benmore.househeld.sub.monthly",
            expires_at=None,
            environment="Sandbox",
        )
        # Positive control: while bound, resolution finds the incumbent.
        assert resolve_household(txn, fallback=newcomer) == incumbent

        _run(execute=True)

        assert resolve_household(txn, fallback=newcomer) == newcomer

    def test_is_idempotent(self):
        past = timezone.now() - timedelta(days=1)
        _bind(HouseholdFactory(), expires_at=past)

        _run(execute=True)
        second = _run(execute=True)

        assert "Nothing to do" in second


class TestFailsClosedOnALiveBinding:
    def test_refuses_an_entitled_binding_without_force(self):
        """★ The guard made to fail on purpose. Releasing a live series takes a
        paying customer's subscription away."""
        future = timezone.now() + timedelta(days=30)
        sub = _bind(HouseholdFactory(), expires_at=future, environment="Production")
        assert sub.apple_entitled is True, "positive control: this row must be entitled"

        with pytest.raises(CommandError, match="ENTITLED"):
            _run(execute=True)

        sub.refresh_from_db()
        assert sub.apple_original_transaction_id == OTID

    def test_force_releases_it_anyway(self):
        future = timezone.now() + timedelta(days=30)
        sub = _bind(HouseholdFactory(), expires_at=future, environment="Production")

        _run(execute=True, force=True)

        sub.refresh_from_db()
        assert sub.apple_original_transaction_id == ""

    def test_an_expired_binding_needs_no_force(self):
        past = timezone.now() - timedelta(days=1)
        sub = _bind(HouseholdFactory(), expires_at=past, environment="Production")
        assert sub.apple_entitled is False, "positive control: this row must NOT be entitled"

        _run(execute=True)

        sub.refresh_from_db()
        assert sub.apple_original_transaction_id == ""


class TestUnknownSeries:
    def test_is_a_clean_no_op_not_an_error(self):
        out = StringIO()
        call_command("release_apple_binding", original_transaction_id="2000000000000000", stdout=out)
        assert "Nothing to do" in out.getvalue()
