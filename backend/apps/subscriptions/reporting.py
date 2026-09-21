"""Google Play `externaltransactions` reporting — outbox, gate, and payload.

Scope: `docs/sweeps/PLAY_EXTERNALTRANSACTIONS_REPORTING_SCOPE.md`.

Play requires every transaction originating from an Android external content
link to be reported to the Google Play Developer API from our backend. This
module owns everything on OUR side of that boundary:

  * the **reportability gate** — which Stripe invoices are Android-origin at all
    AND fell inside Play's 24-hour attribution window
    (§ ``record_invoice_paid`` / ``_within_attribution_window``),
  * ``billing_reason`` → transaction-kind routing,
  * the opaque ``externalTransactionId`` scheme,
  * the request payload,
  * and the **outbox**: a ``pending`` row written inside the webhook's
    transaction, attempted on commit, and drained by
    ``report_external_transactions``.

★ What is deliberately NOT here: the HTTP client itself. It sits behind the
``PlayReportingClient`` protocol below, lives in ``play_client.py``, and is
faked in tests. When no service-account credential is configured — dev, CI, and
any environment with no business talking to Google — ``get_play_reporting_client()``
returns an unconfigured stub, ``attempt_report`` short-circuits, and rows
accumulate as ``pending`` without burning attempts, so a backlog drains
naturally once a credential is wired. The refund path (``Kind.REFUND``) is still
unbuilt: the columns exist, the mapping does not.

★ Placement rule, learned the hard way (PUSH_INSIDE_TRANSACTION_RECON): the
network call must not run inside ``handle_webhook_event``'s ``@transaction.atomic``
block. But a bare ``transaction.on_commit`` is not sufficient either — an
on_commit failure neither rolls back nor 500s, so Stripe never retries and the
report is silently lost. Hence the outbox: the durable row goes in with the
transaction, the attempt goes out after it, and a scheduled command is the
backstop for both.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

import sentry_sdk
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.users.models import Household

from .handoff import prune_expired_handoffs
from .models import AndroidLinkToken, ExternalTransactionReport

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# ★ Hardcoded, and correct by construction rather than by omission.
#
# `userTaxAddress.regionCode` is required on every report. We do not collect it
# and we do not need to: the external content links programme is US-only ("lets
# you link users in the US to external content"), and Play returns
# BILLING_UNAVAILABLE from `isBillingProgramAvailableAsync` for users outside
# eligible countries. No token can be minted for a non-US user, and no token
# means no report — so every transaction reachable through this module is a US
# user. `administrativeArea` is required only for India.
#
# This is NOT a Stripe configuration gap. For the record, Stripe could not
# supply it reliably anyway: `create_checkout_session` sets no
# `billing_address_collection` (so it defaults to `auto` — "only collect the
# billing address when necessary", typically postal code alone without
# automatic_tax) and no `customer_update`, so a Checkout-collected address is
# never persisted onto the existing Customer and `invoice.customer_address` is
# null by the time a renewal arrives.
#
# `assert_expected_region` below is the tripwire for "the programme expanded and
# nobody told the code".
REGION_CODE = "US"

# Play's `externalContentLinkDetails.linkType`. We link out to a digital content
# offer (a subscription purchase page), NOT to an external app download —
# LINK_TO_APP_DOWNLOAD is the other member of the enum and carries a completely
# different set of obligations (`installedAppPackage`, app registration).
LINK_TYPE_DIGITAL_CONTENT_OFFER = "LINK_TO_DIGITAL_CONTENT_OFFER"

# Play takes amounts as `priceMicros` strings. Stripe gives us integer cents.
MICROS_PER_CENT = 10_000

# Housekeeping only, not a correctness bound — Google does not document a token
# TTL. Unconsumed tokens older than this are pruned so the table does not grow
# without limit from parents who link out and back out.
#
# ★ Deliberately LONGER than ATTRIBUTION_WINDOW below, and the two must not be
# merged. This one answers "when may we forget a row?"; that one answers "is
# this transaction reportable?". Collapsing them would make a storage-retention
# tweak silently move a money boundary.
UNCONSUMED_TOKEN_TTL = timedelta(days=7)

# ★ Play's service fee applies to transactions completed "within 24 hours of
# following an external content link" — so this, not the mere existence of a
# token, is what makes a purchase reportable.
#
# Getting it wrong leaks money in one direction and compliance in the other. Too
# wide and we report purchases Google charges no fee on, handing over 10% of
# revenue we owe nothing on — the same over-reporting leak as reporting iOS
# invoices, just arriving by a different route. Too narrow and we fail to report
# transactions we are obliged to report.
#
# ★ Measured against the INVOICE's own timestamp, never `now()`. A webhook can
# be processed late — Stripe retries, a redelivery, a backlog — and keying on
# our processing time would let a transaction flip from reportable to not
# because a retry took 25 hours. `_invoice_time` is when the money actually
# moved, which is the event Google's rule is about.
ATTRIBUTION_WINDOW = timedelta(hours=24)

# ``billing_reason`` is the discriminator for every invoice-driven report. It is
# the same field `_stamp_consent_from_invoice` already keys on, so the taxonomy
# is not new to this codebase.
#
# ★ `subscription_create` is the $1 signup fee — NOT $0 and NOT $7.99. The
# recurring line is trialled to $0 for 7 days while the one-time $1 fee bills on
# the same first invoice, so Stripe issues ONE invoice for $1. The first
# full-price charge arrives later as `subscription_cycle`.
KIND_BY_BILLING_REASON: dict[str, str] = {
    "subscription_create": ExternalTransactionReport.Kind.INITIAL,
    "subscription_cycle": ExternalTransactionReport.Kind.RENEWAL,
    # The `always_invoice` proration from Switch to Annual. Play lists
    # "upgrades, downgrades" as reportable.
    "subscription_update": ExternalTransactionReport.Kind.PRORATION,
}


# ---------------------------------------------------------------------------
# The Play client seam (phase 1: unconfigured)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ReportResult:
    """Outcome of one attempt to hand a payload to Play.

    ``retryable`` separates "Play was unreachable / 5xx / rate-limited" from
    "Play rejected this payload and always will". A retryable failure leaves the
    row ``pending``; a terminal one marks it ``failed`` so it surfaces in
    alerting rather than being retried forever.
    """

    ok: bool
    retryable: bool
    detail: str


class PlayReportingClient(Protocol):
    """The seam the outbox calls. Implemented by ``play_client.PlayReportingHttpClient``.

    Kept deliberately narrow — one create call and a configuration probe — so
    the real client (google-auth service-account token minting, an access token
    cache, explicit connect/read timeouts, and the HTTP-status → retryable error
    taxonomy) drops in without touching the outbox, the gate, or any of their
    tests. It did: wiring it changed this file by two lines.
    """

    def is_configured(self) -> bool:
        """False when reporting cannot be attempted at all (no credential)."""
        ...

    def create_transaction(self, *, external_transaction_id: str, payload: dict[str, Any]) -> ReportResult:
        """POST one transaction to `externaltransactions`."""
        ...


class UnconfiguredPlayReportingClient:
    """The no-credential stub. Reports nothing and says so.

    ★ This is not a no-op that pretends to succeed — that would mark rows
    ``reported`` and lose them. It declares itself unconfigured, which makes
    ``attempt_report`` leave the row ``pending`` WITHOUT incrementing
    ``attempts`` or writing ``last_error``. "The client is not built yet" is not
    a failed delivery attempt, and conflating the two would fill the outbox with
    misleading error state and trip the max-attempts ceiling before the real
    client ever ran.
    """

    def is_configured(self) -> bool:
        return False

    def create_transaction(self, *, external_transaction_id: str, payload: dict[str, Any]) -> ReportResult:
        # Unreachable via attempt_report, which checks is_configured() first.
        # Explicit rather than `pass` so a future caller that skips the check
        # fails loudly instead of silently dropping a money report.
        raise NotImplementedError("Play reporting client is not configured (no service-account credential).")


def get_play_reporting_client() -> PlayReportingClient:
    """Return the active Play client.

    ★ Tests patch this name — ``apps.subscriptions.reporting.get_play_reporting_client``
    — because that is where ``attempt_report`` BINDS it. Patching where a
    collaborator is defined rather than bound is how the `send_expo_push`
    assertion in #704 passed vacuously.

    ★ This stays the SINGLE binding of the seam. ``play_client`` is imported
    inside the function, not at module scope, for two reasons: it imports
    ``ReportResult`` from here (a module-level import would be circular), and a
    second module-level name would recreate exactly the two-binding shape that
    let five command tests pass vacuously under xdist in #706.
    """
    from .play_client import build_play_reporting_client

    return build_play_reporting_client() or UnconfiguredPlayReportingClient()


# ---------------------------------------------------------------------------
# Identifier scheme
# ---------------------------------------------------------------------------


def mint_external_transaction_id() -> str:
    """A fresh opaque id for one reported transaction.

    Play's constraints: 1-63 characters, ``[a-zA-Z0-9_-]`` only, unique across
    every transaction for the app, and — explicitly — *"You must not include any
    personally identifiable information, proprietary, or confidential
    information as part of this external transaction ID."*

    ``uuid4().hex`` is 32 hex characters: inside the length bound, inside the
    charset, and derived from nothing.

    ★ Do NOT add a prefix or encode anything. Not the plan, not the price, not
    the interval, not the household:

      * Semantic ids (``househeld_annual_3999_…``) leak product and pricing
        structure, which is closer to "proprietary" than anything else on the
        table, and make ids partly guessable.
      * The Stripe invoice id names our payment processor and is a live handle
        in a third-party system.
      * The household UUID is an internal primary key that appears in our own
        API paths; handing it to Google converts an internal identifier into a
        shared one and makes every transaction for one family linkable by id
        alone.

    The trade-off, stated plainly: this id is not re-derivable. That is
    acceptable because the id IS the row — it cannot be lost without losing the
    row that holds it — and it avoids the failure mode of a keyed hash, where
    rotating the key orphans every future renewal from its initial.
    """
    return uuid.uuid4().hex


# ---------------------------------------------------------------------------
# Stripe payload readers
# ---------------------------------------------------------------------------


def invoice_subscription_id(invoice: dict[str, Any]) -> str:
    """Read the subscription id from wherever this invoice payload keeps it.

    ★ Stripe moved ``invoice.subscription`` to
    ``invoice.parent.subscription_details.subscription`` in API version
    **2025-03-31.basil** — the same release that moved ``current_period_*`` off
    the Subscription and onto its items. That predates both versions in play
    here (code pinned at ``2026-01-28.clover``, the live webhook endpoint at
    ``2026-04-22.dahlia``), so on every real payload the top-level field is
    ABSENT.

    Reading only the top level would therefore return "" for every invoice,
    which fails silently and in the worst possible direction: the gate would
    find no initial row for "" and quietly report nothing, or — worse — group
    every household's renewals under one blank subscription id. This is exactly
    the trap ``_period_ts`` documents for the period fields; the same API
    release, the same class of bug.

    Nested first, top level second, so a pre-basil payload (or a test fixture
    written against one) still resolves.
    """
    parent = invoice.get("parent") or {}
    details = parent.get("subscription_details") or {}
    nested = details.get("subscription")
    if isinstance(nested, str) and nested:
        return nested
    top = invoice.get("subscription")
    if isinstance(top, str) and top:
        return top
    return ""


def _invoice_time(invoice: dict[str, Any]) -> datetime:
    """When the money moved, per Stripe — never our clock."""
    transitions = invoice.get("status_transitions") or {}
    ts = transitions.get("paid_at") or invoice.get("created")
    if ts is not None:
        try:
            return datetime.fromtimestamp(int(ts), tz=UTC)
        except (TypeError, ValueError):
            pass
    return timezone.now()


def assert_expected_region(invoice: dict[str, Any]) -> None:
    """Tripwire: warn if an invoice looks like it is not a US transaction.

    ``REGION_CODE`` is hardcoded on the reasoning that the programme is US-only.
    That reasoning is correct today and will stop being correct the day Google
    expands it — at which point nothing in the code would notice. This is the
    thing that notices.

    ★ Deliberate substitution, worth knowing about: the scope doc proposed
    checking the CARD country (``charge.payment_method_details.card.country``),
    which is the more direct signal. It is not available here. On
    ``invoice.paid`` we hold an invoice, not a charge, and resolving the charge
    means a Stripe network call inside the webhook's open transaction — the
    precise anti-pattern this module is built to avoid. Invoice currency is the
    strongest signal available for free: a non-USD invoice cannot be a US
    transaction under a US-only programme. The card-country check belongs with
    the refund path in phase 2, which handles Charge objects anyway.
    """
    currency = (invoice.get("currency") or "").lower()
    if currency and currency != "usd":
        message = (
            f"Play reporting: non-USD invoice currency {currency!r} on a reportable transaction, "
            f"but region_code is hardcoded {REGION_CODE!r}. "
            "If the external content links programme has expanded beyond the US, "
            "reporting.REGION_CODE must become a real lookup."
        )
        logger.warning(message)
        sentry_sdk.capture_message(message, level="warning")


# ---------------------------------------------------------------------------
# The reportability gate
# ---------------------------------------------------------------------------


def _unconsumed_token(household: Household, *, lock: bool = False) -> AndroidLinkToken | None:
    """Most recent unconsumed link token for this household, if any.

    ``lock=True`` takes a row lock so two webhooks arriving together cannot both
    consume the same token and mint two initials for one purchase. Requires an
    open transaction; the webhook path always has one.
    """
    qs = AndroidLinkToken.objects.filter(household=household, consumed_at__isnull=True)
    if lock:
        qs = qs.select_for_update()
    return qs.order_by("-created_at").first()


def _within_attribution_window(token: AndroidLinkToken, transaction_time: datetime) -> bool:
    """Was this transaction completed within Play's fee window of the link-out?

    ★ The age check is deliberately kept OUT of ``_unconsumed_token``'s query,
    even though filtering in SQL would be marginally cheaper and give the same
    answer (the newest unconsumed token is the youngest, so if it is stale they
    all are). Keeping it separate preserves a distinction worth having: "no
    token at all" means iOS or desktop web, while "a token, but too old" means a
    parent genuinely DID link out from Android and converted late. Those are
    different events, only one of them is interesting, and a query that returns
    None for both cannot tell them apart. ``record_invoice_paid`` logs them
    separately for that reason.

    ★ Unbounded below on purpose. A negative delta means the token looks newer
    than the invoice, which in the only realistic case is seconds of clock skew
    between Stripe and our database; rejecting a genuine purchase over that
    would be a compliance failure, and the invoice-id uniqueness constraint
    already bounds the replay case that could otherwise abuse it.
    """
    return transaction_time - token.created_at <= ATTRIBUTION_WINDOW


def initial_report_for_subscription(stripe_subscription_id: str) -> ExternalTransactionReport | None:
    """The Kind.INITIAL row for this subscription, or None if not Android-origin.

    ★ This single query is the whole gate. Its presence means "this subscription
    was bought through an Android external content link", and its
    ``external_transaction_id`` is the ``initialExternalTransactionId`` every
    later report in the series must carry. One fact, one row — nothing to drift
    out of sync with a separate boolean.

    Keyed on the SUBSCRIPTION, never the household: a family can subscribe on
    iOS, cancel, and re-subscribe via Android (or the reverse), and only one of
    those series is reportable.
    """
    if not stripe_subscription_id:
        return None
    return ExternalTransactionReport.objects.filter(
        stripe_subscription_id=stripe_subscription_id,
        kind=ExternalTransactionReport.Kind.INITIAL,
    ).first()


# ---------------------------------------------------------------------------
# Outbox write
# ---------------------------------------------------------------------------


def record_invoice_paid(*, household: Household, invoice: dict[str, Any]) -> ExternalTransactionReport | None:
    """Write a pending report row for a paid invoice, if it is reportable.

    Returns the row when one was created, or ``None`` when this invoice is not
    reportable — which is the common case and NOT an error. Reasons for None:

      * the ``billing_reason`` is not one we report (e.g. ``manual``),
      * ``initial``: no unconsumed Android link token, so this purchase did not
        come from an Android link-out (iOS, or desktop web),
      * ``initial``: a token exists but the transaction happened more than
        ``ATTRIBUTION_WINDOW`` after it, so Play charges no fee on it,
      * ``renewal``/``proration``: no initial report for this subscription, so
        the series is not Android-origin,
      * this invoice has already been recorded (Stripe redelivery).

    Called from inside ``handle_webhook_event``'s transaction. Writes only
    local rows — no network call, and no lock held across one.
    """
    billing_reason = invoice.get("billing_reason") or ""
    kind = KIND_BY_BILLING_REASON.get(billing_reason)
    if kind is None:
        return None

    invoice_id = invoice.get("id") or ""
    if not invoice_id:
        # Without an invoice id there is no idempotency key, and reporting
        # without one risks a duplicate service fee. Refuse rather than guess.
        logger.warning("Play reporting: %s invoice with no id; not recording.", billing_reason)
        return None

    subscription_id = invoice_subscription_id(invoice)

    # Layer 1 of 2 on idempotency: cheap pre-check. Layer 2 is
    # uniq_etr_stripe_invoice_id_nonempty, enforced below.
    if ExternalTransactionReport.objects.filter(stripe_invoice_id=invoice_id).exists():
        return None

    token: AndroidLinkToken | None = None
    initial_id = ""

    # One reading, used for both the attribution check and the reported
    # `transactionTime`, so the window we judge by and the instant we report can
    # never disagree.
    transaction_time = _invoice_time(invoice)

    if kind == ExternalTransactionReport.Kind.INITIAL:
        token = _unconsumed_token(household, lock=True)
        if token is None:
            # Not Android-origin. This is the branch that stops us handing
            # Google 10% of iOS and desktop-web revenue.
            return None
        if not _within_attribution_window(token, transaction_time):
            # Android-origin, but outside Play's fee window: the parent linked
            # out, backed out, and came back later. No fee is owed, so
            # reporting it would pay Google 10% on a transaction it is owed
            # nothing on. Logged distinctly from "no token" — a rise here is
            # worth seeing, because it is real Android-attributable revenue
            # arriving too late to count.
            logger.info(
                "Play reporting: invoice %s has an Android link token but it is %s old "
                "(> %s attribution window); not reporting.",
                invoice_id,
                transaction_time - token.created_at,
                ATTRIBUTION_WINDOW,
            )
            return None
    else:
        initial = initial_report_for_subscription(subscription_id)
        if initial is None:
            return None
        initial_id = initial.external_transaction_id

    assert_expected_region(invoice)

    amount_cents = int(invoice.get("amount_paid") or 0)

    try:
        # Savepoint: a constraint hit here must not poison the caller's
        # transaction (the webhook handler is @transaction.atomic and continues
        # after this call to log the SubscriptionEvent and email the receipt).
        with transaction.atomic():
            report = ExternalTransactionReport.objects.create(
                external_transaction_id=mint_external_transaction_id(),
                initial_external_transaction_id=initial_id,
                household=household,
                stripe_subscription_id=subscription_id,
                stripe_invoice_id=invoice_id,
                kind=kind,
                # No automatic_tax on our Checkout sessions, so `amount_paid` is
                # the whole charge and there is no separate tax component.
                # Play accepts a zero tax amount (its own free-trial example
                # sends "0" for both).
                amount_micros=amount_cents * MICROS_PER_CENT,
                tax_micros=0,
                currency=(invoice.get("currency") or "usd").lower(),
                region_code=REGION_CODE,
                transaction_time=transaction_time,
                state=ExternalTransactionReport.State.PENDING,
            )
            if token is not None:
                token.consumed_at = timezone.now()
                token.consumed_by = report
                token.save(update_fields=["consumed_at", "consumed_by"])
    except IntegrityError:
        # Layer 2 fired: a concurrent webhook won the race on this invoice.
        # Already reported (or queued) by that transaction — nothing to do.
        logger.info("Play reporting: invoice %s already recorded (constraint).", invoice_id)
        return None

    return report


# ---------------------------------------------------------------------------
# Payload
# ---------------------------------------------------------------------------


def build_payload(report: ExternalTransactionReport) -> dict[str, Any]:
    """The `externaltransactions` request body for one report row.

    ``externalTransactionId`` is deliberately absent: it is a REQUIRED QUERY
    PARAMETER on the create call, and the same-named field on the resource is
    output-only. Putting it in the body would be silently ignored.
    """
    recurring: dict[str, Any] = {"externalSubscription": {"subscriptionType": "RECURRING"}}

    if report.kind == ExternalTransactionReport.Kind.INITIAL:
        # Only the initial carries a token. The row that holds it is the one
        # consumed when this report was recorded.
        token = report.consumed_tokens.first()
        if token is not None:
            recurring["externalTransactionToken"] = token.token
    else:
        # ★ Renewals and prorations carry NO token — they carry the pointer back
        # to the first transaction in the series instead.
        recurring["initialExternalTransactionId"] = report.initial_external_transaction_id

    currency = report.currency.upper()
    return {
        "originalPreTaxAmount": {"priceMicros": str(report.amount_micros), "currency": currency},
        "originalTaxAmount": {"priceMicros": str(report.tax_micros), "currency": currency},
        # RFC3339, UTC, `Z` suffix — matching Google's own examples.
        "transactionTime": report.transaction_time.astimezone(UTC).isoformat().replace("+00:00", "Z"),
        "recurringTransaction": recurring,
        "externalContentLinkDetails": {"linkType": LINK_TYPE_DIGITAL_CONTENT_OFFER},
        "userTaxAddress": {"regionCode": report.region_code},
    }


# ---------------------------------------------------------------------------
# Outbox attempt / drain
# ---------------------------------------------------------------------------


def attempt_report(report_id: Any) -> ReportResult:
    """Try to deliver one report row. Never raises.

    Safe to call from ``transaction.on_commit`` (request path) and from the
    drain command (autocommit) — it re-reads the row and owns its own
    transaction for the state write, so the two cannot disagree about the
    outcome.

    Never raising is load-bearing in both callers: an exception escaping an
    on_commit callback under autocommit would propagate into the drain loop and
    abandon the rest of the batch.
    """
    report = ExternalTransactionReport.objects.filter(pk=report_id).first()
    if report is None:
        return ReportResult(ok=False, retryable=False, detail="report row is gone")

    if report.state == ExternalTransactionReport.State.REPORTED:
        return ReportResult(ok=True, retryable=False, detail="already reported")

    client = get_play_reporting_client()
    if not client.is_configured():
        # ★ Leave the row exactly as it is — pending, attempts untouched. See
        # UnconfiguredPlayReportingClient for why this is not a failed attempt.
        return ReportResult(ok=False, retryable=True, detail="play client not configured")

    try:
        result = client.create_transaction(
            external_transaction_id=report.external_transaction_id,
            payload=build_payload(report),
        )
    except Exception as exc:  # noqa: BLE001 — a money report must not crash its caller
        logger.exception("Play reporting: unhandled error reporting %s", report.external_transaction_id)
        sentry_sdk.capture_exception(exc)
        result = ReportResult(ok=False, retryable=True, detail=f"{type(exc).__name__}: {exc}")

    with transaction.atomic():
        locked = ExternalTransactionReport.objects.select_for_update().get(pk=report.pk)
        if locked.state == ExternalTransactionReport.State.REPORTED:
            return ReportResult(ok=True, retryable=False, detail="already reported")
        if result.ok:
            locked.state = ExternalTransactionReport.State.REPORTED
            locked.reported_at = timezone.now()
            locked.last_error = ""
            locked.attempts += 1
        else:
            locked.attempts += 1
            locked.last_error = result.detail[:2000]
            locked.state = (
                ExternalTransactionReport.State.PENDING if result.retryable else ExternalTransactionReport.State.FAILED
            )
        locked.save(update_fields=["state", "reported_at", "last_error", "attempts", "updated_at"])

    return result


@dataclass(frozen=True)
class DrainSummary:
    """Outcome of one outbox drain. Presentation is the command's job."""

    configured: bool
    attempted: int
    reported: int
    failed: int
    left_pending: int
    pruned: int
    # Expired Android checkout-handoff rows swept on the same pass. Counted
    # separately from `pruned`, not folded into it: they are unrelated records
    # with unrelated lifetimes, and one number covering both would make either
    # figure impossible to reason about when diagnosing.
    handoffs_pruned: int
    at_ceiling: int
    failures: list[tuple[str, str]]


