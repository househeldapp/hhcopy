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

from datetime import date, time, timedelta

from django.db import transaction

from apps.chores.management.commands.generate_chore_instances import (
    should_generate_for_date,
)
from apps.chores.models import Chore, ChoreInstance
from apps.notifications.models import Notification
from apps.notifications.services import notify


def _format_due_time(due_time: time) -> str:
    """Render a time as Bryson's ``#:## AM/PM`` (e.g. ``5:30 PM``).

    Built by hand rather than ``strftime("%-I:%M %p")`` because the ``%-I``
    no-pad flag is platform-specific (glibc/BSD only).
    """
    hour = due_time.hour % 12 or 12
    meridiem = "AM" if due_time.hour < 12 else "PM"
    return f"{hour}:{due_time.minute:02d} {meridiem}"


@transaction.atomic
def generate_instances_for_chore(
    chore: Chore,
    start_date: date,
    end_date: date,
    *,
    notify_assigned: bool = False,
) -> tuple[int, int]:
    """Generate ChoreInstances for `chore` across [start_date, end_date].

    Idempotent: skips per-assignee duplicates against existing instances.
    Skips dates where `should_generate_for_date` is False (e.g. a weekly
    chore on a non-matching weekday, or a non-recurring chore — the
    predicate returns False for on_request chores so passing them in
    is a safe no-op).

    When ``notify_assigned`` is True, each newly-created instance whose
    ``due_date`` is today fires a CHORE_ASSIGNED ("New Chore Assignment")
    notification to its assignee. This is the event-based, parent-initiated
    path (chore creation/edit) only — the nightly generation cron leaves it
    False so daily auto-generation stays silent (that is Phase 2 scheduler
    territory).

    Returns (created_count, skipped_count).
    """
    today = date.today()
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
            instance = ChoreInstance.objects.create(
                chore=chore,
                assigned_to=profile,
                due_date=target,
                due_time=chore.complete_by_time,
                status=ChoreInstance.Status.INCOMPLETE,
            )
            created += 1
            if notify_assigned and target == today:
                notify(
                    profile,
                    type=Notification.Type.CHORE_ASSIGNED,
                    title="New Chore Assignment",
                    body=(
                        f'{profile.name} - You have been assigned to "{chore.name}" '
                        f"and it’s due by {_format_due_time(instance.due_time)}."
                    ),
                    data={"chore_instance_id": str(instance.id), "chore_id": str(chore.id)},
                )

    return (created, skipped)
