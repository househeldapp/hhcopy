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
from django.db import transaction

from apps.chores.models import Chore, ChoreInstance


# Python weekday(): Monday=0 ... Sunday=6 — matches mobile's recurrence_days convention


def _ordinal_of_weekday(target: date) -> int:
    """Returns 1..5 — e.g. 2 for the 2nd Tuesday of the month."""
    return ((target.day - 1) // 7) + 1


def should_generate_for_date(chore: Chore, target: date) -> bool:
    """Determine if a recurring chore should have an instance on target date."""
    if chore.schedule_type != Chore.ScheduleType.RECURRING:
        return False
    pattern = chore.recurrence_pattern
    if pattern == Chore.RecurrencePattern.DAILY:
        return True
    if pattern == Chore.RecurrencePattern.WEEKLY:
        days = chore.recurrence_days or []
        return target.weekday() in days
    if pattern == Chore.RecurrencePattern.BI_WEEKLY:
        days = chore.recurrence_days or []
        if target.weekday() not in days:
            return False
        # Anchor on Chore.created_at date; every-other-week.
        anchor = chore.created_at.date()
        days_since = (target - anchor).days
        return (days_since // 7) % 2 == 0
    if pattern == Chore.RecurrencePattern.MONTHLY:
        days_of_month = chore.monthly_days or []
        return target.day in days_of_month
    if pattern == Chore.RecurrencePattern.CUSTOM:
        # monthly_rules: [{ordinal: 1..4, dayOfWeek: 0..6}] — e.g. first Monday
        rules = chore.monthly_rules or []
        for rule in rules:
            ordinal = rule.get("ordinal")
            dow = rule.get("dayOfWeek")
            if dow is None or ordinal is None:
                continue
            if target.weekday() == dow and _ordinal_of_weekday(target) == ordinal:
                return True
        return False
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

    @transaction.atomic
    def handle(self, *args, **options) -> None:
        start_date: date = (
            datetime.strptime(options["date"], "%Y-%m-%d").date()
            if options.get("date")
            else date.today()
        )
        days: int = max(1, int(options["days"]))

        created_count = 0
        skipped_count = 0

        for day_offset in range(days):
            target = start_date + timedelta(days=day_offset)

            for chore in Chore.objects.filter(
                is_active=True,
                schedule_type=Chore.ScheduleType.RECURRING,
            ).prefetch_related("assignments__profile"):
                if not should_generate_for_date(chore, target):
                    continue

                for assignment in chore.assignments.all():
                    profile = assignment.profile
                    if not profile.is_active:
                        continue
                    # Idempotency: skip if an instance already exists.
                    exists = ChoreInstance.objects.filter(
                        chore=chore, assigned_to=profile, due_date=target
                    ).exists()
                    if exists:
                        skipped_count += 1
                        continue
                    ChoreInstance.objects.create(
                        chore=chore,
                        assigned_to=profile,
                        due_date=target,
                        due_time=chore.complete_by_time,
                        status=ChoreInstance.Status.INCOMPLETE,
                    )
                    created_count += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Generated {created_count} new instance(s), skipped {skipped_count} existing."
            )
        )
