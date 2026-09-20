"""Google Play `externaltransactions` reporting — gate, routing, outbox, payload.

Scope: `docs/sweeps/PLAY_EXTERNALTRANSACTIONS_REPORTING_SCOPE.md`.

No Google calls: the Play client sits behind a protocol seam and is faked. No
Stripe calls: invoices are plain dicts matching the real payload shape.

★ Three traps this suite is deliberately built around:

1. **The reportability gate's negative case is a vacuous-pass risk.** "An
   iOS-origin invoice produces zero reports" passes trivially against code that
   reports nothing at all. Every negative assertion here is paired with a
   positive control in the same test, and `TestGateAblation` proves the suite
   fails when the gate is removed.
2. **`pytest-django` hides the autocommit path.** Every test runs in a
   transaction that never commits, so `transaction.on_commit` work is invisible
   and a test can end up asserting the harness. Request-path tests use
   `django_capture_on_commit_callbacks(execute=True)`; the command path uses
   `django_db(transaction=True)`.
3. **Patch where a name is BOUND, not where it is defined.** `attempt_report`
   calls the module-global `get_play_reporting_client`, so the patch target is
   `apps.subscriptions.reporting.get_play_reporting_client`.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.subscriptions import reporting
from apps.subscriptions.models import AndroidLinkToken, ExternalTransactionReport
from apps.subscriptions.reporting import (
    ATTRIBUTION_WINDOW,
    REGION_CODE,
    ReportResult,
    attempt_report,
    build_payload,
    invoice_subscription_id,
    mint_external_transaction_id,
    prune_unconsumed_tokens,
    record_invoice_paid,
    undelivered_reports,
)
from apps.subscriptions.services import handle_webhook_event
from factories import HouseholdFactory

pytestmark = pytest.mark.django_db


# ---------------------------------------------------------------------------
# Builders
# ---------------------------------------------------------------------------

PAID_AT = 1_700_000_000


def make_invoice(
    *,
    invoice_id="in_test_1",
    billing_reason="subscription_create",
    amount_paid=100,
    subscription="sub_test_1",
    currency="usd",
    nested=True,
    household=None,
):
    """A Stripe invoice payload.

    ``nested=True`` puts the subscription id where every post-basil payload
    actually keeps it (``parent.subscription_details.subscription``);
    ``nested=False`` uses the pre-basil top level.

    ``household`` sets ``metadata.household_id`` so `_resolve_household` can
    resolve it — required for tests that go through `handle_webhook_event`
    rather than calling `record_invoice_paid` directly. Without it the handler
    returns early on an unresolvable household and any downstream assertion
    passes for the wrong reason.
    """
    invoice: dict = {
        "id": invoice_id,
        "object": "invoice",
        "billing_reason": billing_reason,
        "amount_paid": amount_paid,
        "currency": currency,
        "status_transitions": {"paid_at": PAID_AT},
        "created": PAID_AT,
        "lines": {"data": [{"description": "HouseHeld"}]},
    }
    if household is not None:
        invoice["metadata"] = {"household_id": str(household.id)}
    if subscription is not None:
        if nested:
            invoice["parent"] = {"subscription_details": {"subscription": subscription}}
        else:
            invoice["subscription"] = subscription
    return invoice


def make_event(obj, *, event_id="evt_test_1", event_type="invoice.paid"):
    return {"id": event_id, "type": event_type, "created": PAID_AT, "data": {"object": obj}}


def mint_token(household, *, token="ett_from_device"):
    return AndroidLinkToken.objects.create(household=household, token=token)


def mint_token_aged(household, *, before_paid_at, token="ett_from_device"):
    """A token created ``before_paid_at`` ahead of the fixture invoice's paid_at.

    ``created_at`` is ``auto_now_add``, so it cannot be set on create and must
    be written with a queryset ``.update()``, which bypasses the field's
    auto behaviour. Everything here is anchored to ``PAID_AT`` rather than to
    the wall clock, because the attribution window is measured between two
    recorded instants and a test that mixed in ``now()`` would drift.
    """
    row = AndroidLinkToken.objects.create(household=household, token=token)
    AndroidLinkToken.objects.filter(pk=row.pk).update(
        created_at=datetime.fromtimestamp(PAID_AT, tz=UTC) - before_paid_at
    )
    row.refresh_from_db()
    return row


class FakeClient:
    """Configurable stand-in for the phase-2 Play client."""

    def __init__(
        self,
        *,
        configured: bool = True,
        ok: bool = True,
        retryable: bool = False,
        raises: Exception | None = None,
    ) -> None:
        self._configured = configured
        self._ok = ok
        self._retryable = retryable
        self._raises = raises
        self.calls: list[tuple[str, dict]] = []

    def is_configured(self) -> bool:
        return self._configured

    def create_transaction(self, *, external_transaction_id, payload):
        self.calls.append((external_transaction_id, payload))
        if self._raises is not None:
            raise self._raises
        return ReportResult(ok=self._ok, retryable=self._retryable, detail="fake")


# ---------------------------------------------------------------------------
# Identifier scheme
# ---------------------------------------------------------------------------


class TestExternalTransactionId:
    def test_satisfies_plays_format_contract(self):
        """1-63 chars, [a-zA-Z0-9_-] only."""
        for _ in range(50):
            value = mint_external_transaction_id()
            assert 1 <= len(value) <= 63
            assert all(c.isalnum() or c in "_-" for c in value), value
            assert value.isascii()

    def test_is_unique_across_mints(self):
        assert len({mint_external_transaction_id() for _ in range(500)}) == 500

    def test_encodes_nothing_about_the_household_or_plan(self):
        """★ No PII, no proprietary info — so nothing recognisable in the id.

        The guard that matters in review: an id must not be derived from the
        household. Two reports for the SAME household must share no prefix.
        """
        household = HouseholdFactory()
        a, b = mint_external_transaction_id(), mint_external_transaction_id()
        assert str(household.id).replace("-", "") not in a
        # A shared 8-char prefix on random 32-hex is ~1 in 4 billion; a derived
        # scheme would share one every time.
        assert a[:8] != b[:8]


# ---------------------------------------------------------------------------
# Stripe payload readers — the basil field move
# ---------------------------------------------------------------------------


class TestInvoiceSubscriptionId:
    def test_reads_the_post_basil_nested_location(self):
        """★ Where every real payload keeps it since 2025-03-31.basil."""
        invoice = make_invoice(subscription="sub_nested", nested=True)
        assert "subscription" not in invoice, "fixture must not also set the top level"
        assert invoice_subscription_id(invoice) == "sub_nested"

    def test_falls_back_to_the_pre_basil_top_level(self):
        invoice = make_invoice(subscription="sub_top", nested=False)
        assert invoice_subscription_id(invoice) == "sub_top"

    def test_prefers_nested_when_both_present(self):
        invoice = make_invoice(subscription="sub_nested", nested=True)
        invoice["subscription"] = "sub_stale"
        assert invoice_subscription_id(invoice) == "sub_nested"

    def test_returns_empty_when_absent(self):
        assert invoice_subscription_id(make_invoice(subscription=None)) == ""

    def test_top_level_only_read_would_have_missed_it(self):
        """Positive control for the trap this helper exists to avoid.

        Proves the fixture really is post-basil shaped: a naive
        ``invoice.get("subscription")`` returns nothing, while the helper
        resolves it. Without this, `test_reads_the_post_basil_nested_location`
        could pass against a fixture that set both.
        """
        invoice = make_invoice(subscription="sub_nested", nested=True)
        assert invoice.get("subscription") is None
        assert invoice_subscription_id(invoice) == "sub_nested"


# ---------------------------------------------------------------------------
# billing_reason routing
# ---------------------------------------------------------------------------


class TestBillingReasonRouting:
    def test_subscription_create_is_the_one_dollar_initial(self):
        """★ $1, not $0 and not $7.99.

        The recurring line is trialled to $0 for 7 days while the one-time $1
        fee bills on the same first invoice, so Stripe issues ONE invoice for
        $1.
        """
        household = HouseholdFactory()
        mint_token(household)
        report = record_invoice_paid(
            household=household,
            invoice=make_invoice(billing_reason="subscription_create", amount_paid=100),
        )
        assert report is not None
        assert report.kind == ExternalTransactionReport.Kind.INITIAL
        assert report.amount_micros == 1_000_000  # $1.00
        assert report.tax_micros == 0

    def test_subscription_cycle_is_a_renewal(self):
        household = HouseholdFactory()
        initial = _android_initial(household, subscription="sub_r")
        report = record_invoice_paid(
            household=household,
            invoice=make_invoice(
                invoice_id="in_renewal",
                billing_reason="subscription_cycle",
                amount_paid=799,
                subscription="sub_r",
            ),
        )
        assert report is not None
        assert report.kind == ExternalTransactionReport.Kind.RENEWAL
        assert report.amount_micros == 7_990_000
        assert report.initial_external_transaction_id == initial.external_transaction_id

    def test_subscription_update_is_a_proration(self):
        household = HouseholdFactory()
        _android_initial(household, subscription="sub_p")
        report = record_invoice_paid(
            household=household,
            invoice=make_invoice(
                invoice_id="in_proration",
                billing_reason="subscription_update",
                amount_paid=3213,
                subscription="sub_p",
            ),
        )
        assert report is not None
        assert report.kind == ExternalTransactionReport.Kind.PRORATION

    def test_unrouted_billing_reason_records_nothing(self):
        """A `manual` invoice is not a programme transaction.

        Positive control: the same household and token DO produce a report for a
        routed reason, so this is the reason being rejected and not the gate.
        """
        household = HouseholdFactory()
        mint_token(household)
        assert record_invoice_paid(household=household, invoice=make_invoice(billing_reason="manual")) is None
        assert ExternalTransactionReport.objects.count() == 0

        assert (
            record_invoice_paid(
                household=household,
                invoice=make_invoice(invoice_id="in_ok", billing_reason="subscription_create"),
            )
            is not None
        )

    def test_genuine_zero_dollar_invoice_is_recorded(self):
        """★ $0 must be reported. Reachable via a 100%-off promo on a repeat
        subscriber (`allow_promotion_codes=True` for non-new households)."""
        household = HouseholdFactory()
        mint_token(household)
        report = record_invoice_paid(
            household=household,
            invoice=make_invoice(billing_reason="subscription_create", amount_paid=0),
        )
        assert report is not None
        assert report.amount_micros == 0
        assert build_payload(report)["originalPreTaxAmount"]["priceMicros"] == "0"

    def test_invoice_without_an_id_is_refused(self):
        household = HouseholdFactory()
        mint_token(household)
        invoice = make_invoice()
        del invoice["id"]
        assert record_invoice_paid(household=household, invoice=invoice) is None


def _android_initial(household, *, subscription="sub_test_1", invoice_id="in_initial"):
    """Helper: a household that really did buy through an Android link-out."""
    mint_token(household)
    report = record_invoice_paid(
        household=household,
        invoice=make_invoice(
            invoice_id=invoice_id,
            billing_reason="subscription_create",
            subscription=subscription,
        ),
    )
    assert report is not None
    return report


# ---------------------------------------------------------------------------
# ★ The reportability gate
# ---------------------------------------------------------------------------


class TestReportabilityGate:
    def test_initial_with_a_token_is_reported_and_consumes_it(self):
        household = HouseholdFactory()
        token = mint_token(household)
        report = record_invoice_paid(household=household, invoice=make_invoice())
        assert report is not None
        token.refresh_from_db()
        assert token.consumed_at is not None
        assert token.consumed_by_id == report.id

    def test_ios_origin_initial_reports_nothing(self):
        """★ The branch that stops us paying Google 10% on iOS revenue.

        POSITIVE CONTROL in-test: the identical invoice, on a household that
        DOES hold a token, produces exactly one report. So the zero below is the
        gate rejecting an untokened purchase — not the recorder being inert.
        """
        ios_household = HouseholdFactory()
        assert record_invoice_paid(household=ios_household, invoice=make_invoice()) is None
        assert ExternalTransactionReport.objects.count() == 0

        android_household = HouseholdFactory()
        mint_token(android_household)
        assert record_invoice_paid(household=android_household, invoice=make_invoice(invoice_id="in_2")) is not None
        assert ExternalTransactionReport.objects.count() == 1

    def test_a_consumed_token_does_not_report_a_second_purchase(self):
        """Tokens are single-use. A second purchase needs a second link-out."""
        household = HouseholdFactory()
        _android_initial(household, subscription="sub_a", invoice_id="in_a")
        assert AndroidLinkToken.objects.filter(consumed_at__isnull=True).count() == 0

        assert (
            record_invoice_paid(
                household=household,
                invoice=make_invoice(invoice_id="in_b", subscription="sub_b"),
            )
            is None
        )
        assert ExternalTransactionReport.objects.count() == 1

    def test_renewal_without_an_android_initial_reports_nothing(self):
        household = HouseholdFactory()
        assert (
            record_invoice_paid(
                household=household,
                invoice=make_invoice(invoice_id="in_r", billing_reason="subscription_cycle", subscription="sub_ios"),
            )
            is None
        )
        assert ExternalTransactionReport.objects.count() == 0

    def test_gate_is_keyed_on_subscription_not_household(self):
        """★ The iOS-then-Android edge, and the reason the key is the subscription.

        One household, two Stripe subscriptions: `sub_ios` (no link-out) and
        `sub_android` (link-out). A renewal on `sub_ios` must report NOTHING
        even though the household demonstrably has an Android-origin
        subscription. Keying on the household would report both.
        """
        household = HouseholdFactory()
        _android_initial(household, subscription="sub_android", invoice_id="in_android")

        # Renewal on the OTHER subscription — same household.
        assert (
            record_invoice_paid(
                household=household,
                invoice=make_invoice(
                    invoice_id="in_ios_renewal",
                    billing_reason="subscription_cycle",
                    subscription="sub_ios",
                ),
            )
            is None
        )
        # POSITIVE CONTROL: the Android subscription's renewal IS reported.
        assert (
            record_invoice_paid(
                household=household,
                invoice=make_invoice(
                    invoice_id="in_android_renewal",
                    billing_reason="subscription_cycle",
                    subscription="sub_android",
                ),
            )
            is not None
        )
        kinds = set(ExternalTransactionReport.objects.values_list("stripe_subscription_id", flat=True))
        assert kinds == {"sub_android"}

    def test_renewal_of_a_subscription_with_no_id_reports_nothing(self):
        """A blank subscription id must not group unrelated renewals together."""
        household = HouseholdFactory()
        _android_initial(household, subscription="sub_x", invoice_id="in_x")
        assert (
            record_invoice_paid(
                household=household,
                invoice=make_invoice(
                    invoice_id="in_blank",
                    billing_reason="subscription_cycle",
                    subscription=None,
                ),
            )
            is None
        )


class TestAttributionWindow:
    """★ Play charges its fee only on transactions completed within 24 hours of
    the link-out, so token EXISTENCE is not sufficient — token AGE decides.

    Reporting outside the window hands Google 10% of revenue it is owed nothing
    on; refusing inside it fails a reporting obligation. Both directions are
    asserted here, and `TestAttributionWindowAblation` proves the pair is not
    passing vacuously.
    """

    def test_inside_the_window_is_reported(self):
        household = HouseholdFactory()
        mint_token_aged(household, before_paid_at=timedelta(hours=23))

        report = record_invoice_paid(household=household, invoice=make_invoice())

        assert report is not None
        assert ExternalTransactionReport.objects.count() == 1

    def test_outside_the_window_is_not_reported(self):
        household = HouseholdFactory()
        mint_token_aged(household, before_paid_at=timedelta(hours=25))

        report = record_invoice_paid(household=household, invoice=make_invoice())

        assert report is None
        assert ExternalTransactionReport.objects.count() == 0

    def test_exactly_at_the_boundary_is_reported(self):
        """Inclusive at exactly 24h. "Within 24 hours" reads inclusive, and at
        the single boundary instant a missed obligation is the worse error of
        the two."""
        household = HouseholdFactory()
        mint_token_aged(household, before_paid_at=ATTRIBUTION_WINDOW)

        assert record_invoice_paid(household=household, invoice=make_invoice()) is not None

    def test_an_expired_token_is_left_unconsumed(self):
        """Not consumed, because no report exists to attribute it to. Age only
        grows, so leaving it cannot cause a later false positive, and it stays
        visible to the 7-day prune and to anyone asking "how often does this
        happen?"."""
        household = HouseholdFactory()
        token = mint_token_aged(household, before_paid_at=timedelta(hours=25))

        record_invoice_paid(household=household, invoice=make_invoice())

        token.refresh_from_db()
        assert token.consumed_at is None
        assert token.consumed_by is None

    def test_a_fresh_relink_after_a_stale_token_is_reported(self):
        """The real user story: link out, back out, come back days later and
        link out AGAIN before buying. The newest token is what counts."""
        household = HouseholdFactory()
        stale = mint_token_aged(household, before_paid_at=timedelta(days=3), token="ett_stale")
        fresh = mint_token_aged(household, before_paid_at=timedelta(minutes=5), token="ett_fresh")

        report = record_invoice_paid(household=household, invoice=make_invoice())

        assert report is not None
        fresh.refresh_from_db()
        stale.refresh_from_db()
        assert fresh.consumed_by_id == report.id
        assert stale.consumed_at is None

    def test_the_window_is_measured_against_the_invoice_not_our_clock(self):
        """★ The subtle one. The fixture invoice is dated 2023 while the test
        runs now, so a `timezone.now()`-based check would compute an age of
        YEARS and refuse every one of these transactions. Both a token just
        before the invoice and one just after it must be accepted — which is
        only true if the comparison uses the invoice's own timestamp.
        """
        inside = HouseholdFactory()
        mint_token_aged(inside, before_paid_at=timedelta(hours=1))
        assert record_invoice_paid(household=inside, invoice=make_invoice(invoice_id="in_a")) is not None

        # Token recorded slightly AFTER the invoice instant — seconds of clock
        # skew between Stripe and our database must not reject a real purchase.
        skewed = HouseholdFactory()
        mint_token_aged(skewed, before_paid_at=timedelta(seconds=-30))
        assert record_invoice_paid(household=skewed, invoice=make_invoice(invoice_id="in_b")) is not None

    def test_renewals_are_unaffected_by_token_age(self):
        """Renewals gate on the initial REPORT, not on a token — they carry
        `initialExternalTransactionId` and no token at all. A series whose
        initial qualified must keep renewing however old that token now is."""
        household = HouseholdFactory()
        mint_token_aged(household, before_paid_at=timedelta(hours=1))
        initial = record_invoice_paid(household=household, invoice=make_invoice(invoice_id="in_init"))
        assert initial is not None

        renewal = record_invoice_paid(
            household=household,
            invoice=make_invoice(invoice_id="in_renew", billing_reason="subscription_cycle"),
        )

        assert renewal is not None
        assert renewal.initial_external_transaction_id == initial.external_transaction_id


