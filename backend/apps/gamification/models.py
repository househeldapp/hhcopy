from __future__ import annotations

import uuid

from django.db import models

BADGE_TIERS = [
    (1, "Common", 1, "#9ca3af"),
    (2, "Uncommon", 10, "#22c55e"),
    (3, "Rare", 25, "#3b82f6"),
    (4, "Epic", 50, "#8b5cf6"),
    (5, "Elite", 100, "#ec4899"),
    (6, "Legendary", 150, "#f59e0b"),
    (7, "Mythic", 200, "#ef4444"),
    (8, "Ultimate", 300, "#06b6d4"),
]

BADGE_THRESHOLDS = {tier: threshold for tier, _, threshold, _ in BADGE_TIERS}
_TIER_NAMES = {tier: name for tier, name, _threshold, _color in BADGE_TIERS}


def tier_name(tier: int) -> str:
    """Human-readable badge tier name (e.g. ``3`` -> ``"Rare"``).

    Returns ``""`` for an unknown tier so callers degrade gracefully rather
    than raising mid-notification.
    """
    return _TIER_NAMES.get(tier, "")


def tier_for_count(count: int) -> int:
    """Return the highest tier whose threshold is met, or 0."""
    achieved = 0
    for tier, _name, threshold, _color in BADGE_TIERS:
        if count >= threshold:
            achieved = tier
    return achieved


class ChoreProgress(models.Model):
    """Per-profile per-chore completion count. Drives badge tier progression."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="chore_progress")
    chore = models.ForeignKey("chores.Chore", on_delete=models.CASCADE, related_name="progress")

    completion_count = models.PositiveIntegerField(default=0)
    current_tier = models.PositiveSmallIntegerField(default=0)

    current_streak = models.PositiveIntegerField(default=0)
    longest_streak = models.PositiveIntegerField(default=0)
    last_completed_date = models.DateField(null=True, blank=True)

    class Meta:
        db_table = "chore_progress"
        constraints = [
            models.UniqueConstraint(fields=["profile", "chore"], name="unique_profile_chore"),
        ]


class BadgeAward(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="badges")
    chore = models.ForeignKey("chores.Chore", on_delete=models.CASCADE, related_name="badges_awarded")
    tier = models.PositiveSmallIntegerField()
    awarded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "badge_awards"
        ordering = ["-awarded_at"]
        constraints = [
            models.UniqueConstraint(fields=["profile", "chore", "tier"], name="unique_profile_chore_tier"),
        ]


class XPTransaction(models.Model):
    class Source(models.TextChoices):
        CHORE = "chore", "Chore"
        BONUS = "bonus", "Bonus"
        BADGE = "badge", "Badge"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="xp_transactions")
    amount = models.IntegerField()
    source = models.CharField(max_length=16, choices=Source.choices)
    reference_id = models.UUIDField(null=True, blank=True)
    description = models.CharField(max_length=200, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "xp_transactions"
        ordering = ["-created_at"]
        constraints = [
            # PR-INTEGRITY backstop — mirrors PointTransaction's
            # unique_chore_reward_credit_per_instance; see that comment.
            models.UniqueConstraint(
                fields=["reference_id"],
                condition=models.Q(source="chore", reference_id__isnull=False),
                name="unique_chore_xp_credit_per_instance",
            ),
        ]
