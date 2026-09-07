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
        # XP engine: the proportional award written when a household-local
        # period closes, and the upward correction written when a late
        # completion changes a CLOSED period's numerator. Separate sources so
        # the ledger stays legible and the pre-existing chore constraint
        # (scoped source="chore") is untouched.
        PERIOD = "period", "Period Award"
        PERIOD_ROLLOVER = "period_rollover", "Period Rollover Correction"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    profile = models.ForeignKey("users.Profile", on_delete=models.CASCADE, related_name="xp_transactions")
    amount = models.IntegerField()
    source = models.CharField(max_length=16, choices=Source.choices)
    reference_id = models.UUIDField(null=True, blank=True)
    description = models.CharField(max_length=200, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    # --- XP engine period columns (null for every non-period source) ---------
    # First day of the household-LOCAL period this row settles (Monday, matching
    # leaderboard_for_household and AllowanceConfig.day_of_week's 0=Mon).
    # Identifies the period for the uniqueness constraints below; reference_id
    # is a UUIDField and cannot encode (profile, date) without a contrived
    # uuid5, so this is the honest key.
    period_start = models.DateField(null=True, blank=True)
    # ★ The ratio FROZEN AS-OF CLOSE. Not derived on read.
    #
    # This is what makes rollover provably additive. The denominator must not be
    # recomputed later, because a closed window CAN still gain instances:
    # `generate_chore_instances --date` backfills a past date, and an on-request
    # chore can be created with a past due_date. Either would grow a recomputed
    # denominator, drop the ratio, and make a correction NEGATIVE — the exact
    # failure the period-award design was chosen to avoid. Freezing it means a
    # late completion can only ever raise the numerator, so corrections are
    # monotonic and no clamp is needed.
    #
    # Secondary benefit: the row explains itself in the ledger and in support
    # ("71 = 100 x 5/7") instead of being an unexplained integer.
    numerator = models.IntegerField(null=True, blank=True)
    denominator = models.IntegerField(null=True, blank=True)

    class Meta:
        db_table = "xp_transactions"
        ordering = ["-created_at"]
        constraints = [
            # PR-INTEGRITY backstop — mirrors PointTransaction's
            # unique_chore_reward_credit_per_instance; see that comment.
            #
            # ★ INERT for chore credit since the XP engine (#659), and the
            # "mirrors" above no longer means "both fire". Per-completion XP is
            # always 0 and `award_for_chore_completion` skips the ledger row for
            # a zero award (see the `if xp_amount:` guard below), so no
            # chore-credit path writes a row this can conflict on. The
            # PointTransaction constraint is the SOLE database backstop against
            # chore double-credit — do not treat this as a second layer behind
            # it. Kept because it still guards the source="chore" shape if
            # anything writes one again. Full note: DEFERRED.md (2026-09-08).
            models.UniqueConstraint(
                fields=["reference_id"],
                condition=models.Q(source="chore", reference_id__isnull=False),
                name="unique_chore_xp_credit_per_instance",
            ),
            # XP engine, constraint 1 of 2 — ONE close-out award per profile per
            # period. Copies the Notification.dedupe_key shape (partial unique
            # under a condition). The hourly command re-runs every tick by
            # design (self-healing on a dropped tick), so this is what makes it
            # idempotent at the DATABASE level rather than by check-then-act.
            # Without it, source="period" falls outside the chore constraint's
            # condition and is entirely unprotected.
            models.UniqueConstraint(
                fields=["profile", "period_start"],
                condition=models.Q(source="period", period_start__isnull=False),
                name="uniq_period_xp_award_per_profile_period",
            ),
            # XP engine, constraint 2 of 2 — ONE rollover correction per
            # TRIGGERING INSTANCE, ever. Deliberately keyed on the instance and
            # not on (profile, period_start): keying it on the period would cap
            # a period at one correction, and two chores forgotten on different
            # days is ordinary. Exact shape of the chore constraint above.
            models.UniqueConstraint(
                fields=["reference_id"],
                condition=models.Q(source="period_rollover", reference_id__isnull=False),
                name="uniq_period_rollover_per_instance",
            ),
        ]
