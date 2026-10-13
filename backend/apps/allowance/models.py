from __future__ import annotations

import uuid
from datetime import UTC, datetime

from django.db import models
from django.db.models import Sum


class AllowanceConfig(models.Model):
    """Per-household allowance distribution configuration.

    Schedule fields:
        - period: DISABLED | DAILY | WEEKLY | MONTHLY | CUSTOM
        - day_of_week: WEEKLY only (0=Mon..6=Sun)
        - day_of_month: MONTHLY single-day legacy field (preserved for back-compat)
        - monthly_days: MONTHLY multi-select (1-28 ints) — preferred over day_of_month
        - custom_rules: CUSTOM only — list of {"ordinal": 1..5, "dayOfWeek": 0..6}

    NOTE: there is currently no scheduler that automatically fires
    allowance distribution. The schedule fields are persisted but only
    consumed by the manual /distribute admin flow. A future PR will add
    a `generate_allowance_payments` management command that uses the
    shared evaluator at apps.scheduling.recurrence to drive auto-payout.
    """

    class Period(models.TextChoices):
        DISABLED = "disabled", "Disabled"
        DAILY = "daily", "Daily"
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"
        CUSTOM = "custom", "Custom"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    household = models.OneToOneField("users.Household", on_delete=models.CASCADE, related_name="allowance_config")
    period = models.CharField(max_length=16, choices=Period.choices, default=Period.DISABLED)
    day_of_week = models.IntegerField(default=0)  # 0=Mon ... 6=Sun
    day_of_month = models.IntegerField(default=1)  # 1-28 (legacy single-day; prefer monthly_days)
    monthly_days = models.JSONField(default=list, blank=True)  # e.g. [1, 15, 28]
    custom_rules = models.JSONField(default=list, blank=True)  # e.g. [{"ordinal": 2, "dayOfWeek": 1}]
    auto_payout = models.BooleanField(default=False)
    per_user_amounts = models.JSONField(default=dict, blank=True)
    last_payment_date = models.DateTimeField(null=True, blank=True)
    # Bryson #7 "skip next payment": there is no stored next-payment pointer
    # (the next date is computed on the fly), so this field records a skip —
    # the end of the period containing the skipped payment date.
    # compute_next_payment_date treats it as a floor: the next returned date
    # is strictly after it, landing in the following period. Stale (past)
    # values are ignored, never consumed forever. Set only by pay-now with
    # skip_next=true; WEEKLY/MONTHLY/DAILY only (CUSTOM has no clean period
    # boundary and is gated out).
    skip_next_until = models.DateField(null=True, blank=True)
    # Sweep D-2: the household-local date auto-payout was switched on. The
    # scheduled payout job pays only scheduled dates on or after it, so turning
    # auto-payout on never pays retroactively for periods before it was on.
    # Set when auto_payout goes true, cleared when it goes false.
    auto_payout_since = models.DateField(null=True, blank=True)

    class Meta:
        db_table = "allowance_configs"

    def save(self, *args, **kwargs):
        # Sweep D-2: every writer (settings PATCH, onboarding, seed) goes
        # through here, so the start date can't be forgotten by one of them.
        # Switching auto-payout on starts it from the household's today;
        # switching it off forgets the start, so a later re-enable never pays
        # for the time it was off.
        if self.auto_payout and self.auto_payout_since is None:
            from apps.notifications.scheduling import household_now

            self.auto_payout_since = household_now(self.household).date()
        elif not self.auto_payout:
            self.auto_payout_since = None
        update_fields = kwargs.get("update_fields")
        if update_fields is not None and "auto_payout" in update_fields:
            kwargs["update_fields"] = {*update_fields, "auto_payout_since"}
        super().save(*args, **kwargs)


class AllowancePayment(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"
        DECLINED = "declined", "Declined"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="allowance_payments")
    amount = models.PositiveIntegerField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    period_label = models.CharField(max_length=50, blank=True, default="")
    processed_by = models.ForeignKey(
        "users.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="processed_allowance_payments",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)
    # Idempotency: clients may retry pay-attempts on flaky networks. The
    # client supplies a UUID per logical attempt; if a payment already
    # exists with that key, the view returns the existing row instead of
    # creating a new one. Empty key = idempotency disabled (legacy rows).
    idempotency_key = models.CharField(max_length=64, blank=True, default="", db_index=True)
    # Allowance pay-now (Bryson #3/#4): True when this payment was an ad-hoc
    # early payout (a parent tapped "Pay Now" ahead of schedule) rather than a
    # normal scheduled distribution. Surfaced as "(early)" in the last-payment
    # text. Additive, defaults False — existing rows read as not-early.
    is_early = models.BooleanField(default=False)
    # Sweep D-2: the scheduled payout date this payment is FOR (null on
    # parent-initiated payments). One scheduled payout per kid per date,
    # enforced by the database — the payout job can run, re-run or race
    # itself and still never pay a kid twice for the same date.
    scheduled_for = models.DateField(null=True, blank=True)

    class Meta:
        db_table = "allowance_payments"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["idempotency_key"],
                condition=models.Q(idempotency_key__gt=""),
                name="unique_allowance_payment_idempotency_key",
            ),
            models.UniqueConstraint(
                fields=["profile", "scheduled_for"],
                condition=models.Q(scheduled_for__isnull=False),
                name="unique_scheduled_allowance_payment_per_profile_date",
            ),
        ]