def drain_outbox(*, limit: int, max_attempts: int) -> DrainSummary:
    """Attempt every undelivered report, prune stale tokens, and summarise.

    ★ The loop lives HERE, not in the management command, and that placement is
    load-bearing rather than stylistic. ``attempt_report`` resolves the Play
    client through the module-global ``get_play_reporting_client``, so this
    module is the single place where that seam is bound. When the command
    imported the seam itself (``from .reporting import get_play_reporting_client``)
    it held a second, independent binding — and a test patching one did not
    affect the other. Worse, ``call_command`` imports the command module
    lazily, so whether the patch "worked" depended on whether that import
    happened to occur inside a patched block: five command tests passed under
    xdist (fresh worker, module imported while patched) and failed the moment
    the suite ran serially. Same family as the `send_expo_push` vacuous
    assertion in #704.

    Keeping the loop here also matches how `settle_xp_periods` delegates to
    `period_award` — logic in the module, CLI in the command.

    ★ Opens no transaction of its own. Django runs ``on_commit`` callbacks
    inline under autocommit (which is how management commands run), so wrapping
    this in ``transaction.atomic`` would defer every deferred callback to a
    commit the loop never reaches.
    """
    pending = undelivered_reports(max_attempts=max_attempts, limit=limit)

    if not get_play_reporting_client().is_configured():
        # Phase 1: no client, so nothing is attempted and nothing is marked.
        # Reported as `left_pending` rather than as failures — a run that never
        # tried is not a run that failed.
        return DrainSummary(
            configured=False,
            attempted=0,
            reported=0,
            failed=0,
            left_pending=len(pending),
            pruned=prune_unconsumed_tokens(),
            handoffs_pruned=prune_expired_handoffs(),
            at_ceiling=_at_ceiling(max_attempts),
            failures=[],
        )

    reported = 0
    failures: list[tuple[str, str]] = []
    for report in pending:
        result = attempt_report(report.pk)
        if result.ok:
            reported += 1
        else:
            failures.append((report.external_transaction_id, result.detail))

    return DrainSummary(
        configured=True,
        attempted=len(pending),
        reported=reported,
        failed=len(failures),
        left_pending=0,
        pruned=prune_unconsumed_tokens(),
        handoffs_pruned=prune_expired_handoffs(),
        at_ceiling=_at_ceiling(max_attempts),
        failures=failures,
    )


