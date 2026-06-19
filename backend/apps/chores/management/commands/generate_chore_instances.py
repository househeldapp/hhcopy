"""Generate ChoreInstances for recurring chores due on a given date.

Designed to run daily (cron / scheduled task). Default runs for today.
Safe to re-run — it checks for existing instances per (chore, profile, date)
and skips duplicates.

Usage:
  uv run python manage.py generate_chore_instances                # today
  uv run python manage.py generate_chore_instances --date 2026-04-17
  uv run python manage.py generate_chore_instances --days 7      # today+6 days
"""

from __future__ import annotations

from datetime import date, datetime, timedelta

from django.core.management.base import BaseCommand

from apps.chores.models import Chore, ChoreInstance
from apps.scheduling.observability import scheduled_job
from apps.scheduling.recurrence import js_weekday, matches_custom_rules, matches_monthly_days

# recurrence_days use the JS getDay() convention (Sun=0 … Sat=6) — the mobile
# pickers store Sun-first indices. Compare via js_weekday(), NOT Python's
# date.weekday() (Mon=0), or every weekday rule fires one day late.


def should_generate_for_date(chore: Chore, target: date) -> bool:
    """Determine if a recurring chore should have an instance on target date.

    Honours `recurrence_interval` on WEEKLY and MONTHLY patterns:
      - WEEKLY + interval=2: every other week (replaces former BI_WEEKLY)
      - WEEKLY + interval=N: every N weeks
      - MONTHLY + interval=N: every N months on the configured monthly_days
    Anchored on the chore's created_at.date() — a chore created mid-cycle
    still fires its first occurrence on the matching weekday/day, then
    skips intervals from there.

    Also short-circuits on `never_recur` (δ-3 #11) and on `start_date`
    being in the future relative to the target.
    """
    if chore.schedule_type != Chore.ScheduleType.RECURRING:
        return False
    if chore.never_recur:
        return False
    if chore.start_date and target < chore.start_date:
        return False
    pattern = chore.recurrence_pattern
    if pattern == Chore.RecurrencePattern.DAILY:
        return True
    if pattern == Chore.RecurrencePattern.WEEKLY:
        days = chore.recurrence_days or []
        if js_weekday(target) not in days:
            return False
        interval = max(1, chore.recurrence_interval or 1)
        if interval == 1:
            return True
        # Every N weeks from chore creation — same logic as old BI_WEEKLY
        # generalised to arbitrary interval.
        anchor = chore.created_at.date()
        weeks_since = (target - anchor).days // 7
        return weeks_since % interval == 0
    if pattern == Chore.RecurrencePattern.MONTHLY:
        if not matches_monthly_days(target, chore.monthly_days):
            return False
        interval = max(1, chore.recurrence_interval or 1)
        if interval == 1:
            return True
        # Every N months from chore creation.
        anchor = chore.created_at.date()
        months_since = (target.year - anchor.year) * 12 + (target.month - anchor.month)
        return months_since % interval == 0
    if pattern == Chore.RecurrencePattern.CUSTOM:
        return matches_custom_rules(target, chore.monthly_rules)
    return False


class Command(BaseCommand):
    help = "Generate ChoreInstances for recurring chores."

    def add_arguments(self, parser) -> None:
        parser.add_argument("--date", help="Target YYYY-MM-DD (default: today).")
        parser.add_argument(
            "--days",
            type=int,
            default=1,
            help="How many consecutive days to generate starting at --date (default 1).",
        )

    # DATA_INTEGRITY #8: NOT @transaction.atomic over the whole batch. A single
    # batch-wide transaction meant an overlapping Scheduler run (the 00:00 UTC
    # double-fire) hit unique_chore_instance_per_day on one .create() and rolled
    # back the ENTIRE night for every household. Each instance is now created
    # independently via get_or_create (autocommit) so a per-row race resolves to
    # "already exists" without aborting anyone else's instances.
    def handle(self, *args, **options) -> None:
        with scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_GENERATE_INSTANCES"):
            start_date: date = (
                datetime.strptime(options["date"], "%Y-%m-%d").date() if options.get("date") else date.today()
            )
            days: int = max(1, int(options["days"]))

            targets = [start_date + timedelta(days=day_offset) for day_offset in range(days)]
            chores = list(
                Chore.objects.filter(
                    is_active=True,
                    schedule_type=Chore.ScheduleType.RECURRING,
                ).prefetch_related("assignments__profile")
            )

            # PERF #2 (PR-4): set-based generation. Pre-fetch every existing
            # (chore, assignee, day) tuple for the window in ONE query, then
            # build the missing instances in memory and bulk_create them — instead
            # of a get_or_create round-trip per (chore × assignee × day).
            existing: set[tuple] = set(
                ChoreInstance.objects.filter(chore__in=chores, due_date__in=targets).values_list(
                    "chore_id", "assigned_to_id", "due_date"
                )
            )

            skipped_count = 0
            to_create: list[ChoreInstance] = []
            seen: set[tuple] = set()
            for target in targets:
                for chore in chores:
                    if not should_generate_for_date(chore, target):
                        continue
                    for assignment in chore.assignments.all():
                        profile = assignment.profile
                        if not profile.is_active:
                            continue
                        key = (chore.id, profile.id, target)
                        # Already on disk, or already queued this batch → skip.
                        if key in existing or key in seen:
                            skipped_count += 1
                            continue
                        seen.add(key)
                        to_create.append(
                            ChoreInstance(
                                chore=chore,
                                assigned_to=profile,
                                due_date=target,
                                due_time=chore.complete_by_time,
                                status=ChoreInstance.Status.INCOMPLETE,
                            )
                        )

            # Idempotency via the DB unique constraint, not a check-then-act:
            # ignore_conflicts lets an overlapping Scheduler run's concurrent
            # inserts be skipped at the DB level instead of raising IntegrityError.
            # bulk_create is a single statement (not a batch-wide transaction), so a
            # per-row race never rolls back the rest — preserving DATA_INTEGRITY #8.
            ChoreInstance.objects.bulk_create(to_create, ignore_conflicts=True)
            created_count = len(to_create)

            self.stdout.write(
                self.style.SUCCESS(f"Generated {created_count} new instance(s), skipped {skipped_count} existing.")
            )
