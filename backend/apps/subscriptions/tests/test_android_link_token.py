"""The Android link-token endpoint and the outbox drain command.

Scope: `docs/sweeps/PLAY_EXTERNALTRANSACTIONS_REPORTING_SCOPE.md`.

`POST /subscriptions/android-link-token/` stores the Play
`externalTransactionToken` the Android client mints immediately before a
link-out. It is deliberately separate from the checkout call because the
*Manage subscription* link-out creates no Checkout session — see the view's
docstring.
"""

from __future__ import annotations

from datetime import timedelta
from io import StringIO
from unittest.mock import patch

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.subscriptions import reporting
from apps.subscriptions.models import AndroidLinkToken, ExternalTransactionReport
from apps.subscriptions.reporting import ReportResult, mint_external_transaction_id
from factories import HouseholdFactory

pytestmark = pytest.mark.django_db

URL = "/api/subscriptions/android-link-token/"


@pytest.fixture()
def owner_client(api_client: APIClient, household) -> APIClient:
    api_client.force_authenticate(user=household.owner)
    return api_client


class FakeClient:
    def __init__(self, *, configured: bool = True, ok: bool = True, retryable: bool = False) -> None:
        self._configured = configured
        self._ok = ok
        self._retryable = retryable
        self.calls: list[str] = []

    def is_configured(self) -> bool:
        return self._configured

    def create_transaction(self, *, external_transaction_id, payload):  # noqa: ARG002
        self.calls.append(external_transaction_id)
        return ReportResult(ok=self._ok, retryable=self._retryable, detail="fake")


# ---------------------------------------------------------------------------
# Endpoint
# ---------------------------------------------------------------------------


class TestAndroidLinkTokenEndpoint:
    def test_stores_the_token_for_the_callers_household(self, owner_client, household):
        resp = owner_client.post(URL, {"token": "ett_device_minted"}, format="json")
        assert resp.status_code == 201

        token = AndroidLinkToken.objects.get()
        assert token.household_id == household.id
        assert token.token == "ett_device_minted"
        assert token.consumed_at is None
        assert resp.json()["id"] == str(token.id)

    def test_requires_auth(self, api_client):
        assert api_client.post(URL, {"token": "ett_x"}, format="json").status_code == 401

    def test_household_is_never_taken_from_the_request_body(self, owner_client, household):
        """★ Authz input rule: the client's household claim is ignored.

        A caller who names someone else's household must still get a token
        bound to their OWN household — otherwise a token could be planted on
        another family and turn their next iOS purchase into a reported (and
        billed) Android transaction.
        """
        victim = HouseholdFactory()
        resp = owner_client.post(
            URL,
            {"token": "ett_spoof", "household_id": str(victim.id), "household": str(victim.id)},
            format="json",
        )
        assert resp.status_code == 201
        assert AndroidLinkToken.objects.get().household_id == household.id
        assert not AndroidLinkToken.objects.filter(household=victim).exists()

    def test_rejects_blank_token(self, owner_client):
        assert owner_client.post(URL, {"token": ""}, format="json").status_code == 400
        assert owner_client.post(URL, {}, format="json").status_code == 400
        assert AndroidLinkToken.objects.count() == 0

    def test_rejects_an_overlong_token(self, owner_client):
        """Bounded so a malformed client cannot write an unbounded string.

        Positive control: one character shorter is accepted, so the rejection
        is the length bound and not a blanket failure.
        """
        assert owner_client.post(URL, {"token": "e" * 1025}, format="json").status_code == 400
        assert owner_client.post(URL, {"token": "e" * 1024}, format="json").status_code == 201

    def test_each_link_out_mints_a_separate_row(self, owner_client):
        """Google: "generate a new token each time the user is linked out"."""
        for i in range(3):
            assert owner_client.post(URL, {"token": f"ett_{i}"}, format="json").status_code == 201
        assert AndroidLinkToken.objects.count() == 3
        assert AndroidLinkToken.objects.filter(consumed_at__isnull=True).count() == 3

    def test_prunes_stale_unconsumed_tokens_on_mint(self, owner_client, household):
        stale = AndroidLinkToken.objects.create(household=household, token="stale")
        AndroidLinkToken.objects.filter(pk=stale.pk).update(created_at=timezone.now() - timedelta(days=30))

        resp = owner_client.post(URL, {"token": "fresh"}, format="json")
        assert resp.status_code == 201
        assert resp.json()["pruned"] == 1
        assert set(AndroidLinkToken.objects.values_list("token", flat=True)) == {"fresh"}


# ---------------------------------------------------------------------------
# Drain command
# ---------------------------------------------------------------------------


def _pending_row(household, *, invoice_id="in_cmd", attempts=0, state=None):
    return ExternalTransactionReport.objects.create(
        external_transaction_id=mint_external_transaction_id(),
        household=household,
        stripe_invoice_id=invoice_id,
        stripe_subscription_id="sub_cmd",
        kind=ExternalTransactionReport.Kind.RENEWAL,
        initial_external_transaction_id=mint_external_transaction_id(),
        transaction_time=timezone.now(),
        attempts=attempts,
        state=state or ExternalTransactionReport.State.PENDING,
    )