def _at_ceiling(max_attempts: int) -> int:
    """Rows that have exhausted their retries — the number worth alerting on."""
    return ExternalTransactionReport.objects.filter(
        state=ExternalTransactionReport.State.FAILED,
        attempts__gte=max_attempts,
    ).count()


def undelivered_reports(*, max_attempts: int, limit: int) -> list[ExternalTransactionReport]:
    """Rows the drain command should try, oldest first.

    Both ``pending`` and ``failed`` are retried — ``failed`` is a signal for
    alerting, not a grave. ``max_attempts`` is the ceiling that stops a
    permanently-rejected payload being hammered forever.
    """
    return list(
        ExternalTransactionReport.objects.filter(
            state__in=[
                ExternalTransactionReport.State.PENDING,
                ExternalTransactionReport.State.FAILED,
            ],
            attempts__lt=max_attempts,
        ).order_by("created_at")[:limit]
    )


def prune_unconsumed_tokens(*, now: datetime | None = None) -> int:
    """Delete unconsumed link tokens past their housekeeping TTL.

    Consumed rows are kept: they are the audit trail AND the payload's only
    source for the token (``build_payload``).
    """
    cutoff = (now or timezone.now()) - UNCONSUMED_TOKEN_TTL
    deleted, _ = AndroidLinkToken.objects.filter(consumed_at__isnull=True, created_at__lt=cutoff).delete()
    return deleted