class TestAttributionWindowAblation:
    """★ Proves the window pair above is not vacuous.

    Neutralising the age check must make the out-of-window case report. If
    `test_outside_the_window_is_not_reported` were passing because
    `record_invoice_paid` refuses that invoice for some unrelated reason, this
    would fail and say so.
    """

    def test_without_the_window_check_a_stale_token_would_be_reported(self):
        household = HouseholdFactory()
        mint_token_aged(household, before_paid_at=timedelta(hours=25))

        with patch.object(reporting, "_within_attribution_window", return_value=True):
            report = record_invoice_paid(household=household, invoice=make_invoice())

        assert report is not None, "the 25h case must be blocked by the window check, not by something else"
        assert ExternalTransactionReport.objects.count() == 1


class TestGateAblation:
    """★ Proves the gate tests are not vacuous.

    Removes the gate (by pre-seeding a token for every household, which is what
    "no gate" would look like from the recorder's perspective) and asserts the
    iOS case now DOES produce a report. If `test_ios_origin_initial_reports_nothing`
    were passing for the wrong reason, this test would fail.
    """

    def test_without_the_gate_the_ios_invoice_would_be_reported(self):
        household = HouseholdFactory()
        # Ablation: give the "iOS" household a token, i.e. disable the gate's
        # only input.
        mint_token(household)
        assert record_invoice_paid(household=household, invoice=make_invoice()) is not None
        assert ExternalTransactionReport.objects.count() == 1