class TestReportExternalTransactionsCommand:
    def _run(self, **kwargs):
        out, err = StringIO(), StringIO()
        call_command("report_external_transactions", stdout=out, stderr=err, **kwargs)
        return out.getvalue(), err.getvalue()

    def test_phase_one_unconfigured_client_makes_no_attempts_and_says_so(self):
        """★ A silent "0 failed" would read as a healthy outbox.

        The row must be left untouched — pending, zero attempts — so the
        backlog drains naturally once the real client lands.
        """
        household = HouseholdFactory()
        report = _pending_row(household)

        out, _ = self._run()

        assert "not configured" in out
        assert "1 row(s) left pending" in out
        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.PENDING
        assert report.attempts == 0
        assert report.last_error == ""

    def test_drains_pending_rows_when_configured(self):
        household = HouseholdFactory()
        report = _pending_row(household)
        fake = FakeClient(ok=True)

        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            out, _ = self._run()

        assert "1 reported" in out
        assert fake.calls == [report.external_transaction_id]
        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.REPORTED

    def test_retries_failed_rows_too(self):
        household = HouseholdFactory()
        report = _pending_row(household, attempts=2, state=ExternalTransactionReport.State.FAILED)
        fake = FakeClient(ok=True)

        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            self._run()

        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.REPORTED

    def test_respects_the_attempt_ceiling_and_reports_stuck_rows(self):
        household = HouseholdFactory()
        stuck = _pending_row(
            household,
            invoice_id="in_stuck",
            attempts=8,
            state=ExternalTransactionReport.State.FAILED,
        )
        fake = FakeClient(ok=True)

        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            out, _ = self._run()

        assert fake.calls == [], "a row at the ceiling must not be retried"
        assert "1 at attempt ceiling" in out
        stuck.refresh_from_db()
        assert stuck.attempts == 8

    def test_surfaces_failures_on_stderr(self):
        household = HouseholdFactory()
        report = _pending_row(household)
        fake = FakeClient(ok=False, retryable=True)

        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            out, err = self._run()

        assert "1 failed" in out
        assert report.external_transaction_id in err

    def test_dry_run_touches_nothing(self):
        household = HouseholdFactory()
        report = _pending_row(household)
        fake = FakeClient(ok=True)

        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            out, _ = self._run(dry_run=True)

        assert "would report" in out
        assert fake.calls == []
        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.PENDING
        assert report.attempts == 0

    def test_limit_bounds_the_batch(self):
        household = HouseholdFactory()
        for i in range(4):
            _pending_row(household, invoice_id=f"in_{i}")
        fake = FakeClient(ok=True)

        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            self._run(limit=2)

        assert len(fake.calls) == 2

    def test_seam_has_exactly_one_binding(self):
        """★ Regression guard for a vacuous pass that xdist hid.

        The command used to do
        ``from apps.subscriptions.reporting import get_play_reporting_client``,
        giving the seam a SECOND binding in the command module. Patching
        `reporting.get_play_reporting_client` then had no effect on the command
        — except that `call_command` imports the command module lazily, so if
        that import first happened inside a patched block the mock got bound
        permanently and the test passed. Five command tests passed under 12
        xdist workers and failed the instant the suite ran serially.

        The fix was structural: the drain loop moved into `reporting`, so the
        seam is bound in exactly one module. This asserts that directly, because
        a future refactor could reintroduce the second binding and every
        behavioural test would go quietly green again.
        """
        from apps.subscriptions.management.commands import report_external_transactions as cmd

        # Written as two statements deliberately: a single `assert not
        # hasattr(...), "msg"` is formatted DIFFERENTLY by ruff 0.4.4 (the
        # pre-commit pin) and ruff 0.15.2 (CI), so the two hooks fight over it
        # and one of them always fails. Same skew family as the ruff
        # format-before-push note in DEFERRED.md.
        seam_is_bound_in_command = hasattr(cmd, "get_play_reporting_client")
        assert not seam_is_bound_in_command, "the command must not bind the Play client seam"

    def test_unconfigured_then_configured_in_one_process(self):
        """Order-robustness: no stale binding survives the first run.

        Runs the command unconfigured (the phase-1 state, which is what a real
        first invocation does) and THEN configured. If the seam were captured at
        import time, the second run would still see the unconfigured client and
        report nothing.
        """
        household = HouseholdFactory()
        report = _pending_row(household)

        out_first, _ = self._run()
        assert "not configured" in out_first

        fake = FakeClient(ok=True)
        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            out_second, _ = self._run()

        assert "1 reported" in out_second
        assert fake.calls == [report.external_transaction_id]
        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.REPORTED

    def test_prunes_tokens_even_when_the_client_is_unconfigured(self):
        household = HouseholdFactory()
        stale = AndroidLinkToken.objects.create(household=household, token="stale")
        AndroidLinkToken.objects.filter(pk=stale.pk).update(created_at=timezone.now() - timedelta(days=30))

        out, _ = self._run()

        assert "pruned 1" in out
        assert AndroidLinkToken.objects.count() == 0
