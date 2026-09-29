"""Writing period XP — the close-out award and the rollover correction.

Two write paths, both idempotent at the DATABASE level rather than by
check-then-act, because the hourly command re-runs every tick by design (it
self-heals a dropped tick, so it MUST be safe to run repeatedly):

  settle_period()   ONE row per (profile, period_start), source="period",
                    guarded by uniq_period_xp_award_per_profile_period.
  apply_rollover()  ONE row per triggering instance, source="period_rollover",
                    guarded by uniq_period_rollover_per_instance.

Both freeze `numerator`/`denominator` on the row. See the model comment for why
recomputing a closed denominator would make corrections negative.

Rollover is bounded to the IMMEDIATELY PRECEDING period. Unbounded rollover
means past weeks never stabilise and a level-up can fire for a period months
gone — a celebration for something the child has forgotten doing is worse than
no celebration.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from zoneinfo import ZoneInfo

from django.db import IntegrityError, transaction
from django.db.models import F, Sum

from apps.users.models import Profile

from .models import XPTransaction
from .period_xp import (
    NUMERATOR_STATUSES,
    PeriodRatio,
    compute_ratio,
    instances_for_period,
    period_bounds,
    period_start_for,
    previous_period_start,
)
from .services import level_for_xp


@dataclass(frozen=True)
class AwardResult:
    """Outcome of one settle/rollover attempt."""

    written: bool
    amount: int = 0
    level_up: bool = False
    new_level: int = 0
    # True when the DB constraint (not our pre-check) rejected the write — the
    # signal that a concurrent run got there first. Not an error.
    deduped: bool = False


def _recompute_level(profile_id) -> tuple[bool, int]:
    """Recompute `current_level` from the profile's CURRENT total_xp.

    ★ The engine owns this. `level_for_xp` previously ran ONLY inside
    `award_for_chore_completion`, and only for the chore's assignee — so
    APPROVER_XP_BONUS moved `total_xp` with no recompute and approver XP had
    never produced a level-up for anyone, ever. That was structural, not
    latency. A period award that skipped the recompute would be a level-up that
    never fires.

    Safe to call from anywhere: the `>` guard means it can only ratchet up,
    never take a level away.
    """
    profile = Profile.objects.get(pk=profile_id)
    new_level = level_for_xp(profile.total_xp)
    if new_level > profile.current_level:
        profile.current_level = new_level
        profile.save(update_fields=["current_level"])
        return True, new_level
    return False, profile.current_level


def _credit(profile_id, amount: int) -> None:
    """Atomic SQL UPDATE — read-modify-write would lose concurrent increments."""
    Profile.objects.filter(pk=profile_id).update(total_xp=F("total_xp") + amount)


def period_predates_profile(profile: Profile, period_start: date, zone: ZoneInfo) -> bool:
    """True when the period had already CLOSED before the profile existed.

    ★ Why the empty-denominator rule does NOT cover this. `PeriodRatio.award()`
    pays an empty period IN FULL by settled spec — "a parent or kid with no
    chores assigned that period levels anyway". That ruling is about a member
    who was present and had nothing to do. It says nothing about a profile that
    did not exist during the period at all, and the two are indistinguishable
    from the ratio alone: both produce `denominator == 0`.

    Without this guard every newly created profile was settled for the week
    before it existed, and because `PERIOD_XP_AWARD == XP_PER_LEVEL` that is
    exactly one level. A brand-new account read as **level 2 with no activity**
    on the screen immediately after onboarding — the first thing an App Review
    reviewer sees. Observed on household `1e4c919d` during Run A: profile
    created 2026-09-29 11:48Z, awarded 100 XP at 12:00Z for the week of
    2026-09-21, a week that closed before the profile was created.

    Compared in the household's LOCAL date space: period boundaries are
    household-local while `created_at` is stored in UTC, so a naive comparison
    would be wrong by up to a day at the edges.

    Deliberately `<` and not `<=`: a profile created ON the period's last day
    did exist during that period, and the empty-denominator ruling applies to
    it normally.
    """
    _, period_end = period_bounds(period_start)
    created_local = profile.created_at.astimezone(zone).date()
    return period_end < created_local


def already_settled(profile, period_start: date) -> bool:
    return XPTransaction.objects.filter(
        profile=profile,
        source=XPTransaction.Source.PERIOD,
        period_start=period_start,
    ).exists()


def awarded_so_far(profile, period_start: date) -> int:
    """Total XP already written for this period — close-out plus corrections.

    A correction is a top-up to target, so it must know what target has already
    been paid.
    """
    return (
        XPTransaction.objects.filter(
            profile=profile,
            period_start=period_start,
            source__in=(XPTransaction.Source.PERIOD, XPTransaction.Source.PERIOD_ROLLOVER),
        ).aggregate(total=Sum("amount"))["total"]
        or 0
    )


def settle_period(profile: Profile, period_start: date, zone: ZoneInfo | None = None) -> AwardResult:
    """Write the close-out award for a completed period.

    Idempotent: the unique constraint is the real guard, so a second concurrent
    run returns deduped=True rather than double-crediting.

    ``zone`` is the household's tz. When supplied, an EMPTY period that closed
    before the profile existed is skipped — see `period_predates_profile`. It is
    optional so the many direct callers in the test-suite keep working; the
    hourly command always passes it.

    ★ The emptiness half of that condition is load-bearing and deliberate. A
    bare "created after the period → skip" also suppresses a profile that has
    REAL recorded work in the window, which is reachable (a chore instance
    assigned to a newly added child with a due date in the closed week). Gating
    on `ratio.is_empty` means this can only ever withhold a vacuous full award,
    never a proportional one someone earned.
    """
    ratio = compute_ratio(profile, period_start)
    if ratio.is_empty and zone is not None and period_predates_profile(profile, period_start, zone):
        return AwardResult(written=False)
    amount = ratio.award()

    try:
        with transaction.atomic():
            XPTransaction.objects.create(
                profile=profile,
                amount=amount,
                source=XPTransaction.Source.PERIOD,
                period_start=period_start,
                numerator=ratio.numerator,
                denominator=ratio.denominator,
                description=(
                    f"Week of {period_start.isoformat()}: {ratio.numerator}/{ratio.denominator} effort"
                    if not ratio.is_empty
                    else f"Week of {period_start.isoformat()}: nothing assigned"
                ),
            )
            _credit(profile.id, amount)
    except IntegrityError:
        # uniq_period_xp_award_per_profile_period — another tick won the race.
        return AwardResult(written=False, deduped=True)

    level_up, new_level = _recompute_level(profile.id)
    return AwardResult(written=True, amount=amount, level_up=level_up, new_level=new_level)


def apply_rollover(instance) -> AwardResult:
    """Top up a CLOSED period after a late completion.

    Called for an instance whose `due_date` falls in the period immediately
    before the one currently open. Writes the difference between what the
    frozen-denominator ratio is now worth and what has already been paid.

    ★ Provably non-negative: the denominator is frozen on the close-out row, so
    a late completion can only raise the numerator. The `amount <= 0` branch
    below is therefore a belt-and-braces guard against a no-op call (e.g. the
    same instance re-approved after a reject/reopen cycle), not the negative
    case the design set out to avoid.
    """
    profile = instance.assigned_to
    period_start = period_start_for(instance.due_date)

    settlement = (
        XPTransaction.objects.filter(
            profile=profile,
            source=XPTransaction.Source.PERIOD,
            period_start=period_start,
        )
        .only("denominator")
        .first()
    )
    # Nothing to correct: the period never closed, so the ordinary close-out
    # will pick this completion up with a full recompute.
    if settlement is None:
        return AwardResult(written=False)

    frozen_denominator = settlement.denominator or 0
    if frozen_denominator <= 0:
        # The period was settled as empty and already paid in full. There is no
        # headroom to top up, and a late completion cannot make "nothing
        # assigned" worth more than PERIOD_XP_AWARD.
        return AwardResult(written=False)

    # Recompute the numerator against the FROZEN denominator — never against a
    # fresh one. A backfilled instance must not shrink a closed period's award.
    current = compute_ratio(profile, period_start)
    corrected = PeriodRatio(numerator=current.numerator, denominator=frozen_denominator)
    amount = corrected.award() - awarded_so_far(profile, period_start)
    if amount <= 0:
        return AwardResult(written=False)

    try:
        with transaction.atomic():
            XPTransaction.objects.create(
                profile=profile,
                amount=amount,
                source=XPTransaction.Source.PERIOD_ROLLOVER,
                reference_id=instance.id,
                period_start=period_start,
                numerator=corrected.numerator,
                denominator=frozen_denominator,
                description=(
                    f"Late completion for week of {period_start.isoformat()}: "
                    f"{corrected.numerator}/{frozen_denominator} effort"
                ),
            )
            _credit(profile.id, amount)
    except IntegrityError:
        # uniq_period_rollover_per_instance — this instance already corrected.
        return AwardResult(written=False, deduped=True)

    level_up, new_level = _recompute_level(profile.id)
    return AwardResult(written=True, amount=amount, level_up=level_up, new_level=new_level)


def rollover_candidates(profile, open_period_start: date):
    """Late completions in the immediately-preceding period needing a top-up.

    Bounded to ONE period back — the settled decision. Unbounded rollover means
    past weeks never stabilise and a level-up can fire for a period months gone.

    An instance qualifies only when all three hold:
      1. it now counts toward the numerator,
      2. it has no correction row of its own yet, and
      3. it became eligible AFTER the close-out row was written.

    (3) is what keeps the hourly job cheap. Without it every tick for the rest
    of the week would re-examine every completed instance of the closed period
    and recompute a ratio per profile, only to write nothing — the correction
    arithmetic would come out at 0 because those instances were already counted
    at settle. Correct, but a full week of wasted work per household per hour.
    """
    prev = previous_period_start(open_period_start)
    settlement = (
        XPTransaction.objects.filter(
            profile=profile,
            source=XPTransaction.Source.PERIOD,
            period_start=prev,
        )
        .only("created_at")
        .first()
    )
    if settlement is None:
        return []
    corrected_ids = set(
        XPTransaction.objects.filter(
            profile=profile,
            source=XPTransaction.Source.PERIOD_ROLLOVER,
            period_start=prev,
        ).values_list("reference_id", flat=True)
    )
    candidates = []
    for instance in instances_for_period(profile, prev):
        if instance.status not in NUMERATOR_STATUSES or instance.id in corrected_ids:
            continue
        # When the profile's side was finished. approved_at for an approved
        # instance; completed_at while it waits on a parent.
        finished_at = instance.approved_at or instance.completed_at
        if finished_at is None or finished_at <= settlement.created_at:
            continue
        candidates.append(instance)
    return candidates
