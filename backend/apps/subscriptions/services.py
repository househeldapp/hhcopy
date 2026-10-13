"""Stripe subscription business logic.

Uses Stripe Checkout (hosted page) to collect payment — the mobile app opens
the returned `url` in an in-app browser. After checkout completes, Stripe
redirects back to the app via a deep link and also sends a webhook which is
the authoritative signal that turns a subscription on locally.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import sentry_sdk
import stripe
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.compliance.models import ConsentAuditEntry
from apps.compliance.services import log_audit
from apps.users.models import Household, Profile

from .models import HouseholdSubscription, SubscriptionEvent, SubscriptionPlan
from .reporting import attempt_report, record_invoice_paid

logger = logging.getLogger(__name__)

stripe.api_key = settings.STRIPE_SECRET_KEY
# Pin the request shape. Left unset, stripe-python sends whichever API version
# that library release defaults to, so a routine dependency bump silently
# changes parameter schemas — that is exactly how the downgrade path shipped
# `phases[iterations]` and 400'd in production against 2026-01-28.clover
# (docs/sweeps/DOWNGRADE_500_DIAGNOSIS.md). Bumping this is a deliberate,
# reviewable act; inheriting it was not.
stripe.api_version = settings.STRIPE_API_VERSION


class SubscriptionError(Exception):
    """Raised when a subscription-flow operation fails in a user-visible way."""


# Stripe's `price.recurring.interval` vocabulary → ours. Anything else
# (day/week) is not a plan we sell and maps to "" = unknown.
_INTERVAL_FROM_STRIPE = {
    "month": SubscriptionPlan.Interval.MONTHLY.value,
    "year": SubscriptionPlan.Interval.YEARLY.value,
}

# The inverse, for building Stripe request payloads from our own plan rows.
_INTERVAL_TO_STRIPE = {ours: theirs for theirs, ours in _INTERVAL_FROM_STRIPE.items()}


def _stripe_error_message(e: stripe.StripeError, *, action: str) -> str:
    """A user-safe message for a Stripe failure, with the detail sent to Sentry.

    Stripe's raw message is diagnostic, not customer copy — it names request
    parameters and internal shapes ("Received unknown parameter:
    phases[iterations]"), so it goes to Sentry and the logs, never to the client.
    Note that ``StripeError.user_message`` is NOT a curated display string
    despite the name; stripe-python documents it as "usually the raw message
    returned by Stripe's API", so passing it through leaks the same detail.

    ``CardError`` is the one case worth forwarding: there the message is the
    decline reason ("Your card was declined."), it is written for the cardholder,
    and withholding it would leave them with no idea what to fix.
    """
    sentry_sdk.capture_exception(e)
    logger.error(
        "Stripe error while attempting to %s: %s (code=%s http_status=%s request_id=%s)",
        action,
        e.__class__.__name__,
        getattr(e, "code", None),
        getattr(e, "http_status", None),
        getattr(e, "request_id", None),
        exc_info=True,
    )
    if isinstance(e, stripe.CardError):
        decline_reason = (e.user_message or "").strip()
        if decline_reason:
            return decline_reason
    return f"We couldn't {action} just now. Please try again, or contact support if it keeps happening."


def _stripe_key_is_placeholder() -> bool:
    key = (settings.STRIPE_SECRET_KEY or "").strip()
    if not key or len(key) < 40:
        return True
    if "local" in key or "placeholder" in key or "stub" in key:
        return True
    return not (key.startswith("sk_test_") or key.startswith("sk_live_"))


# ---------------------------------------------------------------------------
# Customer management
# ---------------------------------------------------------------------------


def ensure_stripe_customer(household: Household) -> str:
    """Return a Stripe customer id for this household, creating it if needed."""
    sub = _get_or_create_subscription(household)
    if sub.stripe_customer_id:
        return sub.stripe_customer_id

    if _stripe_key_is_placeholder():
        raise SubscriptionError("Stripe is not configured on the server. Set STRIPE_SECRET_KEY to a real test key.")

    customer = stripe.Customer.create(
        email=household.owner.email,
        name=household.name,
        metadata={"household_id": str(household.id), "owner_user_id": str(household.owner_id)},
    )
    sub.stripe_customer_id = customer.id
    sub.save(update_fields=["stripe_customer_id"])
    return customer.id


def _get_or_create_subscription(household: Household) -> HouseholdSubscription:
    sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
    return sub


# ---------------------------------------------------------------------------
# Checkout
# ---------------------------------------------------------------------------


def create_consent_checkout_session(
    *,
    household: Household,
    success_url: str,
    cancel_url: str,
) -> dict[str, str]:
    """Create the STANDALONE $1 parental-consent Checkout session (design a1).

    ★ ``mode="payment"``, one price, no subscription. This is the whole point:
    under a1 the recurring subscription is an Apple IAP, and the $1 must be
    visibly **not** a subscription payment — both because that is the truth and
    because it is the 3.1.1 argument (recon §1.6). A charge riding a
    subscription invoice looks like payment for the subscription; a standalone
    charge that unlocks nothing is a verification fee.

    ★ ``purpose=coppa_consent`` in ``payment_intent_data.metadata`` is the
    discriminator the webhook keys on — NOT the amount. Any other PaymentIntent
    that ever exists on this account (a one-off, a dashboard charge) must not be
    mistaken for parental consent.

    ★ ``household_id`` is in the same metadata because ``_resolve_household``
    reads it there first. Without it the webhook would fall back to matching the
    Stripe customer, which works but is a weaker link.

    Promotion codes are not enabled and must not be: a 100%-off code would zero
    the charge and void the monetary-transaction VPC entirely.
    """
    price_id = (settings.STRIPE_PRICE_ID_TRIAL_FEE or "").strip()
    if not price_id:
        raise SubscriptionError("Consent charge price is not configured on the server.")

    customer_id = ensure_stripe_customer(household)
    metadata = {"household_id": str(household.id), "purpose": CONSENT_CHARGE_PURPOSE}

    session = stripe.checkout.Session.create(
        mode="payment",
        customer=customer_id,
        line_items=[{"price": price_id, "quantity": 1}],
        success_url=success_url,
        cancel_url=cancel_url,
        # The marker has to live on the PAYMENT INTENT, not just the session —
        # `payment_intent.succeeded` is what the webhook receives, and it does
        # not carry the session's metadata.
        payment_intent_data={"metadata": metadata},
        metadata=metadata,
        allow_promotion_codes=False,
    )
    return {"url": session.url or "", "sessionId": session.id}


def create_checkout_session(
    *,
    household: Household,
    plan: SubscriptionPlan,
    success_url: str,
    cancel_url: str,
    trial_days: int | None = None,
    trial_fee_price_id: str | None = None,
    allow_promotion_codes: bool = True,
) -> dict[str, str]:
    """Create a Stripe Checkout session and return the URL + id.

    ``success_url`` / ``cancel_url`` are deep links back into the mobile app
    (or landing-site pages) — callers must provide these so the hosted page
    knows where to redirect.

    QA Wave 3 Phase 3: ``trial_fee_price_id`` adds a one-time line item
    alongside the recurring price. The canonical Phase 3 wiring passes
    ``trial_days=7`` + ``trial_fee_price_id=settings.STRIPE_PRICE_ID_TRIAL_FEE``
    so the customer pays $1 upfront, then $7.99/month starts on day 8.
    Stripe's one-time line item bills on the initial invoice; the
    trial_period_days on subscription_data covers only the recurring
    price.
    """
    if _stripe_key_is_placeholder():
        raise SubscriptionError("Stripe is not configured on the server. Set STRIPE_SECRET_KEY to a real test key.")

    customer_id = ensure_stripe_customer(household)

    subscription_data: dict[str, Any] = {
        "metadata": {
            "household_id": str(household.id),
            "plan_id": str(plan.id),
        },
    }
    if trial_days and trial_days > 0:
        subscription_data["trial_period_days"] = trial_days

    line_items: list[dict[str, Any]] = [{"price": plan.stripe_price_id, "quantity": 1}]
    if trial_fee_price_id:
        # The one-time fee bills on the first invoice. Stripe maps a
        # mix of recurring + one-time line items to: charge the
        # one-time amount immediately + apply the trial_period_days
        # only to the recurring item.
        line_items.append({"price": trial_fee_price_id, "quantity": 1})

    session = stripe.checkout.Session.create(
        mode="subscription",
        customer=customer_id,
        line_items=line_items,
        success_url=success_url,
        cancel_url=cancel_url,
        subscription_data=subscription_data,
        allow_promotion_codes=allow_promotion_codes,
        metadata={
            "household_id": str(household.id),
            "plan_id": str(plan.id),
        },
    )
    return {"session_id": session.id, "url": session.url or ""}


# ---------------------------------------------------------------------------
# Cancel / resume
# ---------------------------------------------------------------------------


def _is_missing_at_stripe(e: stripe.StripeError) -> bool:
    """True when Stripe says the object in the request simply isn't there.

    ``resource_missing`` is categorically different from every other
    ``StripeError``: it is not a transient fault we should ask the user to
    retry, it is Stripe telling us our mirror points at something that does
    not exist. Retrying can never succeed, so the callers below reconcile
    the local row instead of surfacing a failure.
    """
    return getattr(e, "code", None) == "resource_missing"


def _mark_subscription_gone(sub: HouseholdSubscription) -> None:
    """Make the local row agree with a Stripe that has no such subscription.

    ``is_entitled`` is ``status in {trialing, active}``, so moving to CANCELED
    is what actually drops paid access — the household ends up not-subscribed
    rather than entitled-forever against a subscription nobody can bill.

    The ``stripe_subscription_id`` / ``stripe_customer_id`` are deliberately
    LEFT IN PLACE: they are the only forensic trail for how the row got into
    this state, and keeping them costs nothing now that every caller handles
    the 404 (a repeat tap simply reconciles again, idempotently). Clearing
    stale Stripe pointers in bulk is a data task, not this code path.
    """
    sub.status = HouseholdSubscription.Status.CANCELED
    sub.cancel_at_period_end = False
    sub.canceled_at = sub.canceled_at or datetime.now(UTC)
    sub.stripe_schedule_id = ""
    sub.pending_plan = None
    sub.pending_plan_effective_at = None
    sub.save(
        update_fields=[
            "status",
            "cancel_at_period_end",
            "canceled_at",
            "stripe_schedule_id",
            "pending_plan",
            "pending_plan_effective_at",
        ]
    )
    logger.warning(
        "Subscription %s is missing at Stripe; local row for household %s reconciled to canceled.",
        sub.stripe_subscription_id,
        sub.household_id,
    )


def cancel_billing_for_deletion(household: Household) -> dict[str, Any]:
    """Stop Stripe billing NOW because the account is being deleted (sweep S-31).

    Account deletion cascades the HouseholdSubscription row away, so after it
    nothing on our side remembers the Stripe subscription — and Stripe keeps
    renewing it against a family with no account left to cancel from. This
    runs BEFORE the cascade and cancels immediately (not at period end: there
    is no account left to use the rest of the period).

    Raises ``SubscriptionError`` when Stripe refuses for any reason other than
    "no such subscription", so the deletion aborts (the caller is atomic) and
    the parent can retry. Deleting the account while the subscription keeps
    billing is the one outcome this must never produce.

    Apple-billed households are untouched: Apple owns that subscription and
    only the parent can cancel it (the client says so before they confirm).
    Returns a ``deletion_log`` step describing what happened.
    """
    step: dict[str, Any] = {"step": "stripe_cancel"}
    sub = HouseholdSubscription.objects.filter(household=household).first()
    if sub is None or not sub.stripe_subscription_id:
        step["result"] = "no_stripe_subscription"
        return step
    step["subscription_id"] = sub.stripe_subscription_id
    if _stripe_key_is_placeholder():
        raise SubscriptionError("Stripe is not configured on the server.")

    if sub.stripe_schedule_id:
        _release_schedule_quietly(sub.stripe_schedule_id)
    try:
        # Retrieve first: cancelling an already-canceled subscription is an
        # error at Stripe, and a subscription the local mirror still thinks is
        # live may already be gone — neither should block the deletion.
        remote = stripe.Subscription.retrieve(sub.stripe_subscription_id)
        if remote.get("status") in {"canceled", "incomplete_expired"}:
            step["result"] = "already_canceled"
            return step
        stripe.Subscription.cancel(sub.stripe_subscription_id)
    except stripe.StripeError as e:
        if _is_missing_at_stripe(e):
            step["result"] = "missing_at_stripe"
            return step
        raise SubscriptionError(
            _stripe_error_message(e, action="cancel your subscription before deleting the account")
        ) from e
    step["result"] = "canceled"
    return step


def cancel_at_period_end(household: Household) -> HouseholdSubscription:
    sub = _get_or_create_subscription(household)
    if not sub.stripe_subscription_id:
        raise SubscriptionError("No active subscription to cancel.")

    if _stripe_key_is_placeholder():
        raise SubscriptionError("Stripe is not configured on the server.")

    # A pending period-end downgrade and a period-end cancel both fire at the
    # same instant and contradict each other (phase 1 would start a monthly
    # term on a subscription that is supposed to end). Cancelling wins: drop
    # the schedule first (ANNUAL_DOWNGRADE_RECON §2a decided this). Best
    # effort — a schedule Stripe has already released must not block a cancel.
    if sub.stripe_schedule_id:
        _release_schedule_quietly(sub.stripe_schedule_id)
        _clear_pending_plan_change(sub)

    # Same single boundary as switch_plan. Without it a raw StripeError is an
    # uncaught 500 with no message — which is exactly what a live household hit
    # when its row pointed at a subscription from another Stripe account
    # (BRYSON_FIVE_REPORTS_RECON §4).
    try:
        stripe.Subscription.modify(sub.stripe_subscription_id, cancel_at_period_end=True)
    except stripe.StripeError as e:
        if _is_missing_at_stripe(e):
            # The subscription is already gone, so the user's intent — stop
            # being subscribed — is satisfied. Reconcile and report success
            # rather than making them stare at an error about a subscription
            # that cannot bill them anyway.
            _stripe_error_message(e, action="cancel your subscription")
            _mark_subscription_gone(sub)
            _log_event(
                household=household,
                type=SubscriptionEvent.Type.SUBSCRIPTION_CANCELED,
                status=SubscriptionEvent.Status.INFO,
                description="Subscription was already gone at Stripe; marked canceled.",
                amount_cents=0,
                occurred_at=datetime.now(UTC),
            )
            return sub
        raise SubscriptionError(_stripe_error_message(e, action="cancel your subscription")) from e

    sub.cancel_at_period_end = True
    sub.save(update_fields=["cancel_at_period_end"])
    # Status flips on webhook; we optimistically set a soft 'canceled' hint.
    _log_event(
        household=household,
        type=SubscriptionEvent.Type.SUBSCRIPTION_CANCELED,
        status=SubscriptionEvent.Status.INFO,
        description="Subscription will cancel at period end.",
        amount_cents=0,
        occurred_at=datetime.now(UTC),
    )
    return sub


def resume_subscription(household: Household) -> HouseholdSubscription:
    """Undo a scheduled cancel (subscription still active)."""
    sub = _get_or_create_subscription(household)
    if not sub.stripe_subscription_id:
        raise SubscriptionError("No subscription to resume.")
    if _stripe_key_is_placeholder():
        raise SubscriptionError("Stripe is not configured on the server.")

    try:
        stripe.Subscription.modify(sub.stripe_subscription_id, cancel_at_period_end=False)
    except stripe.StripeError as e:
        if _is_missing_at_stripe(e):
            # Resume is the one action a missing subscription cannot satisfy:
            # there is nothing to put back. Reconcile the row anyway — the
            # household really is not subscribed — but say so plainly instead
            # of returning a success the UI would render as "resumed".
            _stripe_error_message(e, action="resume your subscription")
            _mark_subscription_gone(sub)
            raise SubscriptionError(
                "That subscription no longer exists with our payment provider. "
                "It has been marked cancelled — resubscribe to regain access."
            ) from e
        raise SubscriptionError(_stripe_error_message(e, action="resume your subscription")) from e

    sub.cancel_at_period_end = False
    sub.save(update_fields=["cancel_at_period_end"])
    return sub


def switch_plan(household: Household, *, target_plan: SubscriptionPlan) -> HouseholdSubscription:
    """Change plan on the EXISTING Stripe subscription. Never a new checkout.

    Two mechanisms, picked by DIRECTION — they are not interchangeable:

    **Upgrade (monthly→annual)** — immediate ``stripe.Subscription.modify``
    price swap with ``proration_behavior='always_invoice'``: the annual price
    is invoiced NOW, credited by the unused remainder of the current month, so
    the household pays the differential on the spot. #550 originally shipped
    ``create_prorations`` here, which deferred that differential to the next
    invoice — a year away once the interval is yearly — handing out a year of
    annual for one month's price. See ``_switch_to_annual_immediately``.

    **Downgrade (annual→monthly)** — a two-phase
    ``stripe.SubscriptionSchedule``, effective at period end. A naive
    ``modify`` is WRONG here and ``proration_behavior='none'`` does not save
    it: an interval change always resets the billing-cycle anchor and bills
    immediately, so the household would forfeit the rest of the year it
    already paid for AND be charged for a month on the spot
    (docs/sweeps/ANNUAL_DOWNGRADE_RECON.md §2). The schedule keeps them on
    annual for the term they bought, then flips to monthly at renewal —
    nothing charged, credited or refunded today, and reversible until then
    via ``cancel_scheduled_plan_change``.

    A TRIALING subscription downgrades via the immediate swap instead of a
    schedule, and that is the same promise, not an exception: nothing has
    been paid, so there is no paid term to protect, and the period end a
    schedule would target *is* the trial end. No trial parameter is touched,
    so Stripe keeps ``trial_end`` and only the post-trial price changes —
    the household is billed monthly from the trial end, still with no charge
    today. This reuses the mechanism #550 already proves in production
    rather than threading ``trial_end`` through schedule phases, where a
    mistake bills the annual price immediately.

    Either way a second subscription can never be stacked (PAYMENTS_SWEEP #1).
    The local mirror is updated optimistically; the authoritative state
    re-syncs on ``customer.subscription.updated`` via
    ``_apply_subscription_state``.
    """
    sub = _get_or_create_subscription(household)
    if not sub.stripe_subscription_id:
        raise SubscriptionError("No active subscription to switch.")
    if sub.status not in {
        HouseholdSubscription.Status.TRIALING,
        HouseholdSubscription.Status.ACTIVE,
    }:
        raise SubscriptionError("Only an active subscription can switch plans.")
    if sub.cancel_at_period_end:
        # A pending-cancel sub would silently un-park the user's decision if
        # we swapped its price; make them resume (an explicit choice) first.
        raise SubscriptionError("Resume your subscription before switching plans.")
    if sub.pending_plan_id is not None:
        # A scheduled change is already parked. Stacking a second one would
        # need three-phase reasoning about which wins; make the undo explicit.
        raise SubscriptionError("A plan change is already scheduled. Cancel it before making another.")
    if _stripe_key_is_placeholder():
        raise SubscriptionError("Stripe is not configured on the server.")

    # Every Stripe call in this flow sits inside one boundary. A raw StripeError
    # escaping here is an uncaught 500 with no message, which is what the device
    # saw when the downgrade sent a parameter Stripe had removed — the user got
    # "Something went wrong (HTTP 5xx)" and we got no handled-error signal.
    try:
        stripe_sub = stripe.Subscription.retrieve(sub.stripe_subscription_id)
        items = (stripe_sub.get("items") or {}).get("data") or []
        if not items:
            raise SubscriptionError("Subscription has no billable item to switch.")
        current_item = items[0]
        current_price = current_item.get("price") or {}
        current_price_id = current_price.get("id") or ""
        # Stripe's price on the live sub is the source of truth for "already on
        # it" — the local plan FK can be NULL on a live row (price-id churn).
        if current_price_id == target_plan.stripe_price_id:
            raise SubscriptionError("You're already on that plan.")

        if target_plan.interval == SubscriptionPlan.Interval.YEARLY:
            return _switch_to_annual_immediately(
                household=household, sub=sub, current_item=current_item, target_plan=target_plan
            )
        return _schedule_downgrade_to_monthly(
            household=household,
            sub=sub,
            stripe_sub=stripe_sub,
            current_item=current_item,
            target_plan=target_plan,
        )
    except stripe.StripeError as e:
        raise SubscriptionError(_stripe_error_message(e, action="change your plan")) from e


def _switch_to_annual_immediately(
    *,
    household: Household,
    sub: HouseholdSubscription,
    current_item: dict[str, Any],
    target_plan: SubscriptionPlan,
) -> HouseholdSubscription:
    """The #550 upgrade path. Do not merge with the downgrade.

    ``always_invoice``, NOT ``create_prorations`` — this is the whole point of
    the path and reverting it silently gives away a year of annual access.
    ``create_prorations`` writes the proration line items but leaves them
    UNBILLED until the next invoice; because the interval becomes yearly, that
    next invoice is a year out, so the household paid only its monthly $7.99
    and held annual until the following renewal (verified against the Stripe
    sandbox: sub_1TtxCd… collected $8.99 with +$32.13 sitting unbilled).
    ``always_invoice`` invoices the prorations at the moment of the swap, so the
    customer pays the annual price minus credit for the unused monthly time.

    The DOWNGRADE (annual→monthly) must never adopt this: it bills nothing today
    by design and runs through a SubscriptionSchedule instead (#575). Two other
    proration settings live in this module for that path — do not sweep them in.
    """
    stripe.Subscription.modify(
        sub.stripe_subscription_id,
        items=[{"id": current_item.get("id"), "price": target_plan.stripe_price_id}],
        proration_behavior="always_invoice",
    )
    sub.plan = target_plan
    sub.billing_interval = target_plan.interval
    sub.save(update_fields=["plan", "billing_interval"])
    _log_event(
        household=household,
        type=SubscriptionEvent.Type.SUBSCRIPTION_UPDATED,
        status=SubscriptionEvent.Status.INFO,
        description=f"Switched to {target_plan.name} (immediate, prorated).",
        amount_cents=0,
        occurred_at=datetime.now(UTC),
    )
    return sub


def _schedule_downgrade_to_monthly(
    *,
    household: Household,
    sub: HouseholdSubscription,
    stripe_sub: dict[str, Any],
    current_item: dict[str, Any],
    target_plan: SubscriptionPlan,
) -> HouseholdSubscription:
    """Annual→monthly, effective at period end (ANNUAL_DOWNGRADE_RECON §2a)."""
    current_price = current_item.get("price") or {}
    # Only fires when Stripe actually reports the interval; a payload without
    # `recurring` falls through to the price-equality guard in the caller.
    if ((current_price.get("recurring") or {}).get("interval")) == "month":
        raise SubscriptionError("You're already on the monthly plan.")

    # Trial: nothing is paid, so there is no term to preserve and the swap is
    # already "at period end" (= trial end). See switch_plan's docstring.
    if sub.status == HouseholdSubscription.Status.TRIALING:
        stripe.Subscription.modify(
            sub.stripe_subscription_id,
            items=[{"id": current_item.get("id"), "price": target_plan.stripe_price_id}],
            proration_behavior="create_prorations",
        )
        sub.plan = target_plan
        sub.billing_interval = target_plan.interval
        sub.save(update_fields=["plan", "billing_interval"])
        _log_event(
            household=household,
            type=SubscriptionEvent.Type.SUBSCRIPTION_UPDATED,
            status=SubscriptionEvent.Status.INFO,
            description=f"Switched to {target_plan.name} from the end of the trial.",
            amount_cents=0,
            occurred_at=datetime.now(UTC),
        )
        return sub

    schedule, created_now = _schedule_for_subscription(stripe_sub, subscription_id=sub.stripe_subscription_id)
    phases = schedule.get("phases") or []
    if not phases:
        raise SubscriptionError("Could not schedule the plan change. Please try again.")
    current_phase = phases[-1]
    phase_end = current_phase.get("end_date")
    if not phase_end:
        # An open-ended current phase has no renewal instant to hand phase 1,
        # so there is no period end to be "effective at". Refuse rather than
        # guess a date and risk billing early.
        raise SubscriptionError("Could not determine your renewal date. Please contact support.")

    target_interval = _INTERVAL_TO_STRIPE.get(target_plan.interval)
    if not target_interval:
        # Only month/year are plans we sell; anything else cannot be expressed
        # as a phase duration, and guessing would mis-price the phase.
        raise SubscriptionError("That plan cannot be scheduled. Please contact support.")

    # Stripe commits the schedule on create and the second phase on modify, so
    # a failure between them leaves a live single-phase schedule attached to the
    # subscription — an orphan our mirror does not know about, which then blocks
    # "Keep Annual" (it gates on `stripe_schedule_id`). A schedule we created in
    # THIS request is ours to roll back; one we found already attached is not.
    try:
        stripe.SubscriptionSchedule.modify(
            schedule["id"],
            end_behavior="release",
            phases=[
                {
                    # Phase 0 — the paid annual term, untouched. Stripe requires
                    # the already-started phase to be restated on every modify.
                    "items": [{"price": current_price.get("id") or "", "quantity": 1}],
                    "start_date": current_phase.get("start_date"),
                    "end_date": phase_end,
                },
                {
                    # Phase 1 — monthly, starting exactly at the annual renewal.
                    # `duration` of one interval + `end_behavior: release` means
                    # the schedule completes after one monthly cycle and hands
                    # the subscription back as an ordinary monthly sub — no
                    # schedule left attached. Nothing to prorate at an exact
                    # period boundary.
                    #
                    # This was `iterations: 1` until #579. Stripe removed that
                    # parameter; `duration` is its replacement in the version we
                    # pin, and `end_date` must NOT also be set on this phase —
                    # the two are mutually exclusive.
                    "items": [{"price": target_plan.stripe_price_id, "quantity": 1}],
                    "duration": {"interval": target_interval, "interval_count": 1},
                    "proration_behavior": "none",
                },
            ],
        )
    except stripe.StripeError:
        if created_now:
            _release_schedule_quietly(schedule["id"])
        raise

    effective_at = _from_ts(phase_end)
    sub.stripe_schedule_id = schedule["id"]
    sub.pending_plan = target_plan
    sub.pending_plan_effective_at = effective_at
    sub.save(update_fields=["stripe_schedule_id", "pending_plan", "pending_plan_effective_at"])
    _log_event(
        household=household,
        type=SubscriptionEvent.Type.SUBSCRIPTION_UPDATED,
        status=SubscriptionEvent.Status.INFO,
        description=f"Switching to {target_plan.name} at the end of the current period.",
        amount_cents=0,
        occurred_at=datetime.now(UTC),
    )
    return sub


def _schedule_for_subscription(stripe_sub: dict[str, Any], *, subscription_id: str) -> tuple[dict[str, Any], bool]:
    """The subscription's SubscriptionSchedule, reusing one if already attached.

    Returns ``(schedule, created_now)``. ``created_now`` tells the caller
    whether this request brought the schedule into existence and may therefore
    roll it back — releasing a schedule we merely found would destroy a plan
    change some earlier request legitimately parked.

    ``SubscriptionSchedule.create(from_subscription=...)`` errors if the
    subscription already has a schedule, which happens if our mirror drifted
    (a schedule created and then not recorded). Retrieve instead of creating
    in that case, so a retry is safe rather than a hard 400.

    Two calls, not one, is forced by Stripe: ``from_subscription`` mirrors the
    live subscription's item and interval and explicitly refuses to be combined
    with ``phases`` ("When using this parameter, other parameters (such as phase
    values) cannot be set"). Building the schedule from ``customer`` + ``phases``
    in a single call is not the same operation — it would provision a SECOND
    subscription rather than take over the existing one. Hence create-then-modify
    with rollback in the caller.
    """
    existing = stripe_sub.get("schedule")
    schedule_id = existing.get("id") if isinstance(existing, dict) else existing
    if schedule_id:
        return dict(stripe.SubscriptionSchedule.retrieve(schedule_id)), False
    return dict(stripe.SubscriptionSchedule.create(from_subscription=subscription_id)), True


def cancel_scheduled_plan_change(household: Household) -> HouseholdSubscription:
    """Undo a pending period-end downgrade — "Keep Annual".

    ``SubscriptionSchedule.release`` detaches the subscription from the
    schedule and drops the remaining phases while leaving the subscription
    itself exactly as it is — still annual, still on the same renewal date,
    because phase 0 never changed anything. Release is permitted while the
    schedule is ``not_started`` or ``active``, i.e. any time before the flip.
    """
    sub = _get_or_create_subscription(household)
    if sub.pending_plan_id is None and not sub.stripe_schedule_id:
        raise SubscriptionError("No scheduled plan change to cancel.")
    if _stripe_key_is_placeholder():
        raise SubscriptionError("Stripe is not configured on the server.")

    if sub.stripe_schedule_id:
        try:
            stripe.SubscriptionSchedule.release(sub.stripe_schedule_id)
        except stripe.StripeError as e:
            if not _is_missing_at_stripe(e):
                raise SubscriptionError(_stripe_error_message(e, action="cancel your scheduled plan change")) from e
            # A schedule Stripe has already released or completed is the state
            # the user asked for. Clearing the local pending fields below is
            # the whole remaining job, so this is a success, not a failure —
            # the same call this makes explicit that _release_schedule_quietly
            # has always made on the cancel path.
            _stripe_error_message(e, action="cancel your scheduled plan change")
    _clear_pending_plan_change(sub)
    _log_event(
        household=household,
        type=SubscriptionEvent.Type.SUBSCRIPTION_UPDATED,
        status=SubscriptionEvent.Status.INFO,
        description="Scheduled plan change cancelled.",
        amount_cents=0,
        occurred_at=datetime.now(UTC),
    )
    return sub


def _clear_pending_plan_change(sub: HouseholdSubscription) -> None:
    sub.stripe_schedule_id = ""
    sub.pending_plan = None
    sub.pending_plan_effective_at = None
    sub.save(update_fields=["stripe_schedule_id", "pending_plan", "pending_plan_effective_at"])


def _release_schedule_quietly(schedule_id: str) -> None:
    """Release a schedule, swallowing "already gone" style failures.

    Used where releasing is a side effect of another user action (cancel):
    a schedule Stripe already completed or released must never turn that
    action into a user-visible error.
    """
    try:
        stripe.SubscriptionSchedule.release(schedule_id)
    except stripe.StripeError:
        logger.warning("Could not release subscription schedule %s; continuing.", schedule_id, exc_info=True)


# ---------------------------------------------------------------------------
# Webhook handling
# ---------------------------------------------------------------------------

SUPPORTED_EVENTS = {
    "checkout.session.completed",
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
    "customer.subscription.trial_will_end",
    "invoice.paid",
    "invoice.payment_failed",
    "charge.refunded",
    "payment_intent.succeeded",
}


@transaction.atomic
def handle_webhook_event(event: dict[str, Any]) -> None:
    """Process a verified Stripe webhook event. Idempotent by event id."""
    event_id = event.get("id", "")
    event_type = event.get("type", "")
    obj = (event.get("data") or {}).get("object") or {}

    if event_type not in SUPPORTED_EVENTS:
        return

    # ★ RE-POINTED (design a1). This branch no-opped from the $0.50 VPC
    # retirement until now; it is live again because the $1 consent charge is a
    # STANDALONE PaymentIntent once the subscription moves to StoreKit, so there
    # is no `subscription_create` invoice for it to ride.
    #
    # ★★ BEING IN `SUPPORTED_EVENTS` DOES NOT MEAN STRIPE SENDS IT. That set is
    # only what *this code* will process; which events actually arrive is
    # configured on the Stripe webhook endpoint. Measured 2026-09-14: the live
    # endpoint had 7 events enabled and `payment_intent.succeeded` was NOT among
    # them — so this branch had never received anything, and the no-op read as
    # "handled" when it was really "never called".
    #
    # A missing subscription here is a SILENT COPPA failure: the card is charged
    # and consent is never recorded. `check_stripe_webhook_events` exists to make
    # that drift impossible to ship unnoticed — see its docstring.
    # ★ Deliberately AFTER household resolution, unlike the no-op it replaces.
    # The old branch returned early precisely because it had nothing to resolve;
    # now that it stamps consent it needs the household, and the standalone
    # consent PaymentIntent carries `household_id` in its metadata for exactly
    # this lookup (see create_consent_checkout_session).
    household = _resolve_household(obj)
    if household is None:
        logger.warning("Webhook %s has no resolvable household (id=%s)", event_type, event_id)
        return

    if event_type == "payment_intent.succeeded":
        _stamp_consent_from_payment_intent(household=household, payment_intent=obj)
        return

    if event_type == "checkout.session.completed":
        # Subscription is created server-side by Stripe, but the real lifecycle
        # signals come from customer.subscription.created/updated. We just log.
        _log_event(
            household=household,
            stripe_event_id=event_id,
            type=SubscriptionEvent.Type.SUBSCRIPTION_CREATED,
            status=SubscriptionEvent.Status.INFO,
            description="Checkout completed.",
            amount_cents=int(obj.get("amount_total") or 0),
            occurred_at=_event_time(event),
        )
        return

    if event_type in {"customer.subscription.created", "customer.subscription.updated"}:
        _apply_subscription_state(household=household, stripe_sub=obj)
        if event_type == "customer.subscription.created":
            _log_event(
                household=household,
                stripe_event_id=event_id,
                type=SubscriptionEvent.Type.SUBSCRIPTION_CREATED,
                status=SubscriptionEvent.Status.INFO,
                description=f"Subscription created ({obj.get('status')}).",
                amount_cents=0,
                occurred_at=_event_time(event),
            )
        return

    if event_type == "customer.subscription.deleted":
        sub = _get_or_create_subscription(household)
        sub.status = HouseholdSubscription.Status.CANCELED
        sub.canceled_at = _event_time(event)
        sub.cancel_at_period_end = False
        sub.save(update_fields=["status", "canceled_at", "cancel_at_period_end"])
        _log_event(
            household=household,
            stripe_event_id=event_id,
            type=SubscriptionEvent.Type.SUBSCRIPTION_CANCELED,
            status=SubscriptionEvent.Status.INFO,
            description="Subscription ended.",
            amount_cents=0,
            occurred_at=_event_time(event),
        )
        return

    if event_type == "customer.subscription.trial_will_end":
        created = _log_event(
            household=household,
            stripe_event_id=event_id,
            type=SubscriptionEvent.Type.TRIAL_ENDING,
            status=SubscriptionEvent.Status.INFO,
            description="Trial ends in 3 days.",
            amount_cents=0,
            occurred_at=_event_time(event),
        )
        # QA Wave 3 Phase 3: surface the 3-day warning to admins so
        # they can decide whether to keep the subscription or cancel
        # before the first recurring charge.
        #
        # PAYMENTS_SWEEP #3: side effects only on FIRST processing —
        # `created is None` means this stripe_event_id was already handled
        # (Stripe redelivery), so re-notifying would duplicate the email
        # (the push side dedupes itself, the email does not). on_commit so
        # a rollback of this transaction can't orphan an already-sent email.
        if created is not None:
            transaction.on_commit(lambda: _notify_trial_will_end(household, stripe_sub=obj))
        return

    if event_type == "invoice.paid":
        # R1 (COPPA): the $1 first-invoice (billing_reason=subscription_create)
        # is the verifiable parental consent — stamp the household here. Guarded
        # + row-locked so a webhook retry or a second arrival is a no-op (VPC #12).
        _stamp_consent_from_invoice(household=household, invoice=obj)

        # Play `externaltransactions` outbox (Android external content links).
        # Writes a durable `pending` row inside this transaction; the network
        # attempt goes out on commit, and `report_external_transactions` is the
        # backstop if that attempt fails or the client is not yet configured.
        #
        # ★ Deliberately NOT gated on the `created is not None` idiom used for
        # the email/push side effects below. That idiom keys on
        # `stripe_event_id`, and Stripe can deliver several distinct event ids
        # touching one invoice — leaning on it would make a display-history
        # table the sole dedupe for a money report, on the wrong column.
        # `record_invoice_paid` owns its own idempotency, keyed on the invoice,
        # with a partial unique constraint behind it. See
        # ExternalTransactionReport's docstring.
        report = record_invoice_paid(household=household, invoice=obj)
        if report is not None:
            # Close over the pk, not the instance: the on_commit callback runs
            # after this transaction, and `attempt_report` re-reads the row.
            report_pk = report.pk
            transaction.on_commit(lambda: attempt_report(report_pk))

        created = _log_event(
            household=household,
            stripe_event_id=event_id,
            stripe_invoice_id=obj.get("id", ""),
            type=SubscriptionEvent.Type.PAYMENT_SUCCEEDED,
            status=SubscriptionEvent.Status.PAID,
            description=_invoice_description(obj),
            amount_cents=int(obj.get("amount_paid") or 0),
            occurred_at=_event_time(event),
        )
        # PAYMENTS_SWEEP #3: receipt only on first processing (see above).
        if created is not None:
            transaction.on_commit(lambda: _email_payment_receipt(household=household, invoice=obj))
        return

    if event_type == "invoice.payment_failed":
        _log_event(
            household=household,
            stripe_event_id=event_id,
            stripe_invoice_id=obj.get("id", ""),
            type=SubscriptionEvent.Type.PAYMENT_FAILED,
            status=SubscriptionEvent.Status.FAILED,
            description=_invoice_description(obj),
            amount_cents=int(obj.get("amount_due") or 0),
            occurred_at=_event_time(event),
        )
        return

    if event_type == "charge.refunded":
        _log_event(
            household=household,
            stripe_event_id=event_id,
            type=SubscriptionEvent.Type.REFUNDED,
            status=SubscriptionEvent.Status.REFUNDED,
            description="Refund issued.",
            amount_cents=int(obj.get("amount_refunded") or 0),
            occurred_at=_event_time(event),
        )
        return


def _notify_trial_will_end(household: Household, *, stripe_sub: dict[str, Any]) -> None:
    """Push notification + transactional email to admins that the trial
    is about to end.

    Idempotent on the push side: ``notify`` dedupes on ``dedupe_key`` so
    re-delivering the same Stripe event won't spam the inbox. Stripe sends
    this event 3 days before ``trial_end``; if we get more than one
    (retry, admin manually extends trial), we still only show one row.
    The EMAIL side has no such dedupe — the caller gates this whole helper
    on first-processing of the event id (PAYMENTS_SWEEP #3).

    Email side (Sprint D): goes to the household owner's email address.
    Failures are logged + Sentry but never raise — the push is already
    sent and the webhook handler must return 200 to Stripe.
    """
    from apps.notifications.email import send_branded_email
    from apps.notifications.models import Notification
    from apps.notifications.services import notify_admins

    trial_end_ts = stripe_sub.get("trial_end")
    dedupe_key = f"trial_ending:{stripe_sub.get('id', '')}:{trial_end_ts or ''}"
    notify_admins(
        household,
        type=Notification.Type.TRIAL_ENDING,
        title="Trial Ends In 3 Days",
        body="Your trial wraps up soon — manage your subscription in Settings.",
        data={
            "stripe_subscription_id": stripe_sub.get("id", ""),
            "trial_end": trial_end_ts,
        },
        dedupe_key=dedupe_key,
        # Account-level notice — stays prefix-less (no "[name] -"), per the v2 list.
        prefix_recipient_name=False,
    )

    # Email to the household owner. Stripe sends this 3 days before trial_end
    # by default, but we render the actual `days_remaining` from the payload
    # so the message stays accurate if Stripe ever moves the threshold.
    owner_email = (household.owner.email or "").strip()
    if not owner_email:
        return
    trial_end_dt = datetime.fromtimestamp(int(trial_end_ts), tz=UTC) if trial_end_ts else None
    days_remaining = max((trial_end_dt.date() - timezone.now().date()).days, 0) if trial_end_dt else 3
    send_branded_email(
        subject=f"Your HouseHeld trial ends in {days_remaining} days",
        recipient_list=[owner_email],
        template_base="emails/trial_ending",
        context={
            "admin_name": _admin_display_name(household),
            "days_remaining": days_remaining,
            "trial_end_date": trial_end_dt.strftime("%B %-d, %Y") if trial_end_dt else "",
            # NOT PAYMENT_WEBSITE_URL — that is the Stripe payment-return
            # bounce, not a place to send someone to manage billing.
            "manage_url": settings.SUBSCRIPTION_MANAGE_URL,
        },
    )


def _email_payment_receipt(*, household: Household, invoice: dict[str, Any]) -> None:
    """Email a receipt to the household owner when an invoice is paid.

    Idempotency note (PAYMENTS_SWEEP #3): the caller gates this on
    `_log_event` returning a row — i.e. the event id was not seen before —
    and schedules it via `transaction.on_commit`, so a Stripe redelivery
    cannot re-send and a rolled-back transaction cannot orphan a sent
    email. Failures are logged but never raise.
    """
    from apps.notifications.email import send_branded_email

    owner_email = (household.owner.email or "").strip()
    if not owner_email:
        return

    amount_cents = int(invoice.get("amount_paid") or 0)
    amount_dollars = f"{amount_cents / 100:.2f}"
    paid_at_ts = invoice.get("status_transitions", {}).get("paid_at") or invoice.get("created")
    paid_at = datetime.fromtimestamp(int(paid_at_ts), tz=UTC).strftime("%B %-d, %Y") if paid_at_ts else ""

    send_branded_email(
        subject="HouseHeld — payment receipt",
        recipient_list=[owner_email],
        template_base="emails/payment_receipt",
        context={
            "admin_name": _admin_display_name(household),
            "amount_dollars": amount_dollars,
            "paid_at": paid_at,
            "invoice_number": invoice.get("number") or invoice.get("id") or "",
            "description": _invoice_description(invoice),
            "hosted_invoice_url": invoice.get("hosted_invoice_url") or "",
        },
    )


def _admin_display_name(household: Household) -> str:
    """First-name string for greeting the household owner in emails.

    Falls back to '' if no first_name is set — templates handle the
    `default:"there"` filter so the greeting still works.
    """
    user = household.owner
    return (getattr(user, "first_name", "") or "").strip()


def _apply_subscription_state(*, household: Household, stripe_sub: dict[str, Any]) -> None:
    sub = _get_or_create_subscription(household)

    # PAYMENTS_SWEEP #1 tripwire: the mirror is OneToOne per household, so an
    # event for a *different* subscription id while the mirrored one is still
    # live means two subscriptions exist in Stripe — the overwritten one keeps
    # billing with no in-app cancel path. The checkout guard makes this
    # near-impossible; if it fires anyway, scream to Sentry. We still apply
    # the incoming state (Stripe is the source of truth for the mirror).
    incoming_id = stripe_sub.get("id") or ""
    live_statuses = {
        HouseholdSubscription.Status.TRIALING,
        HouseholdSubscription.Status.ACTIVE,
        HouseholdSubscription.Status.PAST_DUE,
    }
    if (
        incoming_id
        and sub.stripe_subscription_id
        and incoming_id != sub.stripe_subscription_id
        and sub.status in live_statuses
    ):
        message = (
            f"Subscription mirror overwrite for household {household.id}: "
            f"stored {sub.stripe_subscription_id} (status={sub.status}) replaced by "
            f"{incoming_id} — the prior Stripe subscription may still be billing."
        )
        logger.error(message)
        sentry_sdk.capture_message(message, level="error")

    items = (stripe_sub.get("items") or {}).get("data") or []
    price = (items[0].get("price") or {}) if items else {}
    price_id = price.get("id") or ""
    plan = SubscriptionPlan.objects.filter(stripe_price_id=price_id).first() if price_id else None
    # Mirror the interval off the live Stripe price, not the plan FK — the FK
    # lookup above misses whenever a price id churns, and a missing interval
    # used to read as "monthly" downstream (ANNUAL_DOWNGRADE_RECON §3).
    interval = _INTERVAL_FROM_STRIPE.get((price.get("recurring") or {}).get("interval") or "", "")

    status_map = {
        "trialing": HouseholdSubscription.Status.TRIALING,
        "active": HouseholdSubscription.Status.ACTIVE,
        "past_due": HouseholdSubscription.Status.PAST_DUE,
        "canceled": HouseholdSubscription.Status.CANCELED,
        "incomplete": HouseholdSubscription.Status.INCOMPLETE,
        "incomplete_expired": HouseholdSubscription.Status.INCOMPLETE_EXPIRED,
        "unpaid": HouseholdSubscription.Status.UNPAID,
    }

    sub.stripe_subscription_id = stripe_sub.get("id") or sub.stripe_subscription_id
    sub.stripe_customer_id = stripe_sub.get("customer") or sub.stripe_customer_id
    sub.plan = plan or sub.plan
    sub.billing_interval = interval or (plan.interval if plan else sub.billing_interval)
    _reconcile_pending_plan_change(sub, stripe_sub=stripe_sub, live_price_id=price_id)
    sub.status = status_map.get(stripe_sub.get("status") or "", HouseholdSubscription.Status.NONE)
    sub.started_at = _from_ts(stripe_sub.get("start_date")) or sub.started_at
    sub.trial_ends_at = _from_ts(stripe_sub.get("trial_end"))
    # Period bounds live on the subscription ITEM as of API 2025-03-31.basil
    # (see _period_ts). Assign only when the payload actually carried a value —
    # an unconditional assignment is what wrote NULL over these fields on every
    # post-basil sync, and re-nulling a backfilled row would undo the repair.
    first_item = items[0] if items else None
    period_start = _period_ts("current_period_start", stripe_sub=stripe_sub, item=first_item)
    period_end = _period_ts("current_period_end", stripe_sub=stripe_sub, item=first_item)
    if period_start is not None:
        sub.current_period_start = period_start
    if period_end is not None:
        sub.current_period_end = period_end
    sub.cancel_at_period_end = bool(stripe_sub.get("cancel_at_period_end"))
    sub.canceled_at = _from_ts(stripe_sub.get("canceled_at"))
    sub.save()


def _reconcile_pending_plan_change(
    sub: HouseholdSubscription, *, stripe_sub: dict[str, Any], live_price_id: str
) -> None:
    """Clear the pending-downgrade mirror once Stripe says it is settled.

    Two signals, either of which ends the pending state (mutates ``sub`` in
    memory only — the caller saves):

    1. The phase flipped: the live price is now the price we scheduled, so
       the downgrade has taken effect and there is nothing pending.
    2. The schedule is gone: ``customer.subscription.updated`` carries
       ``schedule: null`` after a release or completion. This also covers a
       release done from the Stripe dashboard, where our own release path
       never ran.
    """
    if sub.pending_plan_id is None and not sub.stripe_schedule_id:
        return

    pending_price_id = sub.pending_plan.stripe_price_id if sub.pending_plan_id is not None else ""
    flipped = bool(live_price_id) and live_price_id == pending_price_id
    # Distinguish "explicitly null" from "key absent" — a partial payload
    # must not be read as a release.
    schedule_gone = "schedule" in stripe_sub and not stripe_sub.get("schedule")

    if flipped or schedule_gone:
        sub.stripe_schedule_id = ""
        sub.pending_plan = None
        sub.pending_plan_effective_at = None


#: Metadata marker on the standalone consent charge. The discriminator between
#: "this PaymentIntent is our $1 COPPA verification" and any other PaymentIntent
#: that might ever exist on the account. Deliberately a metadata key rather than
#: an amount check — amounts change, and "was it $1?" is not a statement about
#: intent.
CONSENT_CHARGE_PURPOSE = "coppa_consent"


def _stamp_consent(
    *,
    household: Household,
    ref: str,
    amount_cents: int,
    source: str,
    extra_metadata: dict[str, Any] | None = None,
) -> bool:
    """THE consent stamp. One implementation, two callers. Returns True if it stamped.

    ★ Extracted from ``_stamp_consent_from_invoice`` rather than reimplemented
    beside it. The invoice path and the standalone-PaymentIntent path must not
    drift: this is the COPPA verification record, and two copies of it is two
    places for the idempotency or the audit dedupe to be subtly different.

    The shape is inherited exactly and every part of it is load-bearing:

    * ``select_for_update`` — re-read the household under a row lock, so two
      concurrent arrivals cannot both see "not stamped".
    * **idempotent no-op** — if consent is already stamped we return without
      touching anything. A Stripe redelivery, or a direct-confirm landing after
      the webhook, must never re-stamp, never duplicate the audit, never
      re-capture.
    * **immutable audit, deduped on the ref** — ``ConsentAuditEntry`` is
      append-only by manager; the dedupe is on ``metadata__payment_intent`` so a
      second arrival with the same charge adds nothing.
    * **no network call inside the lock** — the lock spans local writes only.

    ★ **Placement rule (third time this shape has come up — item 2's conflict
    audit, item 3's notification row, now this).** The stamp is the DURABLE
    RECORD of parental consent. It opens its own ``transaction.atomic`` block,
    but that block is a savepoint inside whatever the caller is running: if a
    caller wraps this in an outer transaction that later rolls back, **the
    consent record is lost while the customer's card has still been charged.**
    That is a COPPA failure with a real payment behind it.

    ``test_consent_stamp_survives_a_caller_side_rollback`` pins this
    structurally, so the rule is enforced by the suite rather than by anyone
    remembering it a fourth time.
    """
    with transaction.atomic():
        locked = Household.objects.select_for_update().get(pk=household.pk)
        if locked.coppa_consent_at is not None:
            return False  # already stamped — idempotent no-op
        locked.coppa_consent_at = timezone.now()
        locked.coppa_consent_method = Profile.VerificationMethod.STRIPE_CHARGE
        locked.coppa_verification_ref = ref
        locked.save(update_fields=["coppa_consent_at", "coppa_consent_method", "coppa_verification_ref"])
        # Append-only verification audit, deduped on the charge ref.
        if not ConsentAuditEntry.objects.filter(
            action=ConsentAuditEntry.Action.VPC_VERIFIED, metadata__payment_intent=ref
        ).exists():
            log_audit(
                action=ConsentAuditEntry.Action.VPC_VERIFIED,
                actor=locked.owner,
                scope={"method": "payment_intent", "amount_cents": amount_cents, "source": source},
                metadata={"payment_intent": ref, **(extra_metadata or {})},
            )
    return True


def _stamp_consent_from_payment_intent(*, household: Household, payment_intent: dict[str, Any]) -> None:
    """Stamp COPPA consent off the STANDALONE $1 charge (design a1).

    ★ Why this path exists at all. Under a1 the recurring subscription moves to
    StoreKit, so there is no longer a ``subscription_create`` invoice for the $1
    to ride on — ``_stamp_consent_from_invoice``'s hook stops firing on iOS. The
    $1 becomes its own PaymentIntent.

    ★ And that separation is not merely mechanical, it is the 3.1.1 argument:
    a charge that rides the subscription invoice *looks like* payment for the
    subscription. A standalone charge that unlocks nothing is a verification
    fee. See the recon §1.6.

    ★ Guarded on our own metadata marker, not on the amount. Any other
    PaymentIntent on the account — a future one-off, a manual charge from the
    dashboard — must not be mistaken for parental consent.
    """
    metadata = payment_intent.get("metadata") or {}
    if metadata.get("purpose") != CONSENT_CHARGE_PURPOSE:
        return
    ref = payment_intent.get("id") or ""
    if not ref:
        return
    _stamp_consent(
        household=household,
        ref=ref,
        amount_cents=int(payment_intent.get("amount_received") or payment_intent.get("amount") or 0),
        source="standalone_payment_intent",
    )


def _stamp_consent_from_invoice(*, household: Household, invoice: dict[str, Any]) -> None:
    """Stamp household COPPA consent off the $1 first invoice (R1, COPPA #2).

    Only the ``subscription_create`` invoice (the one carrying the $1 one-time
    item) is a consent event — renewal ``subscription_cycle`` invoices are
    ignored. Idempotent + row-locked (VPC #12): re-read the household under
    ``select_for_update`` and no-op if consent is already stamped, so a Stripe
    redelivery (same event) OR a second arrival (e.g. a direct-confirm landing
    after the webhook) never re-stamps, never duplicates the audit, never
    re-captures. The lock is held only across local writes — no Stripe/network
    call sits inside it. The disclosure attestation is captured at signup-lite;
    here we record the payment-backed verification.
    """
    if (invoice.get("billing_reason") or "") != "subscription_create":
        return
    ref = invoice.get("payment_intent") or invoice.get("id") or ""

    _stamp_consent(
        household=household,
        ref=ref,
        amount_cents=int(invoice.get("amount_paid") or 0),
        source="subscription_create_invoice",
        extra_metadata={"invoice_id": invoice.get("id") or ""},
    )


def _resolve_household(obj: dict[str, Any]) -> Household | None:
    """Extract the HouseHeld household from a Stripe object."""
    # Prefer explicit metadata when present (checkout session, subscription)
    metadata = obj.get("metadata") or {}
    hid = metadata.get("household_id")
    if hid:
        return Household.objects.filter(pk=hid).first()

    # Fall back to stripe customer id match
    customer_id = obj.get("customer")
    if customer_id:
        sub = HouseholdSubscription.objects.filter(stripe_customer_id=customer_id).first()
        if sub:
            return sub.household

    return None


def _log_event(
    *,
    household: Household,
    type: str,
    status: str,
    description: str,
    amount_cents: int,
    occurred_at: datetime,
    stripe_event_id: str = "",
    stripe_invoice_id: str = "",
) -> SubscriptionEvent | None:
    """Idempotent-by-stripe_event_id insert."""
    if stripe_event_id and SubscriptionEvent.objects.filter(stripe_event_id=stripe_event_id).exists():
        return None
    return SubscriptionEvent.objects.create(
        household=household,
        stripe_event_id=stripe_event_id,
        stripe_invoice_id=stripe_invoice_id,
        type=type,
        status=status,
        description=description,
        amount_cents=amount_cents,
        occurred_at=occurred_at,
    )


def _invoice_description(invoice: dict[str, Any]) -> str:
    lines = (invoice.get("lines") or {}).get("data") or []
    if lines:
        desc = lines[0].get("description") or ""
        if desc:
            return desc[:255]
    return f"Invoice {invoice.get('number') or invoice.get('id') or ''}"[:255]


def _event_time(event: dict[str, Any]) -> datetime:
    ts = event.get("created")
    return _from_ts(ts) or datetime.now(UTC)


def _from_ts(ts: Any) -> datetime | None:
    if ts is None:
        return None
    try:
        return datetime.fromtimestamp(int(ts), tz=UTC)
    except (TypeError, ValueError):
        return None


def _period_ts(field: str, *, stripe_sub: dict[str, Any], item: dict[str, Any] | None) -> datetime | None:
    """Read a current_period_* timestamp from wherever this payload keeps it.

    Stripe moved ``current_period_start`` / ``current_period_end`` off the
    Subscription object and onto each subscription item in API version
    **2025-03-31.basil**. That predates BOTH versions in play here — the code
    pin (``2026-01-28.clover``) and the live webhook endpoint
    (``2026-04-22.dahlia``) — so the top level is absent on every real payload
    and the mirror silently wrote NULL. Repinning the endpoint fixes nothing;
    only reading the item does.

    Verified on the live wire, both arrival paths: the
    ``customer.subscription.created`` event payload and
    ``stripe.Subscription.retrieve`` each carry ``items.data[0]`` fully
    expanded with both fields present.

    Item first, subscription top level second — a pre-basil payload (or a test
    fixture written against one) still carries it there, and preferring the
    item keeps us correct on both. Returns ``None`` only when the value is
    absent or unparseable in both places, which the caller must treat as "no
    news" and leave the stored value alone rather than nulling a good one.
    """
    for source in (item, stripe_sub):
        if not source:
            continue
        parsed = _from_ts(source.get(field))
        if parsed is not None:
            return parsed
    return None