# ---------------------------------------------------------------------------
# Idempotency
# ---------------------------------------------------------------------------


class TestIdempotency:
    def test_same_invoice_twice_records_one_report(self):
        household = HouseholdFactory()
        mint_token(household)
        first = record_invoice_paid(household=household, invoice=make_invoice())
        second = record_invoice_paid(household=household, invoice=make_invoice())
        assert first is not None
        assert second is None
        assert ExternalTransactionReport.objects.count() == 1

    def test_duplicate_invoice_paid_under_different_event_ids_records_one_report(self):
        """★ The case `SubscriptionEvent`'s dedupe cannot catch.

        Two DIFFERENT `stripe_event_id`s carrying the SAME invoice. The
        display-history table correctly logs two rows (different events); the
        report table must still hold exactly one, because the money moved once.
        That divergence is the whole reason this table has its own constraint.
        """
        household = HouseholdFactory()
        mint_token(household)
        invoice = make_invoice(household=household)

        handle_webhook_event(make_event(invoice, event_id="evt_a"))
        handle_webhook_event(make_event(invoice, event_id="evt_b"))

        # Positive control: the display-history table DID see two distinct
        # events, so the single report below is our own constraint at work and
        # not the handler silently dropping the second delivery.
        from apps.subscriptions.models import SubscriptionEvent

        assert SubscriptionEvent.objects.filter(household=household).count() == 2
        assert ExternalTransactionReport.objects.count() == 1

    def test_db_constraint_is_the_second_layer(self):
        """The pre-check is layer 1; this asserts layer 2 really exists.

        Bypasses `record_invoice_paid` entirely and writes the duplicate row
        directly, which is what a lost race would do.
        """
        household = HouseholdFactory()
        mint_token(household)
        report = record_invoice_paid(household=household, invoice=make_invoice())
        assert report is not None

        with pytest.raises(IntegrityError), transaction.atomic():
            ExternalTransactionReport.objects.create(
                external_transaction_id=mint_external_transaction_id(),
                household=household,
                stripe_invoice_id=report.stripe_invoice_id,
                kind=ExternalTransactionReport.Kind.RENEWAL,
                transaction_time=timezone.now(),
            )

    def test_external_transaction_id_uniqueness_is_enforced_by_the_db(self):
        household = HouseholdFactory()
        shared = mint_external_transaction_id()
        ExternalTransactionReport.objects.create(
            external_transaction_id=shared,
            household=household,
            stripe_invoice_id="in_one",
            kind=ExternalTransactionReport.Kind.INITIAL,
            transaction_time=timezone.now(),
        )
        with pytest.raises(IntegrityError), transaction.atomic():
            ExternalTransactionReport.objects.create(
                external_transaction_id=shared,
                household=household,
                stripe_invoice_id="in_two",
                kind=ExternalTransactionReport.Kind.RENEWAL,
                transaction_time=timezone.now(),
            )

    def test_invoice_constraint_is_partial_so_refund_rows_can_share_blank(self):
        """Reserved refund rows key on a charge, not an invoice — several may
        carry a blank `stripe_invoice_id` without colliding."""
        household = HouseholdFactory()
        for i in range(3):
            ExternalTransactionReport.objects.create(
                external_transaction_id=mint_external_transaction_id(),
                household=household,
                stripe_invoice_id="",
                stripe_charge_id=f"ch_{i}",
                kind=ExternalTransactionReport.Kind.REFUND,
                transaction_time=timezone.now(),
            )
        assert ExternalTransactionReport.objects.filter(stripe_invoice_id="").count() == 3