class AllowancePayoutRun(models.Model):
    """One row per run of the scheduled auto-payout job (sweep D-2).

    The last-run record: Heroku Scheduler has no alerting and the heartbeat
    URLs are unset in production, so this is how anyone can confirm the job
    ran — the newest row's ``finished_at``, and what it did.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    started_at = models.DateTimeField()
    finished_at = models.DateTimeField()
    households_checked = models.PositiveIntegerField(default=0)
    payments_created = models.PositiveIntegerField(default=0)
    households_failed = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "allowance_payout_runs"
        ordering = ["-finished_at"]


class PointAdjustment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="point_adjustments")
    amount = models.IntegerField()  # positive = add, negative = remove
    reason = models.CharField(max_length=200, blank=True, default="")
    created_by = models.ForeignKey(
        "users.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_point_adjustments",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "point_adjustments"
        ordering = ["-created_at"]


class PointTransaction(models.Model):
    """Audit log of all point movements for a profile."""

    class Type(models.TextChoices):
        ALLOWANCE_PAID = "allowance_paid", "Allowance Paid"
        ALLOWANCE_DECLINED = "allowance_declined", "Allowance Declined"
        REWARD_REDEEMED = "reward_redeemed", "Reward Redeemed"
        REWARD_REFUNDED = "reward_refunded", "Reward Refunded"
        MANUAL_ADJUSTMENT = "manual_adjustment", "Manual Adjustment"
        CHORE_REWARD = "chore_reward", "Chore Reward"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="point_transactions")
    type = models.CharField(max_length=24, choices=Type.choices)
    description = models.CharField(max_length=200, blank=True, default="")
    amount = models.IntegerField()
    reference_id = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    idempotency_key = models.CharField(max_length=64, blank=True, default="", db_index=True)

    class Meta:
        db_table = "point_transactions"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["idempotency_key"],
                condition=models.Q(idempotency_key__gt=""),
                name="unique_point_transaction_idempotency_key",
            ),
            # PR-INTEGRITY backstop: at most ONE chore-reward credit per
            # instance, ever (approved-is-final makes this a true invariant —
            # unmark/reject are blocked on APPROVED, so no legitimate path
            # credits the same instance twice). Race-proof regardless of
            # which code path tries.
            models.UniqueConstraint(
                fields=["reference_id"],
                condition=models.Q(type="chore_reward", reference_id__isnull=False),
                name="unique_chore_reward_credit_per_instance",
            ),
        ]


# Smoke #4: transaction types that count as points EARNED (not net movement).
# CHORE_REWARD = chore credit/approve; ALLOWANCE_PAID = allowance payout;
# MANUAL_ADJUSTMENT = parent adjustment (positive rows only — the amount>0
# filter in earned_points_today drops deductions). Deliberately excluded:
# REWARD_REDEEMED (a spend), REWARD_REFUNDED (a returned spend, not new
# earnings), ALLOWANCE_DECLINED (a 0-amount audit record).
EARNED_POINT_TYPES = (
    PointTransaction.Type.CHORE_REWARD,
    PointTransaction.Type.ALLOWANCE_PAID,
    PointTransaction.Type.MANUAL_ADJUSTMENT,
)


def earned_points_today(profile_id) -> int:
    """Points earned so far in the current UTC day, summed from the ledger.

    Same source as points_balance (every balance mutation writes a
    PointTransaction), so the two cannot structurally drift — the recon's
    core finding against the old client-side chore-default sum. Window is
    the UTC calendar day (00:00–24:00 UTC), consistent with the reward-limit
    windows and created_at storage; NOT household-tz (tz stays sealed to
    the notification jobs). Summing the ledger amount means the latest-due
    guard's 0-point credits contribute 0, not the chore default.
    """
    day_start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    total = PointTransaction.objects.filter(
        profile_id=profile_id,
        type__in=EARNED_POINT_TYPES,
        amount__gt=0,
        created_at__gte=day_start,
    ).aggregate(total=Sum("amount"))["total"]
    return total or 0
