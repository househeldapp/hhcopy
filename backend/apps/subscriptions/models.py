"""Subscription models.

One HouseholdSubscription per Household (OneToOne). Stripe is the source of
truth for billing state; we mirror the relevant fields locally so the app can
answer "what plan is this household on?" without a Stripe round-trip.

SubscriptionEvent is a local ledger of invoice / subscription lifecycle events
(so we can render a transaction history without paging Stripe). Populated from
webhooks.
"""

from __future__ import annotations

import uuid

from django.db import models


class SubscriptionPlan(models.Model):
    """A purchasable plan (one product, one billing interval).

    Rows are managed via the `sync_subscription_plans` management command which
    pulls from Stripe prices. IDs are stable Stripe price IDs.
    """

    class Interval(models.TextChoices):
        MONTHLY = "monthly", "Monthly"
        YEARLY = "yearly", "Yearly"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    stripe_price_id = models.CharField(max_length=128, unique=True)
    stripe_product_id = models.CharField(max_length=128)
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True, default="")
    amount_cents = models.IntegerField()
    currency = models.CharField(max_length=8, default="usd")
    interval = models.CharField(max_length=16, choices=Interval.choices)
    features = models.JSONField(default=list, blank=True)
    is_recommended = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    sort_order = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "subscription_plans"
        ordering = ["sort_order", "amount_cents"]

    def __str__(self) -> str:
        return f"{self.name} ({self.interval})"