# ---------------------------------------------------------------------------
# Payload
# ---------------------------------------------------------------------------


class TestPayload:
    def test_initial_carries_the_token_and_no_initial_id(self):
        household = HouseholdFactory()
        mint_token(household, token="ett_abc123")
        report = record_invoice_paid(household=household, invoice=make_invoice())
        assert report is not None

        payload = build_payload(report)
        recurring = payload["recurringTransaction"]
        assert recurring["externalTransactionToken"] == "ett_abc123"
        assert "initialExternalTransactionId" not in recurring
        assert recurring["externalSubscription"] == {"subscriptionType": "RECURRING"}

    def test_renewal_carries_the_initial_id_and_no_token(self):
        """★ Renewals need no token but DO need initialExternalTransactionId."""
        household = HouseholdFactory()
        initial = _android_initial(household, subscription="sub_pay")
        renewal = record_invoice_paid(
            household=household,
            invoice=make_invoice(invoice_id="in_pay_r", billing_reason="subscription_cycle", subscription="sub_pay"),
        )
        assert renewal is not None

        recurring = build_payload(renewal)["recurringTransaction"]
        assert recurring["initialExternalTransactionId"] == initial.external_transaction_id
        assert "externalTransactionToken" not in recurring

    def test_external_transaction_id_is_not_in_the_body(self):
        """It is a REQUIRED QUERY PARAMETER; the body field is output-only."""
        household = HouseholdFactory()
        mint_token(household)
        report = record_invoice_paid(household=household, invoice=make_invoice())
        assert report is not None
        assert "externalTransactionId" not in build_payload(report)

    def test_required_fields_and_formats(self):
        household = HouseholdFactory()
        mint_token(household)
        report = record_invoice_paid(household=household, invoice=make_invoice(amount_paid=3999))
        assert report is not None
        payload = build_payload(report)

        assert payload["userTaxAddress"] == {"regionCode": "US"}
        assert payload["externalContentLinkDetails"] == {"linkType": "LINK_TO_DIGITAL_CONTENT_OFFER"}
        # priceMicros is a STRING in Play's contract, and the currency is
        # uppercase in Google's examples while Stripe gives lowercase.
        assert payload["originalPreTaxAmount"] == {"priceMicros": "39990000", "currency": "USD"}
        assert payload["originalTaxAmount"] == {"priceMicros": "0", "currency": "USD"}
        # RFC3339 with a Z suffix, not +00:00.
        assert payload["transactionTime"] == "2023-11-14T22:13:20Z"

    def test_region_code_constant_is_us(self):
        assert REGION_CODE == "US"


