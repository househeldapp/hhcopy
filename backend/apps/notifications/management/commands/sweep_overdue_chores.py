"""Chore Overdue — notify an assignee when their chore passed its deadline.

Runs HOURLY (Heroku Scheduler). For each household, in household-local time,
finds instances whose complete-by time passed TODAY and are still owed, then
sends the assignee one Chore-Deadline-Missed notification (1 / many split).

One-shot per instance ever (dedupe key `chore_overdue:{instance_id}`), so an
overdue chore is never re-nagged. When several of one kid's chores cross in the
same sweep they're grouped into one "many" message; the non-representative
instances get a silent (pre-read) marker so the group doesn't re-fire next hour.

Sentinel rule (locked): chores left at the default `due_time == 23:59` have no
real deadline and are excluded — Overdue only fires for an explicit daytime
complete-by time. This also sidesteps the midnight-rollover edge and any
launch-backlog burst (same-day-only + one-shot).
"""

from __future__ import annotations

from datetime import time

from django.core.management.base import BaseCommand

from apps.chores.models import ChoreInstance
from apps.notifications.models import Notification
from apps.notifications.scheduling import format_due_time, household_now
from apps.notifications.services import notify
from apps.scheduling.observability import scheduled_job
from apps.users.models import Household

OWED_STATUSES = [ChoreInstance.Status.UPCOMING, ChoreInstance.Status.INCOMPLETE]
# Default complete-by time = "no real deadline" → never fire Overdue.
SENTINEL_DUE_TIME = time(23, 59)


def _overdue_key(instance_id) -> str:
    return f"chore_overdue:{instance_id}"


class Command(BaseCommand):
    help = "Notify assignees of chores past their complete-by time today (hourly; one-shot per instance)."

    def handle(self, *args, **options) -> None:
        with scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_SWEEP_OVERDUE"):
            sent = 0
            for household in Household.objects.all():
                now = household_now(household)
                local_today = now.date()
                local_time = now.time()
                overdue = (
                    ChoreInstance.objects.filter(
                        chore__household=household,
                        due_date=local_today,
                        due_time__lt=local_time,
                        status__in=OWED_STATUSES,
                    )
                    .exclude(due_time=SENTINEL_DUE_TIME)
                    .select_related("chore", "assigned_to")
                    .order_by("due_time")
                )
                by_profile: dict = {}
                for inst in overdue:
                    by_profile.setdefault(inst.assigned_to, []).append(inst)

                # PERF #4 (PR-4): batch the one-shot dedupe check into ONE query per
                # household instead of a `.exists()` per overdue instance (the N+1).
                # dedupe_key is unique per (profile, key), so the keys alone identify
                # already-notified instances across the whole sweep.
                already_notified = set(
                    Notification.objects.filter(dedupe_key__in=[_overdue_key(i.id) for i in overdue]).values_list(
                        "dedupe_key", flat=True
                    )
                )

                for profile, instances in by_profile.items():
                    # One-shot: drop instances already notified in a prior sweep.
                    newly = [i for i in instances if _overdue_key(i.id) not in already_notified]
                    if not newly:
                        continue
                    newly.sort(key=lambda i: i.due_time)  # earliest missed time first
                    earliest = newly[0]
                    time_str = format_due_time(earliest.due_time)
                    if len(newly) == 1:
                        body = (
                            f'{profile.name} - "{earliest.chore.name}" was due today at {time_str} and is now overdue.'
                        )
                    else:
                        body = f"{profile.name} - {len(newly)} chores were due today at {time_str} and are now overdue."
                    result = notify(
                        profile,
                        type=Notification.Type.CHORE_OVERDUE,
                        title="Chore Deadline Missed",
                        body=body,
                        data={"chore_instance_ids": [str(i.id) for i in newly], "count": len(newly)},
                        dedupe_key=_overdue_key(earliest.id),
                    )
                    if result is not None:
                        sent += 1
                    # Silent one-shot markers for the rest of a grouped batch so they
                    # don't re-fire next hour (pre-read; the push already went out).
                    for inst in newly[1:]:
                        Notification.objects.get_or_create(
                            profile=profile,
                            dedupe_key=_overdue_key(inst.id),
                            defaults={
                                "type": Notification.Type.CHORE_OVERDUE,
                                "title": "Chore Deadline Missed",
                                "body": body,
                                "data": {"grouped_with": str(earliest.id)},
                                "is_read": True,
                            },
                        )
            self.stdout.write(self.style.SUCCESS(f"Overdue sweep: {sent} notification(s) sent."))
