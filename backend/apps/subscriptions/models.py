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