# ---------------------------------------------------------------------------
# The region tripwire
# ---------------------------------------------------------------------------


class TestRegionTripwire:
    @patch("apps.subscriptions.reporting.sentry_sdk.capture_message")
    def test_non_usd_invoice_warns(self, mock_capture):
        household = HouseholdFactory()
        mint_token(household)
        record_invoice_paid(household=household, invoice=make_invoice(currency="gbp"))
        assert mock_capture.called
        assert "gbp" in mock_capture.call_args[0][0]

    @patch("apps.subscriptions.reporting.sentry_sdk.capture_message")
    def test_usd_invoice_is_silent(self, mock_capture):
        household = HouseholdFactory()
        mint_token(household)
        record_invoice_paid(household=household, invoice=make_invoice(currency="usd"))
        assert not mock_capture.called


# ---------------------------------------------------------------------------
# Outbox: attempt_report
# ---------------------------------------------------------------------------


class TestAttemptReport:
    def _pending(self):
        household = HouseholdFactory()
        mint_token(household)
        report = record_invoice_paid(household=household, invoice=make_invoice())
        assert report is not None
        assert report.state == ExternalTransactionReport.State.PENDING
        return report

    def test_unconfigured_client_leaves_the_row_pending_without_burning_an_attempt(self):
        """★ "Not built yet" is not a failed delivery.

        If the stub counted as an attempt, the whole phase-1 backlog would reach
        the max-attempts ceiling before the real client ever ran, and every row
        would carry a misleading `last_error`.
        """
        report = self._pending()
        result = attempt_report(report.pk)
        assert not result.ok
        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.PENDING
        assert report.attempts == 0
        assert report.last_error == ""
        assert report.reported_at is None

    def test_success_marks_reported(self):
        report = self._pending()
        fake = FakeClient(ok=True)
        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            assert attempt_report(report.pk).ok
        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.REPORTED
        assert report.reported_at is not None
        assert report.attempts == 1
        assert len(fake.calls) == 1
        assert fake.calls[0][0] == report.external_transaction_id

    def test_retryable_failure_stays_pending(self):
        report = self._pending()
        fake = FakeClient(ok=False, retryable=True)
        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            attempt_report(report.pk)
        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.PENDING
        assert report.attempts == 1
        assert report.last_error == "fake"

    def test_terminal_failure_marks_failed(self):
        report = self._pending()
        fake = FakeClient(ok=False, retryable=False)
        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            attempt_report(report.pk)
        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.FAILED
        assert report.attempts == 1

    @patch("apps.subscriptions.reporting.sentry_sdk.capture_exception")
    def test_client_exception_never_escapes(self, mock_capture):
        """Load-bearing: an exception escaping an on_commit callback under
        autocommit would abandon the rest of the drain batch."""
        report = self._pending()
        fake = FakeClient(raises=RuntimeError("play exploded"))
        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            result = attempt_report(report.pk)
        assert not result.ok
        assert result.retryable
        assert mock_capture.called
        report.refresh_from_db()
        assert report.state == ExternalTransactionReport.State.PENDING
        assert "play exploded" in report.last_error

    def test_already_reported_row_is_a_noop(self):
        report = self._pending()
        fake = FakeClient(ok=True)
        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            attempt_report(report.pk)
            attempt_report(report.pk)
        assert len(fake.calls) == 1, "a reported row must not be sent twice"
        report.refresh_from_db()
        assert report.attempts == 1

    def test_missing_row_is_handled(self):
        import uuid as _uuid

        assert not attempt_report(_uuid.uuid4()).ok


