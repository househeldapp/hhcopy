from __future__ import annotations

import uuid

from django.db import models


class Reward(models.Model):
    class LimitType(models.TextChoices):
        PER_USER = "per_user", "Per User"
        PER_HOUSEHOLD = "per_household", "Per Household"

    class LimitPeriod(models.TextChoices):
        DAILY = "daily", "Daily"
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"
        YEARLY = "yearly", "Yearly"
        UNLIMITED = "unlimited", "Unlimited"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    household = models.ForeignKey("users.Household", on_delete=models.CASCADE, related_name="rewards")

    name = models.CharField(max_length=100)
    description = models.TextField(blank=True, default="")
    icon = models.CharField(max_length=16, blank=True, default="")
    image_url = models.URLField(blank=True, default="")

    # If empty list → everyone; else specific profile IDs
    assigned_users = models.JSONField(default=list, blank=True)
    # {profile_id_or "__all__" : price}
    user_pricing = models.JSONField(default=dict, blank=True)

    limit_type = models.CharField(max_length=20, choices=LimitType.choices, default=LimitType.PER_USER)
    limit_period = models.CharField(max_length=20, choices=LimitPeriod.choices, default=LimitPeriod.UNLIMITED)
    limit_count = models.PositiveIntegerField(default=0)

    requires_scheduling = models.BooleanField(default=True)
    requires_approval = models.BooleanField(default=False)

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "rewards"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["household", "name"],
                condition=models.Q(is_active=True),
                name="unique_active_reward_name_per_household",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.household.name})"

    @property
    def needs_approval(self) -> bool:
        """Effective approval: a scheduled reward ALWAYS needs a parent.

        Sweep S-17. Scheduling is a delivery-step concept (Decision 3): a
        reward with no approval is fulfilled at purchase, so it never reaches a
        step where a date means anything. The stored flags can't be trusted to
        agree: the field defaults above ARE the bad pair (scheduling on,
        approval off), rewards created before #801 carry it, and onboarding
        creates rewards without going through RewardSerializer.validate. Read
        this, not `requires_approval`, wherever approval decides behaviour.
        """
        return self.requires_approval or self.requires_scheduling

    def price_for(self, profile_id: str) -> int | None:
        """Resolve price for a profile. Returns None if not purchasable."""
        pricing = self.user_pricing or {}
        if str(profile_id) in pricing:
            return int(pricing[str(profile_id)])
        if "__all__" in pricing:
            return int(pricing["__all__"])
        return None


class Redemption(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        DENIED = "denied", "Denied"
        FULFILLED = "fulfilled", "Fulfilled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reward = models.ForeignKey(Reward, on_delete=models.CASCADE, related_name="redemptions")
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="redemptions")

    points_spent = models.PositiveIntegerField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)

    scheduled_date = models.DateField(null=True, blank=True)
    scheduled_time = models.TimeField(null=True, blank=True)

    approved_by = models.ForeignKey(
        "users.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="approved_redemptions",
    )
    denial_reason = models.TextField(blank=True, default="")
    # Bryson QA-B #2: optional note the kid attaches when redeeming
    # (special requests / extra info), shown on the parent approval card.
    # Write-once at purchase; length capped at 500 by PurchaseSerializer.
    kid_comment = models.TextField(blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)
    # Bryson QA-B #1: fulfillment timestamp, set when a parent marks the
    # (approved, scheduled) redemption delivered via /fulfill/. Pure
    # tracking — never reverses approval and never moves points.
    delivered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "redemptions"
        ordering = ["-created_at"]
