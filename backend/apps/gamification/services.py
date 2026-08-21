"""XP award + badge progression.

Called from chore approval flow — updates ChoreProgress, logs XPTransaction,
awards new BadgeAwards as tiers are crossed.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date, timedelta

from django.db import transaction
from django.db.models import Sum

from apps.notifications.scheduling import household_now
from apps.users.avatar_storage import signed_photo_url
from apps.users.models import Profile

from .models import BadgeAward, ChoreProgress, XPTransaction, tier_for_count

# Flat XP per level. THE canonical level curve for the whole product — the
# leaderboard, the profile switcher, the level-up push copy and the mobile
# progress bar all resolve to this one function.
#
# The mobile app mirrors it in `mobile/src/utils/levels.ts`; the shared
# fixture `mobile/src/utils/__fixtures__/levelCurve.json` pins both sides, so
# changing one without the other fails a test. A client-only triangular curve
# used to disagree with this one (level 4 vs 13 at 1280 XP).
XP_PER_LEVEL = 100


def level_for_xp(total_xp: int) -> int:
    """Level for a lifetime XP total. Levels are 1-based."""
    return max(1, (total_xp // XP_PER_LEVEL) + 1)


@transaction.atomic
def award_for_chore_completion(
    profile: Profile,
    chore,
    xp_amount: int,
    completion_date: date,
    reference_id=None,
) -> dict:
    """Record XP + advance chore progress + award badge tiers.

    Returns a summary dict: {xp_awarded, tier_reached (or None), level_up (bool)}.

    XP engine: `xp_amount` is now 0 on every chore-completion path — XP is
    awarded proportionally at period close (see `period_award.settle_period`),
    not per completion. This function is still called for every completion
    because it owns ChoreProgress, streaks and badge tiers, all keyed to
    `completion_count` and none of which changed.
    """
    # 1. Log XP transaction — skipped for a zero award.
    #
    # XP engine: with per-completion XP decoupled, `xp_amount` is 0 for chores.
    # Writing 0-amount rows would pad the ledger with one no-op row per
    # completion and, worse, they would land in the leaderboard's windowed
    # aggregate (which sums `amount` over `created_at`) — inflating row counts
    # and making a genuinely empty window indistinguishable from a busy one.
    # Guarded HERE rather than at the three call sites so those paths cannot
    # drift apart.
    if xp_amount:
        XPTransaction.objects.create(
            profile=profile,
            amount=xp_amount,
            source=XPTransaction.Source.CHORE,
            reference_id=reference_id,
            description=f"Completed chore: {chore.name}",
        )

    # 2. Update ChoreProgress
    progress, _ = ChoreProgress.objects.get_or_create(profile=profile, chore=chore)
    progress.completion_count += 1

    # Streak: consecutive days (or same day ok, but not gaps)
    if progress.last_completed_date:
        delta = (completion_date - progress.last_completed_date).days
        if delta == 0:
            pass  # same day, streak unchanged
        elif delta == 1:
            progress.current_streak += 1
        else:
            progress.current_streak = 1
    else:
        progress.current_streak = 1
    if progress.current_streak > progress.longest_streak:
        progress.longest_streak = progress.current_streak
    progress.last_completed_date = completion_date

    # 3. Badge tier check
    new_tier = tier_for_count(progress.completion_count)
    tier_crossed = None
    if new_tier > progress.current_tier:
        # Award every tier between current and new (usually just one step)
        for t in range(progress.current_tier + 1, new_tier + 1):
            BadgeAward.objects.get_or_create(profile=profile, chore=chore, tier=t)
            tier_crossed = t
        progress.current_tier = new_tier
    progress.save()

    # 4. Level-up check — see level_for_xp (XP_PER_LEVEL flat per level)
    old_level = profile.current_level
    new_level = level_for_xp(profile.total_xp)
    level_up = False
    if new_level > old_level:
        profile.current_level = new_level
        profile.save(update_fields=["current_level"])
        level_up = True

    return {
        "xp_awarded": xp_amount,
        "tier_reached": tier_crossed,
        "level_up": level_up,
        "new_level": profile.current_level,
        "current_streak": progress.current_streak,
    }


def leaderboard_for_household(household, period: str | None = None) -> Iterable[dict]:
    """Return leaderboard entries for a household, sorted by XP desc.

    period: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all' (default)
    Non-'all' periods compute XP from XPTransactions in the window.

    ★ Windows are HOUSEHOLD-LOCAL. This was `date.today()` — server-local, UTC
    on Heroku — which is a plain defect independent of the XP engine: a
    household west of UTC saw its "today" leaderboard roll over mid-evening.
    The XP engine makes it visible rather than causing it, because period
    awards settle on a household-local Monday boundary, so a Sunday-night
    award would otherwise land in the wrong leaderboard week.

    Week start is MONDAY (`weekday()`, 0=Mon), matching
    `period_xp.period_start_for` and `AllowanceConfig.day_of_week`.
    """
    today = household_now(household).date()
    period_start = None
    if period == "daily":
        period_start = today
    elif period == "weekly":
        period_start = today - timedelta(days=today.weekday())
    elif period == "monthly":
        period_start = today.replace(day=1)
    elif period == "yearly":
        period_start = today.replace(month=1, day=1)

    # PERF #5 (PR-4): non-'all' periods compute window XP via ONE grouped
    # aggregate over the household's transactions, not a per-profile query +
    # Python sum (the N+1 that also pulled every in-window row into memory).
    # 'all' stays on the denormalized total_xp.
    xp_in_window: dict = {}
    if period_start is not None:
        xp_in_window = {
            row["profile_id"]: row["xp"]
            for row in (
                XPTransaction.objects.filter(
                    profile__household=household,
                    created_at__date__gte=period_start,
                )
                .values("profile_id")
                .annotate(xp=Sum("amount"))
            )
        }

    entries = []
    for profile in household.profiles.filter(is_active=True):
        xp = profile.total_xp if period_start is None else xp_in_window.get(profile.id, 0)
        entries.append(
            {
                "profile_id": str(profile.id),
                "profile_name": profile.name,
                # SECOND READ PATH for the avatar. Profile.avatar_url holds an
                # S3 KEY under a PRIVATE prefix, so it must be signed here too
                # — handing the raw key to the client renders a broken image
                # (and a bare bucket URL would 403). ProfileSerializer signs
                # the other path; this dict bypasses that serializer entirely.
                # Empty stays "" (LeaderboardEntrySerializer.avatar_url is a
                # CharField(allow_blank=True), not nullable).
                "avatar_url": signed_photo_url(profile.avatar_url) if profile.avatar_url else "",
                "avatar_color": profile.avatar_color,
                "role": profile.role,
                "total_xp": xp,
                "current_level": profile.current_level,
            }
        )
    entries.sort(key=lambda e: e["total_xp"], reverse=True)
    for rank, e in enumerate(entries, 1):
        e["rank"] = rank
    return entries