# ---------------------------------------------------------------------------
# Outbox: the on_commit wiring on the webhook path
# ---------------------------------------------------------------------------


class TestWebhookWiring:
    def test_invoice_paid_queues_a_report_and_attempts_it_on_commit(self, django_capture_on_commit_callbacks):
        """★ Without `execute=True` the on_commit body never runs and this test
        would assert the harness rather than the behaviour."""
        household = HouseholdFactory()
        mint_token(household)
        fake = FakeClient(ok=True)

        with (
            patch.object(reporting, "get_play_reporting_client", return_value=fake),
            django_capture_on_commit_callbacks(execute=True) as callbacks,
        ):
            handle_webhook_event(make_event(make_invoice(household=household)))

        assert callbacks, "expected an on_commit callback to be registered"
        assert len(fake.calls) == 1
        assert ExternalTransactionReport.objects.get().state == ExternalTransactionReport.State.REPORTED

    def test_ios_invoice_registers_no_report_callback(self, django_capture_on_commit_callbacks):
        """Negative case at the WIRING level, not just the recorder.

        POSITIVE CONTROL: the receipt email still goes out, which proves the
        handler ran to completion on a resolvable household. So the absence of a
        Play call is the gate rejecting an untokened purchase — not an early
        return, an unresolvable household, or a dead handler.
        """
        from django.core import mail

        household = HouseholdFactory()  # deliberately NO token
        fake = FakeClient(ok=True)

        with (
            patch.object(reporting, "get_play_reporting_client", return_value=fake),
            django_capture_on_commit_callbacks(execute=True),
        ):
            handle_webhook_event(make_event(make_invoice(household=household)))

        assert not fake.calls
        assert ExternalTransactionReport.objects.count() == 0
        # The control: the handler definitely ran.
        assert len(mail.outbox) == 1

    def test_report_is_not_gated_on_the_subscription_event_dedupe(self):
        """★ The #700 shape, asserted directly.

        A SubscriptionEvent already exists for this `stripe_event_id`, so
        `_log_event` returns None and the email/push side effects are skipped.
        The report must STILL be recorded — it owns its own idempotency, keyed
        on the invoice, and must not inherit a display-history table's dedupe.
        """
        from apps.subscriptions.models import SubscriptionEvent

        household = HouseholdFactory()
        mint_token(household)
        SubscriptionEvent.objects.create(
            household=household,
            stripe_event_id="evt_dup",
            type=SubscriptionEvent.Type.PAYMENT_SUCCEEDED,
            status=SubscriptionEvent.Status.PAID,
            description="pre-existing",
            amount_cents=100,
            occurred_at=timezone.now(),
        )

        handle_webhook_event(make_event(make_invoice(household=household), event_id="evt_dup"))

        assert SubscriptionEvent.objects.filter(stripe_event_id="evt_dup").count() == 1
        assert ExternalTransactionReport.objects.count() == 1


