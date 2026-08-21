"""XP engine — effort-weighted proportional levelling.

XP is a profile's share of the EFFORT assigned to them in a period, not a sum
of per-chore payouts. Complete everything and you get `PERIOD_XP_AWARD`
whatever the mix of effort; complete half the effort and you get half.

The consequence worth stating plainly, because it is the whole point: effort
decides what a chore is worth WITHIN a period, and has no effect on how fast
anyone levels ACROSS periods. A hard week and an easy week both pay one level
at 100%. That is what "levels ~weekly regardless of household volume" means.

Timezone: every boundary here is HOUSEHOLD-LOCAL, matching
`household_now()` and every notification sweep. `date.today()` is
deliberately never used — server-local (UTC on Heroku) would put a
Sunday-night completion in the wrong week for any household west of UTC.

Week starts MONDAY (Python `weekday()`, 0=Mon), matching
`leaderboard_for_household` and `AllowanceConfig.day_of_week`. The chore
evaluator's JS Sunday=0 convention is a separate landmine — do not conflate.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

from django.db.models import QuerySet

from apps.chores.models import Chore, ChoreInstance
from apps.notifications.scheduling import household_now

from .services import XP_PER_LEVEL

# ---------------------------------------------------------------------------
# Tunables. ★ PROPOSED, awaiting Bryson's review of all 91 presets.
# ---------------------------------------------------------------------------
# Deliberately one named constant so retuning is a one-line change.
#
# Only the RATIOS matter — the award is proportional, so no weight choice can
# make anyone level faster. Retuning rebalances which chores are worth doing
# first; it never rebalances progression. That is what makes these safe to
# change later without touching anything else.
#
# 1:2:3 reads as "one High is worth three Lows". Worked example — 1 High +
# 3 Lows (total effort 6): doing only the High = 50%, doing all three Lows
# = 50%. Alternatives considered: 1:2:4 (sharper anti-avoidance, risks feeling
# punitive for a kid who genuinely cannot do the hard chore) and 2:3:4
# (flatter, keeps chore COUNT dominant with effort as a tiebreaker).
EFFORT_WEIGHT: dict[int, int] = {
    Chore.EffortLevel.LOW: 1,
    Chore.EffortLevel.MEDIUM: 2,
    Chore.EffortLevel.HIGH: 3,
}
# Fallback for an out-of-range stored effort_level. A cron sweeps every
# household, so one bad row must not crash the run (same reasoning as
# household_zone's UTC fallback).
DEFAULT_EFFORT_WEIGHT = EFFORT_WEIGHT[Chore.EffortLevel.MEDIUM]

# XP for a period completed in full. Equal to XP_PER_LEVEL so a perfect period
# is exactly one level — the cleanest reading of "levels ~weekly". Any other
# value decouples "period" from "level" and needs its own explanation.
# Aliased from services rather than redefined so the two cannot drift.
PERIOD_XP_AWARD = XP_PER_LEVEL

# Statuses that count as the profile's side being DONE.
# AWAITING_APPROVAL counts: the kid did the work and a parent has not pressed
# approve. In a child-facing app, charging a child for an adult's latency is
# the worst available failure mode.
NUMERATOR_STATUSES = (
    ChoreInstance.Status.APPROVED,
    ChoreInstance.Status.AWAITING_APPROVAL,
)
# Excluded from BOTH sides of the ratio:
#   REJECTED       — counting it would make rejection free.
#   PENDING_REQUEST — an on-request chore a parent has not accepted is not
#                     assigned work yet, so it is not owed.
EXCLUDED_STATUSES = (
    ChoreInstance.Status.REJECTED,
    ChoreInstance.Status.PENDING_REQUEST,
)


# ---------------------------------------------------------------------------
# Period boundaries (household-local)
# ---------------------------------------------------------------------------
def period_start_for(local_day: date) -> date:
    """Monday of the week containing `local_day`."""
    return local_day - timedelta(days=local_day.weekday())


def previous_period_start(period_start: date) -> date:
    """The period immediately before `period_start`."""
    return period_start - timedelta(days=7)


def period_bounds(period_start: date) -> tuple[date, date]:
    """Inclusive [start, end] of the period beginning at `period_start`."""
    return period_start, period_start + timedelta(days=6)


# ---------------------------------------------------------------------------
# The ratio
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class PeriodRatio:
    """Effort-weighted completion for one profile over one closed period."""

    numerator: int
    denominator: int

    @property
    def is_empty(self) -> bool:
        """No effort was assigned in the window."""
        return self.denominator <= 0

    @property
    def fraction(self) -> float:
        return 1.0 if self.is_empty else self.numerator / self.denominator

    def award(self) -> int:
        """XP this ratio is worth.

        An empty denominator awards in FULL, per the settled spec ("a parent or
        kid with no chores assigned that period levels anyway"). That ruling
        also removes what would otherwise be a division-by-zero on any empty
        window for any reason — a child added mid-week, every chore paused, the
        household on holiday.
        """
        if self.is_empty:
            return PERIOD_XP_AWARD
        return round(PERIOD_XP_AWARD * self.numerator / self.denominator)


def weight_for_effort(effort_level: int | None) -> int:
    """Effort weight for a stored `Chore.effort_level`.

    ★ The ONLY place a weight is resolved. Deliberately not mirrored as a SQL
    `Case/When` aggregate, even though that would let the ratio be computed in
    the database: two implementations of one curve is exactly the shape of bug
    #651 (a client triangular level curve silently disagreeing with the
    server's linear one). One Python implementation, one query to feed it.
    """
    if effort_level is None:
        return DEFAULT_EFFORT_WEIGHT
    return EFFORT_WEIGHT.get(effort_level, DEFAULT_EFFORT_WEIGHT)


def weight_for(instance: ChoreInstance) -> int:
    """Effort weight of one instance.

    Read through `instance.chore.effort_level` — effort lives on Chore, not on
    ChoreInstance, so editing a chore's effort mid-period reweights that
    period. That is intended (an effort correction should apply); freezing
    weight per instance would need a new column.
    """
    return weight_for_effort(instance.chore.effort_level)


def instances_for_period(profile, period_start: date) -> QuerySet[ChoreInstance]:
    """Full instances counting toward `profile`'s ratio for the period.

    Scoped by `due_date` in the household-local window. `ChoreAssignment` has
    no period dimension (it is a persistent chore-profile link with
    rotation_order/times_assigned), so instances are the only period-shaped
    fact available.

    Use `compute_ratio` when only the ratio is needed — this hydrates whole
    model instances and is for callers that need the rows themselves
    (rollover candidate selection).
    """
    start, end = period_bounds(period_start)
    return (
        ChoreInstance.objects.filter(
            assigned_to=profile,
            due_date__gte=start,
            due_date__lte=end,
        )
        .exclude(status__in=EXCLUDED_STATUSES)
        .select_related("chore")
    )


def compute_ratio(profile, period_start: date) -> PeriodRatio:
    """Effort-weighted ratio for `profile` over the period at `period_start`.

    One narrow query — `values_list` of (status, effort_level) only, no model
    hydration and no `select_related` of whole Chore rows. This runs per
    profile on every ProfileSerializer read (see `period_progress`), so it is
    kept as lean as the aggregate it replaces without duplicating the weight
    table into SQL.
    """
    start, end = period_bounds(period_start)
    rows = (
        ChoreInstance.objects.filter(
            assigned_to=profile,
            due_date__gte=start,
            due_date__lte=end,
        )
        .exclude(status__in=EXCLUDED_STATUSES)
        .values_list("status", "chore__effort_level")
    )
    numerator = 0
    denominator = 0
    for status, effort_level in rows:
        w = weight_for_effort(effort_level)
        denominator += w
        if status in NUMERATOR_STATUSES:
            numerator += w
    return PeriodRatio(numerator=numerator, denominator=denominator)


def period_progress_for(profile) -> dict:
    """In-period progress for the OPEN period — the live feedback value.

    Household-local, so it rolls over at the household's midnight rather than
    the server's. Returns raw numerator/denominator (not a float) so the client
    can render "3 of 7" and never has to reverse a rounded ratio.
    """
    local_today = household_now(profile.household).date()
    period_start = period_start_for(local_today)
    ratio = compute_ratio(profile, period_start)
    return {
        "numerator": ratio.numerator,
        "denominator": ratio.denominator,
        "period_start": period_start.isoformat(),
    }
