"""Chore-domain services.

Standalone functions wrapping multi-step domain operations that need to be
called from more than one entry point (views, management commands, signals).

The recurring-instance predicate `should_generate_for_date` is intentionally
imported from the management command module — that module remains the
single source of truth for "should this chore fire on this day?".
This service exposes a per-chore range loop used at chore-creation time.
The cron-batch loop in the management command's handle() is unchanged.
"""

from __future__ import annotations

from datetime import date, timedelta

from django.db import transaction

from apps.chores.management.commands.generate_chore_instances import (
    should_generate_for_date,
)
from apps.chores.models import Chore, ChoreInstance


@transaction.atomic
def generate_instances_for_chore(
    chore: Chore,
    start_date: date,
    end_date: date,
) -> tuple[int, int]:
    """Generate ChoreInstances for `chore` across [start_date, end_date].

    Idempotent: skips per-assignee duplicates against existing instances.
    Skips dates where `should_generate_for_date` is False (e.g. a weekly
    chore on a non-matching weekday, or a non-recurring chore — the
    predicate returns False for on_request chores so passing them in
    is a safe no-op).

    Returns (created_count, skipped_count).
    """
    if start_date > end_date:
        return (0, 0)

    created = 0
    skipped = 0

    days = (end_date - start_date).days + 1
    for day_offset in range(days):
        target = start_date + timedelta(days=day_offset)
        if not should_generate_for_date(chore, target):
            continue

        for assignment in chore.assignments.all():
            profile = assignment.profile
            if not profile.is_active:
                continue
            exists = ChoreInstance.objects.filter(chore=chore, assigned_to=profile, due_date=target).exists()
            if exists:
                skipped += 1
                continue
            ChoreInstance.objects.create(
                chore=chore,
                assigned_to=profile,
                due_date=target,
                due_time=chore.complete_by_time,
                status=ChoreInstance.Status.INCOMPLETE,
            )
            created += 1

    return (created, skipped)
