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
from apps.notifications.services import notify, send_expo_push_bulk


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

    days = (end_date - start_date).days + 1
    targets = [start_date + timedelta(days=day_offset) for day_offset in range(days)]
    active_assignments = [a for a in chore.assignments.all() if a.profile.is_active]

    # PERF #2 (PR-4): set-based generation — one batched select of existing
    # (assignee, day) tuples for this chore's window instead of a `.exists()`
    # per (assignee × day), then a single bulk_create. ChoreInstance.id is a
    # uuid default assigned at construction, so the in-memory rows already carry
    # ids for the notify fan-out below.
    existing: set[tuple] = set(
        ChoreInstance.objects.filter(chore=chore, due_date__in=targets).values_list("assigned_to_id", "due_date")
    )

    skipped = 0
    to_create: list[ChoreInstance] = []
    seen: set[tuple] = set()
    for target in targets:
        if not should_generate_for_date(chore, target):
            continue
        for assignment in active_assignments:
            profile = assignment.profile
            key = (profile.id, target)
            if key in existing or key in seen:
                skipped += 1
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

    # ignore_conflicts: a concurrent generator run (or the nightly cron) racing
    # the same (chore, assignee, day) is skipped at the DB level, not raised —
    # the unique_chore_instance_per_day constraint is the backstop.
    ChoreInstance.objects.bulk_create(to_create, ignore_conflicts=True)

    if notify_assigned:
        # PERF: the old loop pushed per recipient inline — a blocking Expo
        # HTTPS round-trip per assignee INSIDE the create-chore request (and
        # inside this atomic block). Same PERF #6 pattern as
        # request_assignments: create the rows with defer_push=True and ship
        # ONE batched publish_multiple after the transaction commits, so the
        # 201 never waits on Expo and a rollback can't push for rows that
        # never landed.
        pending_pushes: list[Notification] = []
        for instance in to_create:
            if instance.due_date != today:
                continue
            profile = instance.assigned_to
            notification = notify(
                profile,
                type=Notification.Type.CHORE_ASSIGNED,
                title="New Chore Assigned",
                body=(
                    f'You have been assigned to "{chore.name}" and it’s due by {_format_due_time(instance.due_time)}.'
                ),
                data={"chore_instance_id": str(instance.id), "chore_id": str(chore.id)},
                defer_push=True,
            )
            if notification is not None:
                pending_pushes.append(notification)
        if pending_pushes:
            transaction.on_commit(lambda: send_expo_push_bulk(pending_pushes))

    return (len(to_create), skipped)
