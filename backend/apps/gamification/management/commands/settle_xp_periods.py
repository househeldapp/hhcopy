"""Settle closed XP periods and apply late-completion rollovers.

Runs HOURLY (Heroku Scheduler). For each household it computes the local time,
derives the household-local week boundary, and settles the week that has just
closed. The per-(profile, period) unique constraint collapses the hourly
re-runs to one award, so a drifted or skipped cron tick self-heals on the next
run instead of dropping a whole week's XP.

That self-healing property is why this is modelled on `send_daily_checkin` and
NOT folded into `sweep_overdue_chores`:

  * `send_daily_checkin`'s docstring records the lesson directly — "a strict
    `== send_hour` gate dropped it entirely" when a tick drifted. A weekly
    boundary is far more sensitive to a dropped tick than a daily one: miss it
    and a child loses a week of levelling with nothing to show why.
  * `sweep_overdue_chores` is one-shot per instance ever, same-day only, and
    deliberately skips the 23:59 sentinel due-time. Its whole shape is
    per-instance nagging; a period award is per-profile-per-period. Folding
    them together would put two unrelated idempotency models in one command.

Rollover: a chore completed after its period closed still triggers the missed
level-up. Bounded to the immediately preceding period — see
`period_award.rollover_candidates`.
"""

from __future__ import annotations

from django.core.management.base import BaseCommand

from apps.gamification.period_award import (
    already_settled,
    apply_rollover,
    period_predates_profile,
    rollover_candidates,
    settle_period,
)
from apps.gamification.period_xp import period_start_for, previous_period_start
from apps.notifications.models import Notification
from apps.notifications.scheduling import household_now, household_zone
from apps.notifications.services import notify
from apps.scheduling.observability import scheduled_job
from apps.users.models import Household


class Command(BaseCommand):
    help = "Settle closed XP periods per household (hourly; household-local week boundary)."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report what would be settled without writing XP.",
        )

    def handle(self, *args, **options) -> None:
        with scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_SETTLE_XP_PERIODS"):
            dry_run: bool = options.get("dry_run", False)
            settled = 0
            rolled = 0
            level_ups = 0

            for household in Household.objects.prefetch_related("profiles"):
                now = household_now(household)
                zone = household_zone(household)
                local_today = now.date()
                open_period = period_start_for(local_today)
                # The week that just closed is the one before the open week.
                # On the first hourly tick after the household-local Monday
                # boundary this is last week; the unique constraint makes every
                # later tick in the same week a no-op.
                closed_period = previous_period_start(open_period)

                for profile in household.profiles.all():
                    if not profile.is_active:
                        continue

                    if dry_run:
                        if not already_settled(profile, closed_period) and not period_predates_profile(
                            profile, closed_period, zone
                        ):
                            self.stdout.write(f"would settle {profile.name} for {closed_period}")
                        continue

                    # 1. Close out the period, if it hasn't been already.
                    #    `zone` lets settle_period skip an EMPTY period that
                    #    closed before this profile existed — otherwise every
                    #    new profile is handed a full award (== one whole level)
                    #    on its first hourly tick. See `period_predates_profile`.
                    result = settle_period(profile, closed_period, zone)
                    if result.written:
                        settled += 1
                        if result.level_up:
                            level_ups += 1
                            self._notify_level_up(profile, result.new_level)

                    # 2. Top up for anything completed late. Runs every tick,
                    #    but rollover_candidates only returns instances that
                    #    became eligible after the close-out row was written,
                    #    so a quiet week costs one query per profile.
                    for instance in rollover_candidates(profile, open_period):
                        correction = apply_rollover(instance)
                        if correction.written:
                            rolled += 1
                            if correction.level_up:
                                level_ups += 1
                                self._notify_level_up(profile, correction.new_level)

            self.stdout.write(
                self.style.SUCCESS(
                    f"XP periods: {settled} settled, {rolled} rollover corrections, {level_ups} level-ups"
                )
            )

    def _notify_level_up(self, profile, new_level: int) -> None:
        """Level-up push, deduped per (profile, level).

        A level is reached once, so the key is the level itself — that also
        makes a re-run after a partial failure safe. The client renders the
        celebration popup from this notification's data payload.
        """
        notify(
            profile,
            type=Notification.Type.LEVEL_UP,
            title="Level Up",
            body=f"You have reached level {new_level}.",
            data={"level": new_level},
            dedupe_key=f"level_up:{profile.id}:{new_level}",
        )
