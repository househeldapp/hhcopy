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
from datetime import UTC, datetime

from django.conf import settings
from django.db import models
from django.utils import timezone
from django.utils.dateparse import parse_datetime


def _expected_apple_environment() -> str:
    """The ONLY Apple environment this deployment will honour.

    ★ Defaults to ``"Production"`` on purpose, and the default is the security
    control. The threat is not a misconfigured production box — it is that
    **sandbox purchases are free and anyone can make one**, so a sandbox
    transaction pointed at the production webhook would be a free subscription
    for whoever asked. Defaulting to Production blocks that with no production
    configuration required; dev and staging must opt IN to ``"Sandbox"`` via
    ``APPLE_IAP_ENVIRONMENT``.

    Read at call time rather than import time so tests (and a staging box) can
    flip it with ``override_settings``.
    """
    return getattr(settings, "APPLE_IAP_ENVIRONMENT", "Production")


def _sandbox_entitlement_allowed(household_id: object) -> bool:
    """May THIS household be entitled by a Sandbox transaction?

    ★ The App Review exception, deliberately scoped to named households. See
    ``APPLE_IAP_SANDBOX_HOUSEHOLD_IDS`` in settings for why it is an allow-list
    rather than a flag: nothing in a signed transaction distinguishes an App
    Review purchase from any other sandbox purchase, so a global switch would
    mean "any sandbox purchase entitles anyone".

    Compared as strings so a UUID column and a config value that is inevitably
    a string agree. Read at call time, like the environment above, so tests and
    a reviewer window can change it without a restart.
    """
    allowed = getattr(settings, "APPLE_IAP_SANDBOX_HOUSEHOLD_IDS", None) or []
    return str(household_id) in {str(h).strip() for h in allowed if str(h).strip()}