# ---------------------------------------------------------------------------
# Outbox: queue selection
# ---------------------------------------------------------------------------


class TestUndeliveredReports:
    def _row(self, household, *, state, attempts, invoice_id):
        return ExternalTransactionReport.objects.create(
            external_transaction_id=mint_external_transaction_id(),
            household=household,
            stripe_invoice_id=invoice_id,
            kind=ExternalTransactionReport.Kind.RENEWAL,
            transaction_time=timezone.now(),
            state=state,
            attempts=attempts,
        )

    def test_includes_pending_and_failed_excludes_reported(self):
        household = HouseholdFactory()
        self._row(household, state=ExternalTransactionReport.State.PENDING, attempts=0, invoice_id="in_p")
        self._row(household, state=ExternalTransactionReport.State.FAILED, attempts=2, invoice_id="in_f")
        self._row(household, state=ExternalTransactionReport.State.REPORTED, attempts=1, invoice_id="in_done")

        got = {r.stripe_invoice_id for r in undelivered_reports(max_attempts=8, limit=100)}
        assert got == {"in_p", "in_f"}

    def test_respects_the_attempt_ceiling(self):
        household = HouseholdFactory()
        self._row(household, state=ExternalTransactionReport.State.FAILED, attempts=8, invoice_id="in_stuck")
        self._row(household, state=ExternalTransactionReport.State.FAILED, attempts=7, invoice_id="in_live")

        got = {r.stripe_invoice_id for r in undelivered_reports(max_attempts=8, limit=100)}
        assert got == {"in_live"}

    def test_respects_the_batch_limit(self):
        household = HouseholdFactory()
        for i in range(5):
            self._row(household, state=ExternalTransactionReport.State.PENDING, attempts=0, invoice_id=f"in_{i}")
        assert len(undelivered_reports(max_attempts=8, limit=2)) == 2