class HouseholdSubscription(models.Model):
    """Mirror of the Stripe subscription for one household."""

    class Status(models.TextChoices):
        NONE = "none", "None"
        TRIALING = "trialing", "Trialing"
        ACTIVE = "active", "Active"
        PAST_DUE = "past_due", "Past Due"
        CANCELED = "canceled", "Canceled"
        INCOMPLETE = "incomplete", "Incomplete"
        INCOMPLETE_EXPIRED = "incomplete_expired", "Incomplete Expired"
        UNPAID = "unpaid", "Unpaid"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    household = models.OneToOneField(
        "users.Household",
        on_delete=models.CASCADE,
        related_name="subscription",
    )
    plan = models.ForeignKey(
        SubscriptionPlan,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="subscriptions",
    )

    stripe_customer_id = models.CharField(max_length=128, blank=True, default="")
    stripe_subscription_id = models.CharField(max_length=128, blank=True, default="")
    # Stripe SubscriptionSchedule driving a pending plan change, if any.
    # Set by the annual→monthly period-end downgrade; cleared when the
    # schedule completes (phase flip) or is released ("Keep Annual").
    stripe_schedule_id = models.CharField(max_length=128, blank=True, default="")

    # Billing interval mirrored straight off the live Stripe price
    # (``items[0].price.recurring.interval``), NOT off the plan FK.
    # ANNUAL_DOWNGRADE_RECON §3: the plan FK can be NULL on a live row
    # (price-id churn of 2026-07-21), and a NULL FK used to read as
    # "monthly" — so an annual household was shown the wrong switch
    # affordance. This field is the reliable source; ``plan.interval``
    # stays the fallback for rows written before the mirror existed
    # (see ``resolved_billing_interval`` and the
    # ``backfill_billing_intervals`` management command).
    billing_interval = models.CharField(
        max_length=16,
        choices=SubscriptionPlan.Interval.choices,
        blank=True,
        default="",
    )

    # Pending (scheduled, not yet effective) plan change — the local mirror of
    # phase 1 of the Stripe SubscriptionSchedule, so /subscriptions/me/ can
    # render "switching to Monthly on {date}" without a Stripe round-trip.
    pending_plan = models.ForeignKey(
        SubscriptionPlan,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="pending_subscriptions",
    )
    pending_plan_effective_at = models.DateTimeField(null=True, blank=True)

    status = models.CharField(
        max_length=32,
        choices=Status.choices,
        default=Status.NONE,
    )
    # Mirror of Stripe's fields. All nullable to handle "never subscribed" state.
    started_at = models.DateTimeField(null=True, blank=True)
    trial_ends_at = models.DateTimeField(null=True, blank=True)
    current_period_start = models.DateTimeField(null=True, blank=True)
    current_period_end = models.DateTimeField(null=True, blank=True)
    cancel_at_period_end = models.BooleanField(default=False)
    canceled_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "household_subscriptions"
        constraints = [
            models.UniqueConstraint(
                fields=["stripe_subscription_id"],
                condition=~models.Q(stripe_subscription_id=""),
                name="unique_stripe_subscription_id",
            ),
            models.UniqueConstraint(
                fields=["stripe_customer_id"],
                condition=~models.Q(stripe_customer_id=""),
                name="unique_stripe_customer_id",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.household.name} · {self.status}"

    @property
    def is_entitled(self) -> bool:
        """True if the household should have paid-feature access right now."""
        return self.status in {self.Status.TRIALING, self.Status.ACTIVE}

    @property
    def resolved_billing_interval(self) -> str:
        """The interval this household is actually billed on, best available.

        Order: the Stripe-price mirror (authoritative) → the plan FK → "".
        Callers must treat "" as unknown, never as monthly — that
        conflation is the defect this property exists to fix.
        """
        if self.billing_interval:
            return self.billing_interval
        plan = self.plan
        return plan.interval if plan is not None else ""

    @property
    def is_billing_managed(self) -> bool:
        """True when this row is backed by a real Stripe subscription.

        ★ Exists because the demo/seeded household is NOT. It is created
        ``status=ACTIVE`` with no plan FK and no Stripe ids so admin writes
        don't 402, which is correct — but every billing action
        (switch-plan / resume / cancel, and the hosted management page) needs
        ``stripe_subscription_id`` and raises without it. The client used to
        have no way to know, so it rendered a priced plan-change button that
        could only 500. That is exactly what a reviewer tapped: see
        docs/sweeps/APPLE_311_THIRD_REJECTION_RECON.md §2.

        Clients must render explanatory TEXT, never an actionable control,
        when this is False.

        Deliberately a boolean, not the id: the Stripe identifiers are never
        exposed to clients.
        """
        return bool(self.stripe_subscription_id)


class SubscriptionEvent(models.Model):
    """Local mirror of Stripe billing events (invoices, refunds, lifecycle).

    Powers the Payment History screen. Idempotent on stripe_event_id.
    """

    class Type(models.TextChoices):
        PAYMENT_SUCCEEDED = "payment_succeeded", "Payment Succeeded"
        PAYMENT_FAILED = "payment_failed", "Payment Failed"
        REFUNDED = "refunded", "Refunded"
        SUBSCRIPTION_CREATED = "subscription_created", "Subscription Created"
        SUBSCRIPTION_UPDATED = "subscription_updated", "Subscription Updated"
        SUBSCRIPTION_CANCELED = "subscription_canceled", "Subscription Canceled"
        TRIAL_STARTED = "trial_started", "Trial Started"
        TRIAL_ENDING = "trial_ending", "Trial Ending Soon"

    class Status(models.TextChoices):
        PAID = "paid", "Paid"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"
        PENDING = "pending", "Pending"
        INFO = "info", "Info"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    household = models.ForeignKey(
        "users.Household",
        on_delete=models.CASCADE,
        related_name="subscription_events",
    )
    stripe_event_id = models.CharField(max_length=128, blank=True, default="", db_index=True)
    stripe_invoice_id = models.CharField(max_length=128, blank=True, default="")
    type = models.CharField(max_length=32, choices=Type.choices)
    status = models.CharField(max_length=16, choices=Status.choices)
    description = models.CharField(max_length=255)
    amount_cents = models.IntegerField(default=0)
    currency = models.CharField(max_length=8, default="usd")
    occurred_at = models.DateTimeField()
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "subscription_events"
        ordering = ["-occurred_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["stripe_event_id"],
                condition=~models.Q(stripe_event_id=""),
                name="uniq_stripe_event_id_nonempty",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.type} · {self.household_id} · {self.occurred_at.isoformat()}"


class ExternalTransactionReport(models.Model):
    """One row per transaction reported to Google Play `externaltransactions`.

    Play requires every transaction that originated from an Android external
    content link to be reported server-side — initial charges, renewals,
    upgrades/downgrades, and $0 free-trial transactions alike. This table is
    both the outbox for that reporting and the durable record of what was
    reported, because two facts have to survive for the life of a subscription:

      * ``external_transaction_id`` — Play's caller-supplied identifier. Ours
        are opaque (``uuid4().hex``); see the docstring on ``mint_external_transaction_id``
        for why nothing is encoded in them.
      * ``initial_external_transaction_id`` — every renewal must point back at
        the FIRST transaction in its series. The link-out token does NOT survive
        a renewal (renewals carry no token at all), so this column is the only
        thing that can carry the series forward.

    ★ It is also the reportability gate. "Does an ``initial`` row exist for this
    ``stripe_subscription_id``?" answers both "is this subscription
    Android-origin?" and "what is my ``initialExternalTransactionId``?" with one
    query. That matters for money, not tidiness: reporting an iOS or
    desktop-web subscription would hand Google a 10% service fee on revenue it
    is owed nothing on. Keyed on the SUBSCRIPTION, never the household — a
    family can subscribe on iOS, cancel, and re-subscribe via Android.

    ★ Idempotency lives here and nowhere else. Stripe webhooks are
    at-least-once and Play's create call is not idempotent, so a double-report
    is a duplicated service fee. ``uniq_etr_stripe_invoice_id_nonempty`` is the
    layer that prevents it. Do NOT be tempted to lean on
    ``SubscriptionEvent``'s existing ``uniq_stripe_event_id_nonempty`` instead:
    that constraint is real and working, but it keys on ``stripe_event_id``, not
    the invoice, and Stripe can deliver several distinct event ids touching one
    invoice. Hanging the report off the established
    ``created = _log_event(...); if created is not None:`` idiom in services.py
    would make a display-history table the sole dedupe for a money path, on the
    wrong column.
    """

    class Kind(models.TextChoices):
        INITIAL = "initial", "Initial"
        RENEWAL = "renewal", "Renewal"
        PRORATION = "proration", "Proration"
        # Reserved for the refund path (phase 2). The column set already
        # supports it (`stripe_charge_id`, `refunded_micros`); the
        # charge→invoice→report mapping is deliberately not built yet.
        REFUND = "refund", "Refund"

    class State(models.TextChoices):
        PENDING = "pending", "Pending"
        REPORTED = "reported", "Reported"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    # Play's identifier for this transaction. 63 is Play's documented maximum
    # ("1-63 characters and valid characters are /a-zA-Z0-9_-/"), so the column
    # is sized to the contract rather than to our 32-char uuid4 hex — a future
    # scheme change must still fit.
    external_transaction_id = models.CharField(max_length=63)
    # Blank on Kind.INITIAL (it IS the initial); set on every later row in the
    # series. Not a FK: Play's contract is the string, and a self-FK would
    # invite a cascade that silently orphans a reported series.
    initial_external_transaction_id = models.CharField(max_length=63, blank=True, default="")

    household = models.ForeignKey(
        "users.Household",
        on_delete=models.CASCADE,
        related_name="external_transaction_reports",
    )
    stripe_subscription_id = models.CharField(max_length=128, blank=True, default="", db_index=True)
    stripe_invoice_id = models.CharField(max_length=128, blank=True, default="")
    # Refund path only (phase 2). `charge.refunded` gives us a Charge, and
    # nothing on SubscriptionEvent records an invoice or charge id today, so
    # this is the column that will make the mapping joinable.
    stripe_charge_id = models.CharField(max_length=128, blank=True, default="")

    kind = models.CharField(max_length=16, choices=Kind.choices)

    # Play takes amounts as `priceMicros` strings (1 USD = 1_000_000 micros).
    # Stored as integers so the arithmetic is exact — never float dollars.
    amount_micros = models.BigIntegerField(default=0)
    tax_micros = models.BigIntegerField(default=0)
    currency = models.CharField(max_length=8, default="usd")
    # Cumulative refunded amount, for partial-refund deltas. `charge.refunded`
    # reports `amount_refunded` CUMULATIVELY, so a second partial refund must be
    # diffed against this or it double-counts. Column only in phase 1.
    refunded_micros = models.BigIntegerField(default=0)

    # ★ Hardcoded "US" by construction, not by omission — see
    # reporting.REGION_CODE. The external content links programme is US-only and
    # Play returns BILLING_UNAVAILABLE for users outside eligible countries, so
    # every transaction we are permitted to report under it is a US user.
    region_code = models.CharField(max_length=2, default="US")

    transaction_time = models.DateTimeField()

    state = models.CharField(max_length=16, choices=State.choices, default=State.PENDING)
    attempts = models.IntegerField(default=0)
    last_error = models.TextField(blank=True, default="")
    reported_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "external_transaction_reports"
        ordering = ["-created_at"]
        indexes = [
            # The outbox drain query: unreported rows, oldest first.
            models.Index(fields=["state", "created_at"], name="etr_state_created_idx"),
        ]
        constraints = [
            # Play's own requirement: "Must be unique across all other
            # transactions for the app." Declared as a named constraint rather
            # than field-level unique=True so both layers are visible in one
            # place.
            models.UniqueConstraint(
                fields=["external_transaction_id"],
                name="uniq_external_transaction_id",
            ),
            # ★ THE dedupe layer. One report per Stripe invoice, ever —
            # this is what makes a redelivered `invoice.paid` a no-op.
            # Partial (non-empty) because the reserved refund rows key on a
            # charge, not an invoice. Same idiom as
            # Notification.uniq_profile_dedupe_key_nonempty and the XP period
            # awards.
            models.UniqueConstraint(
                fields=["stripe_invoice_id"],
                condition=~models.Q(stripe_invoice_id=""),
                name="uniq_etr_stripe_invoice_id_nonempty",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.kind} · {self.external_transaction_id} · {self.state}"


class AndroidLinkToken(models.Model):
    """A Play `externalTransactionToken`, minted on-device before a link-out.

    Google's rule is absolute: *"The external transaction token should never be
    cached and you should generate a new token each time the user is linked
    out."* So one row per LINK-OUT, not per purchase — and most rows are never
    consumed, because a parent who taps *Manage subscription*, looks, and backs
    out has still burned a token.

    ★ Why this is our own table and not Stripe Checkout Session metadata: there
    are two purchase paths and one of them has no session. The manage link-out
    (``openExternalSubscriptionManagement``) just opens the web app, and *Switch
    to Annual* then charges the card from the browser via
    ``POST /subscriptions/switch-plan/`` — no Checkout Session, no
    ``checkout.session.completed``, nothing to hang metadata on. Keying on the
    household instead covers both paths with one mechanism.

    The token stays on the row after consumption rather than being cleared: the
    report payload is built at ATTEMPT time (possibly minutes later, in the
    drain command), so this row is the payload's only source for the token. It
    is Google-issued and opaque — not PII, and not one of our secrets.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    household = models.ForeignKey(
        "users.Household",
        on_delete=models.CASCADE,
        related_name="android_link_tokens",
    )
    # Google does not document a length bound for the token; sized generously
    # rather than guessed tightly, because a truncated token fails at Play with
    # an error we could not distinguish from a stale one.
    token = models.CharField(max_length=1024)

    consumed_at = models.DateTimeField(null=True, blank=True)
    consumed_by = models.ForeignKey(
        ExternalTransactionReport,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="consumed_tokens",
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "android_link_tokens"
        ordering = ["-created_at"]
        indexes = [
            # "Most recent unconsumed token for this household" — the hot path
            # on every initial report.
            models.Index(fields=["household", "consumed_at"], name="alt_household_consumed_idx"),
        ]

    def __str__(self) -> str:
        state = "consumed" if self.consumed_at else "unconsumed"
        return f"AndroidLinkToken · {self.household_id} · {state}"
