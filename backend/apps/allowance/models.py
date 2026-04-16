from __future__ import annotations

import uuid

from django.db import models


class AllowanceConfig(models.Model):
    class Period(models.TextChoices):
        DISABLED = "disabled", "Disabled"
        DAILY = "daily", "Daily"
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    household = models.OneToOneField(
        "users.Household", on_delete=models.CASCADE, related_name="allowance_config"
    )
    period = models.CharField(max_length=16, choices=Period.choices, default=Period.DISABLED)
    day_of_week = models.IntegerField(default=0)  # 0=Mon ... 6=Sun
    day_of_month = models.IntegerField(default=1)  # 1-28
    auto_payout = models.BooleanField(default=False)
    per_user_amounts = models.JSONField(default=dict, blank=True)
    last_payment_date = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "allowance_configs"


class AllowancePayment(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"
        DECLINED = "declined", "Declined"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey(
        "users.Profile", on_delete=models.CASCADE, related_name="allowance_payments"
    )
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

    class Meta:
        db_table = "allowance_payments"
        ordering = ["-created_at"]


class PointAdjustment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey(
        "users.Profile", on_delete=models.CASCADE, related_name="point_adjustments"
    )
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
    profile = models.ForeignKey(
        "users.Profile", on_delete=models.CASCADE, related_name="point_transactions"
    )
    type = models.CharField(max_length=24, choices=Type.choices)
    description = models.CharField(max_length=200, blank=True, default="")
    amount = models.IntegerField()
    reference_id = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "point_transactions"
        ordering = ["-created_at"]