# ---------------------------------------------------------------------------
# Token housekeeping
# ---------------------------------------------------------------------------


class TestTokenPruning:
    def test_prunes_stale_unconsumed_keeps_recent_and_consumed(self):
        household = HouseholdFactory()

        stale = mint_token(household, token="stale")
        AndroidLinkToken.objects.filter(pk=stale.pk).update(created_at=timezone.now() - timedelta(days=30))
        mint_token(household, token="recent")

        # A consumed token that is ALSO old must survive: it is the payload's
        # only source for the token on its report row.
        consumed = mint_token(household, token="consumed")
        report = record_invoice_paid(household=household, invoice=make_invoice())
        assert report is not None
        consumed.refresh_from_db()
        assert consumed.consumed_at is not None
        AndroidLinkToken.objects.filter(pk=consumed.pk).update(created_at=timezone.now() - timedelta(days=30))

        deleted = prune_unconsumed_tokens()

        assert deleted == 1
        surviving = set(AndroidLinkToken.objects.values_list("token", flat=True))
        assert surviving == {"recent", "consumed"}

    def test_most_recent_unconsumed_token_is_the_one_consumed(self):
        """Two link-outs before a purchase: the later token is the live one."""
        household = HouseholdFactory()
        older = mint_token(household, token="older")
        AndroidLinkToken.objects.filter(pk=older.pk).update(created_at=timezone.now() - timedelta(minutes=10))
        newer = mint_token(household, token="newer")

        report = record_invoice_paid(household=household, invoice=make_invoice())
        assert report is not None
        assert build_payload(report)["recurringTransaction"]["externalTransactionToken"] == "newer"

        newer.refresh_from_db()
        older.refresh_from_db()
        assert newer.consumed_at is not None
        assert older.consumed_at is None


# ---------------------------------------------------------------------------
# Autocommit: the property the drain command depends on
# ---------------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
class TestAutocommitPath:
    def test_on_commit_runs_inline_under_autocommit(self):
        """★ The property that makes the drain command work, asserted for real.

        Management commands run under autocommit, where Django executes
        `on_commit` callbacks INLINE. This test uses `transaction=True` so the
        harness does not hold an outer transaction — under the default
        `django_db` the callback would never fire and the assertion below would
        be meaningless.

        It is also why `report_external_transactions` must NOT wrap its loop in
        `transaction.atomic`: doing so would defer these callbacks to a commit
        the loop never reaches.
        """
        household = HouseholdFactory()
        mint_token(household)
        fake = FakeClient(ok=True)

        with patch.object(reporting, "get_play_reporting_client", return_value=fake):
            handle_webhook_event(make_event(make_invoice(household=household)))

        assert len(fake.calls) == 1, "on_commit did not run inline under autocommit"
        assert ExternalTransactionReport.objects.get().state == ExternalTransactionReport.State.REPORTED