def _sandbox_window_open() -> bool:
    """Is the time-boxed App Review sandbox window currently open?

    ★ Covers the reviewer who ignores the notes and signs up with their own
    account, whom the household allow-list cannot reach because nothing in a
    signed transaction identifies them in advance. See
    ``APPLE_IAP_SANDBOX_UNTIL`` for the exposure trade.

    ★ Three ways this returns False, and all three are the locked door:
    unset, unparseable, or past. A typo in a config var must never leave the
    window propped open — the cost of failing closed is one review round, the
    cost of failing open is unbounded free subscriptions.

    Read at call time, so `heroku config:set` opens and closes it with no
    deploy and no data change.
    """
    raw = str(getattr(settings, "APPLE_IAP_SANDBOX_UNTIL", "") or "").strip()
    if not raw:
        return False
    try:
        parsed = parse_datetime(raw)
    except ValueError:
        # ★ NOT redundant with the `is None` below, and the difference is a
        # production incident. `parse_datetime` returns None for input it cannot
        # recognise ("soon", "2026-13-45") but RAISES ValueError for input that
        # is well formed and impossible ("2026-02-30T00:00:00Z" — day out of
        # range). This function is reached from `is_entitled`, which gates EVERY
        # admin write, so an uncaught raise here would turn a one-character
        # config typo into a 500 on every admin write for every household,
        # subscribed or not — far outside the payment surface this change was
        # supposed to touch.
        return False
    if parsed is None:
        return False
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, UTC)
    return timezone.now() < parsed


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
    """Mirror of the billing provider's subscription for one household.

    ★ Historically a pure Stripe mirror; as of the Apple IAP work it mirrors
    EITHER Stripe OR Apple, discriminated by ``provider``. Deliberately ONE
    model rather than a second ``AppleSubscription`` table, so that
    ``is_entitled`` stays a single property with a single definition — every
    reader (the ``IsHouseholdEntitled`` gate, the serializer, the client seed,
    the reconcile command) already goes through it, and splitting the source
    would mean auditing all of them.

    Consequence to accept knowingly: rows are partly-null by provider. A Stripe
    row leaves the ``apple_*`` columns blank and vice versa. That is cheaper
    than two sources feeding one answer.

    ★ Stripe does not go away. The Expo **web** build has no StoreKit, and it is
    both the Path A bounce host and the manage-subscription destination, so
    dual-provider is the permanent steady state, not a migration window.
    """

    class Provider(models.TextChoices):
        STRIPE = "stripe", "Stripe"
        APPLE = "apple", "Apple App Store"

    class AppleEnvironment(models.TextChoices):
        """Mirrors ASSN v2 / App Store Server API ``environment``.

        ★ NOT bookkeeping. A **Sandbox** notification must never entitle a
        production household — that is the ``pk_test``-on-production trap
        (reference_stripe_pk_test_on_production) in a new costume, except here
        the attacker does not even need our keys: anyone can point a sandbox
        purchase at a production webhook URL. ``apple_entitled`` fails closed on
        anything that is not an exact match for the running environment.
        """

        UNKNOWN = "", "Unknown"
        SANDBOX = "Sandbox", "Sandbox"
        PRODUCTION = "Production", "Production"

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

    # Which billing provider backs this row. Existing rows are all Stripe, and
    # the default keeps every current code path unchanged.
    provider = models.CharField(
        max_length=16,
        choices=Provider.choices,
        default=Provider.STRIPE,
    )

    # ---- Apple (StoreKit 2 / App Store Server) -----------------------------
    #
    # ★ THE binding key. Apple's stable identifier for a subscription series:
    # it survives renewals, so it is the only thing that can answer "is this the
    # same subscription?" across a year of transactions. Scoped to an Apple ID,
    # NOT to a HouseHeld account — and one Apple ID can sign into any number of
    # HouseHeld accounts, which is exactly why the uniqueness constraint below
    # is load-bearing rather than tidy. See `apple.py` for the collision policy.
    apple_original_transaction_id = models.CharField(max_length=64, blank=True, default="")

    # ★ Our own opaque UUID4, minted once per household and sent to Apple as
    # StoreKit's `appAccountToken` so purchases carry a back-reference to us.
    #
    # ★ Deliberately NOT `household.id`, which is also a UUID and was the
    # obvious shortcut. Two reasons it is the wrong choice: it would ship an
    # internal identifier to a third party and into client-visible transaction
    # data, and — decisively — it could never be rotated, so a binding could
    # never be broken without also changing the household's primary key.
    #
    # ★ Stable per household rather than per purchase, and that is a bug
    # mitigation, not laziness: StoreKit has a documented defect where
    # `appAccountToken` reports a stale FIRST value on later purchases. With a
    # per-purchase token that silently misattributes; with a stable one the
    # stale value IS the correct value, so the defect cannot bite.
    apple_account_token = models.UUIDField(null=True, blank=True)

    apple_product_id = models.CharField(max_length=128, blank=True, default="")
    # Drives `apple_entitled`. Apple is authoritative for this; we never
    # extrapolate it locally.
    apple_expires_at = models.DateTimeField(null=True, blank=True)
    # Set by REFUND / REVOKE notifications. Independent of expiry: a refunded
    # subscription can still have a future `apple_expires_at`.
    apple_is_revoked = models.BooleanField(default=False)
    # Renewal intent, for rendering cancel state. NOT an entitlement input —
    # auto-renew off still entitles until `apple_expires_at`.
    apple_auto_renew = models.BooleanField(default=True)
    apple_environment = models.CharField(
        max_length=16,
        choices=AppleEnvironment.choices,
        blank=True,
        default=AppleEnvironment.UNKNOWN,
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
            # ★ THE anti-bleed constraint, and the reason this is a DB
            # constraint rather than a service-layer check.
            #
            # One Apple subscription must entitle at most ONE household, ever.
            # The application-level policy in `apple.py` refuses a collision
            # before it reaches here — but that policy runs inside a webhook
            # handler that Apple delivers AT LEAST ONCE and may deliver
            # concurrently, so two racing notifications could both pass a
            # read-then-write check. This constraint is the layer that makes
            # that race impossible rather than unlikely.
            #
            # Same partial-unique idiom as the Stripe ids above (and as
            # ExternalTransactionReport.uniq_etr_stripe_invoice_id_nonempty):
            # blank is the "no Apple subscription" state and must stay
            # non-unique, or the second Stripe-only household would collide on
            # "".
            models.UniqueConstraint(
                fields=["apple_original_transaction_id"],
                condition=~models.Q(apple_original_transaction_id=""),
                name="unique_apple_original_transaction_id",
            ),
            # The token is ours and minted per household, so a duplicate means
            # a minting bug, not a user action. Nullable-unique: NULLs do not
            # collide in Postgres, so pre-Apple rows are unaffected.
            models.UniqueConstraint(
                fields=["apple_account_token"],
                condition=models.Q(apple_account_token__isnull=False),
                name="unique_apple_account_token",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.household.name} · {self.status}"

    @property
    def stripe_entitled(self) -> bool:
        """Stripe's half of the entitlement answer — the original rule, unchanged."""
        return self.status in {self.Status.TRIALING, self.Status.ACTIVE}

    @property
    def apple_entitled(self) -> bool:
        """Apple's half. Server-verified state only — never a client claim.

        ★ Fails closed on every unknown. Three independent ways to be
        un-entitled, and all three are checked here rather than by callers:

          * no expiry recorded at all (we have never verified a transaction),
          * expiry in the past,
          * revoked (refund / Apple-side revocation) — independent of expiry,
            because a refunded subscription can still carry a future
            ``apple_expires_at``.

        ★ And the environment check, which is the one that looks optional and
        is not: a **Sandbox** transaction must never entitle a household on
        production. Sandbox purchases are free and anyone can make one, so
        without this a sandbox notification aimed at the production webhook is
        a free subscription for anybody. ``UNKNOWN`` never entitles either —
        if we could not read the environment we do not grant access.

        ``apple_auto_renew`` is deliberately NOT an input: a customer who has
        turned off renewal keeps access until ``apple_expires_at``.
        """
        if self.apple_is_revoked:
            return False
        if self.apple_expires_at is None:
            return False
        # ★ TWO exceptions to the environment rule, and neither is a widening of
        # it. App Review purchases arrive as test-environment transactions and
        # would otherwise never unlock the app for the reviewer:
        #
        #   * the household is named in APPLE_IAP_SANDBOX_HOUSEHOLD_IDS — covers
        #     a reviewer who uses the demo account the notes give them;
        #   * the APPLE_IAP_SANDBOX_UNTIL window is open — covers one who does
        #     not, by trading a broad population for a short duration.
        #
        # Note what this still refuses: every household not on the list once the
        # window has closed (fails closed), and any environment that is not
        # literally "Sandbox" — so ``UNKNOWN`` remains un-entitled for everyone,
        # allow-listed or not, window open or not.
        environment_ok = self.apple_environment == _expected_apple_environment() or (
            self.apple_environment == "Sandbox"
            and (_sandbox_entitlement_allowed(self.household_id) or _sandbox_window_open())
        )
        if not environment_ok:
            return False
        return self.apple_expires_at > timezone.now()

    @property
    def is_entitled(self) -> bool:
        """True if the household should have paid-feature access right now.

        ★ Still the single definition of "entitled" for the whole codebase —
        the gate, the serializer, the client seed, the reconcile command. The
        dual-provider change is absorbed HERE so none of those readers change.

        OR, not XOR, and deliberately: a household holding both a live Stripe
        subscription and a live Apple one is a billing incident to remediate,
        not a reason to deny access to someone paying twice.
        """
        return self.stripe_entitled or self.apple_entitled

    @property
    def is_apple_billed(self) -> bool:
        """Whether Apple, not Stripe, is the source of truth for this row.

        ★ Reads `provider` rather than sniffing for Apple ids, so a row mid-way
        through binding cannot be half-classified.
        """
        return self.provider == self.Provider.APPLE

    @property
    def resolved_billing_interval(self) -> str:
        """The interval this household is actually billed on, best available.

        Order: the Stripe-price mirror (authoritative) → the plan FK → "".
        Callers must treat "" as unknown, never as monthly — that
        conflation is the defect this property exists to fix.

        ★ An Apple row has neither: no Stripe price mirror and, usually, no plan
        FK — the product is identified by `apple_product_id`. Without this
        branch every Apple subscriber resolves to "", which the client's
        `resolveBillingCycle` then floors to monthly, so an ANNUAL Apple
        subscriber was shown monthly everywhere. Same conflation this property
        was written to prevent, arriving through the other provider.
        """
        if self.is_apple_billed and self.apple_product_id:
            # `Interval` is SubscriptionPlan's, not this model's — the interval
            # vocabulary belongs to the plan catalogue and is reused here so an
            # Apple row and a Stripe row cannot report it in different words.
            return (
                SubscriptionPlan.Interval.YEARLY
                if self.apple_product_id.endswith((".annual", ".yearly"))
                else SubscriptionPlan.Interval.MONTHLY
            )
        if self.billing_interval:
            return self.billing_interval
        plan = self.plan
        return plan.interval if plan is not None else ""

    @property
    def resolved_period_end(self) -> datetime | None:
        """When access currently runs out — whoever is billing it.

        ★ The Stripe columns are never written for an Apple row, so serialising
        `current_period_end` raw sent the client `null` and every date on the
        subscription screen rendered blank. Apple's equivalent is
        `apple_expires_at`, which `apple_entitled` already treats as
        authoritative — this exposes the SAME value the entitlement decision
        uses, so the date on screen cannot disagree with the access granted.

        ★ D21. That fix closed the INSTANCE and missed the CLASS, and the class
        came back: an Apple-provider row whose `apple_expires_at` is NULL — every
        household that has never completed an Apple purchase, including the
        review demo account — still resolved to `None` here. On device that
        rendered as a dangling **"Access until "** with nothing after it.

        So the fallback is now explicit rather than implied. An Apple row with
        no verified expiry falls back to the Stripe column, which is the right
        answer for a household that was previously Stripe-billed and the same
        `None` it already returned for one that was not. What this CANNOT do is
        invent a date — a household with no expiry on either side genuinely has
        none, and the client must render that absence as words rather than as an
        empty string. That half is the caller's job and is fixed alongside this.
        """
        if self.is_apple_billed and self.apple_expires_at is not None:
            return self.apple_expires_at
        return self.current_period_end

    @property
    def resolved_cancel_at_period_end(self) -> bool:
        """Is this subscription set to stop at the end of the current period?

        ★ Apple's equivalent of Stripe's `cancel_at_period_end` is auto-renew
        being OFF. Deliberately NOT an entitlement input (a customer who
        cancelled keeps access until expiry — see `apple_entitled`); it drives
        only whether the UI says "Cancels {date}" or "Renews {date}".
        """
        if self.is_apple_billed:
            return not self.apple_auto_renew
        return self.cancel_at_period_end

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


class AppleNotification(models.Model):
    """One row per App Store Server Notification we have accepted.

    ★ This is the idempotency layer, and it is a dedicated table for the same
    reason ``ExternalTransactionReport`` is: **Apple retries.** A notification is
    delivered at least once, and Apple re-sends on any non-2xx for up to five
    attempts over several days. Without a durable dedupe key, a retry re-runs
    every side effect.

    ★ Keyed on ``notification_uuid``, which Apple guarantees is stable **across
    retries of the same notification** — that is the whole point of the field.
    Explicitly NOT keyed on ``original_transaction_id`` (many notifications per
    subscription), nor on the signed payload (a retry may be byte-identical but
    nothing promises it), nor on ``transaction_id``.

    ★ And explicitly NOT leaning on ``SubscriptionEvent.uniq_stripe_event_id_nonempty``
    or any other table's constraint. That is the #700 / Play-reporting lesson
    written down twice already: a dedupe that keys on a *different column* in a
    table owned by a *different concern* will look like it works right up until
    the two concerns disagree about what "the same thing" means.

    The row is written BEFORE any side effect and inside the same transaction as
    the state change, so "we recorded it" and "we acted on it" cannot diverge.
    """

    class Result(models.TextChoices):
        APPLIED = "applied", "Applied — entitlement state re-derived"
        RECORDED = "recorded", "Recorded — no entitlement change by design"
        UNMATCHED = "unmatched", "No household could be resolved"
        REFUSED = "refused", "Binding refused — series belongs to another household"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    # Apple's per-notification identifier. THE dedupe key.
    notification_uuid = models.CharField(max_length=64)
    notification_type = models.CharField(max_length=40)
    subtype = models.CharField(max_length=40, blank=True, default="")

    # Denormalised for triage; the household may be null when nothing resolved.
    original_transaction_id = models.CharField(max_length=64, blank=True, default="", db_index=True)
    household = models.ForeignKey(
        "users.Household",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="apple_notifications",
    )
    environment = models.CharField(max_length=16, blank=True, default="")
    result = models.CharField(max_length=16, choices=Result.choices)

    # Decoded summary only — never the signed payload. It is large, it carries
    # customer data, and we already hold everything we act on.
    metadata = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "apple_notifications"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["notification_type", "-created_at"], name="apple_notif_type_created_idx"),
        ]
        constraints = [
            # ★ THE dedupe. Unconditional (not partial): unlike the Stripe id
            # columns, there is no "no notification uuid" state — a notification
            # without one never gets this far.
            models.UniqueConstraint(
                fields=["notification_uuid"],
                name="uniq_apple_notification_uuid",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.notification_type}/{self.subtype or '-'} · {self.notification_uuid} · {self.result}"


class AppleBindingConflict(models.Model):
    """One row per refused attempt to bind an Apple subscription to a second household.

    ★ Why a purpose-built table rather than a ``SubscriptionEvent`` row or a
    ``ConsentAuditEntry``: ``SubscriptionEvent`` is the **display history** the
    Payment History screen renders — the same reasoning that kept the Play
    reporting outbox out of it (see ``ExternalTransactionReport``'s docstring)
    applies here, and more so, because a conflict is not a billing event the
    customer should see in their transaction list. ``ConsentAuditEntry`` is the
    COPPA ledger and must not be diluted with billing disputes.

    ★ What this table is FOR, concretely: the collision policy REFUSES rather
    than transferring, which means a real paying customer can be turned away.
    That is the right trade (silently moving an entitlement between households
    is worse), but it is only defensible if every refusal is visible. Without
    this row a refusal is indistinguishable from the product being broken.

    ★ The expected shape of the data is NOT abuse. By far the likeliest cause
    is a **duplicate signup** — a parent who forgot their password, made a
    second HouseHeld account, and re-presented the same Apple ID. Read these
    rows as "someone needs account recovery" first and "someone is sharing a
    subscription" second; the user-facing copy is written that way too.

    Append-only by convention (nothing updates it) rather than by the
    ``ImmutableAuditManager`` machinery — that is reserved for the COPPA ledger
    where immutability is a regulatory requirement rather than good practice.
    """

    class Source(models.TextChoices):
        NOTIFICATION = "notification", "App Store Server Notification"
        CLIENT_SYNC = "client_sync", "Client-triggered verification"
        RESTORE = "restore", "Restore purchases"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    # The subscription series that was already bound. Not a FK to
    # HouseholdSubscription: the incumbent row can be deleted (household
    # deletion releases the binding) and the conflict record must outlive it.
    apple_original_transaction_id = models.CharField(max_length=64, db_index=True)

    # Who already holds it. SET_NULL so a later deletion cannot erase the
    # history of the refusal.
    incumbent_household = models.ForeignKey(
        "users.Household",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="apple_binding_conflicts_as_incumbent",
    )
    # Who was refused.
    claimant_household = models.ForeignKey(
        "users.Household",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="apple_binding_conflicts_as_claimant",
    )

    source = models.CharField(max_length=16, choices=Source.choices)
    apple_environment = models.CharField(max_length=16, blank=True, default="")
    # Free-form context (product id, notification type, transaction id). Never
    # the signed payload itself — it is large and carries customer data.
    metadata = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "apple_binding_conflicts"
        ordering = ["-created_at"]
        indexes = [
            # "Has this series collided before, and how often?" — the triage
            # query, and the one that separates a one-off duplicate signup from
            # a subscription being passed around.
            models.Index(
                fields=["apple_original_transaction_id", "-created_at"],
                name="abc_orig_txn_created_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"AppleBindingConflict · {self.apple_original_transaction_id} · {self.created_at.isoformat()}"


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


class CheckoutHandoff(models.Model):
    """A short-lived code standing in for one Stripe Checkout Session URL.

    ★ Why this exists at all: under Play's external content links programme the
    Android link-out passes a ``linkUri`` to Play, and **Play shows that URL to
    the parent** on its user-choice screen — beside the warning that "the
    developer will be responsible for all aspects of payments including
    refunds". Handing Play a raw ``checkout.stripe.com/c/pay/cs_live_…`` puts an
    opaque wall of characters, different every attempt so it can never become
    familiar, on the most trust-sensitive screen in the funnel. This row lets
    the ``linkUri`` be *our* host instead, forwarding to Stripe on arrival.

    ★ It is NOT a security boundary bolted onto an insecure URL. The Stripe
    Checkout URL is already a bearer capability, and so is this code. What the
    indirection buys is that the bearer capability the parent can see, and that
    lands in browser history and any link scanner in the path, now expires in
    **30 minutes rather than Stripe's 24 hours** — and reads as ours.

    **Lifetime, precisely** (the two windows are anchored differently on
    purpose):

    * ``expires_at`` = mint + 30 min, and bounds the FIRST redeem. It is sized
      for what can interrupt between mint and redeem — and the long pole is not
      a parent reading Play's screen slowly, it is Play's **Family Link consent
      screen**, which HouseHeld gets because it is child-directed and which can
      involve a second device and a second person. A tight TTL breaks precisely
      the case we cannot afford to break.
    * ``redeemed_at`` + 10 min bounds RETRIES of that first redeem, so worst
      case a code is live for 40 minutes.

    ★ **What "single use" means here**, because the two readings differ where it
    matters: the code maps to exactly one session, permanently, and dies
    promptly. It does NOT mean the second HTTP request fails. Redeem marks
    ``redeemed_at`` on first read but keeps serving the *same* URL for the grace
    window, because the failure that actually bites is *marked consumed, then
    the response is lost in flight* — a closed tab, a dropped tunnel — which
    under strict burn-once is a dead end for a parent who did nothing wrong.
    Re-serving the identical URL to the identical code grants no capability the
    first redeem did not already grant. What is never re-servable: a different
    session, a later session, or anything past the grace window.
    """

    # Unambiguous alphabet: Crockford base32 less I/L/O/U, so nothing in a code
    # can be misread off Play's screen. 16 chars × 5 bits = 80 bits of entropy,
    # which is not brute-forceable inside a 30-minute window.
    CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    CODE_LENGTH = 16

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=32, unique=True)
    household = models.ForeignKey(
        "users.Household",
        on_delete=models.CASCADE,
        related_name="checkout_handoffs",
    )
    # The Stripe-hosted URL this code forwards to. Never client-supplied: it is
    # captured server-side from the session we just created, which is what keeps
    # this from being an open-redirect primitive signed by our own domain.
    checkout_url = models.TextField()
    stripe_session_id = models.CharField(max_length=255, blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    redeemed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "checkout_handoffs"
        ordering = ["-created_at"]
        indexes = [
            # The only read path: redeem by code.
            models.Index(fields=["code"], name="handoff_code_idx"),
            # Housekeeping sweep in drain_outbox.
            models.Index(fields=["expires_at"], name="handoff_expires_idx"),
        ]

    def __str__(self) -> str:
        state = "redeemed" if self.redeemed_at else "unredeemed"
        return f"CheckoutHandoff · {self.household_id} · {state}"


class AppleClientError(models.Model):
    """One row per client-side StoreKit failure reported by the app.

    ★ **This table is the only production diagnostic the purchase path has.**
    ``@sentry/react-native`` was removed for the Apple 3.1.1 / 1.3 resubmission,
    so the mobile ``captureException`` is a no-op shim that writes nowhere. That
    is not an abstract gap: in rejection 7 the reviewer's purchase failed twice
    and the entire trace available afterwards was two ``apple/account-token``
    200s and an absence — no transaction, no ``/apple/sync/``, no notification.
    We could prove only that StoreKit had produced nothing, never why.

    ★ Deliberately NOT ``AppleNotification`` or ``AppleBindingConflict``. Those
    record things the SERVER verified and acted on; every row in them is trusted
    input. This records an unverified client claim about its own environment,
    and mixing the two would put untrusted text in tables whose whole value is
    that they are trustworthy. Same reasoning that kept the Play reporting
    outbox out of ``SubscriptionEvent``.

    ★ No PII, by construction rather than by review. The fields are a StoreKit
    error code, its message, a product id, a storefront country, a device model
    and an OS version. No email, no child data, no tokens, no signed payloads.
    ``message`` is the only free-form field and is length-capped at the
    serializer. (COPPA — CLAUDE.md security.)

    ★ Append-only by convention. Nothing updates these; they are evidence.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    # Who hit it. SET_NULL so deleting an account cannot erase the evidence that
    # its purchases were failing — the same reasoning as AppleBindingConflict.
    household = models.ForeignKey(
        "users.Household",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="apple_client_errors",
    )

    # ★ Where in the flow it died. This is the field that separates candidate
    # (a) from (b): 'preflight-missing-sku' means the catalogue came back
    # without our product, 'request-purchase' means StoreKit refused the sheet.
    stage = models.CharField(max_length=40, db_index=True)

    # expo-iap's canonical ErrorCode ('sku-not-found', 'user-cancelled', …).
    code = models.CharField(max_length=64, blank=True, default="", db_index=True)
    message = models.TextField(blank=True, default="")

    # ★ SKU + storefront together are the diagnosis when the catalogue is empty.
    # Blank means the client could not determine it, which is itself a signal —
    # the client normalises an unreadable storefront to null rather than to "",
    # so a blank here is "asked and could not answer", never "never asked".
    sku = models.CharField(max_length=128, blank=True, default="")
    storefront = models.CharField(max_length=16, blank=True, default="")

    device_model = models.CharField(max_length=64, blank=True, default="")
    os_version = models.CharField(max_length=32, blank=True, default="")
    # 'phone' | 'pad' — the field that would have settled in round seven whether
    # iPhone-compatibility-mode on iPad was involved at all.
    interface_idiom = models.CharField(max_length=16, blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "apple_client_errors"
        ordering = ["-created_at"]
        indexes = [
            # The triage query: "what failed, in what way, most recently?"
            models.Index(fields=["-created_at", "stage"], name="apple_cli_err_recent_idx"),
        ]

    def __str__(self) -> str:
        return f"AppleClientError · {self.stage} · {self.code or 'no-code'}"
