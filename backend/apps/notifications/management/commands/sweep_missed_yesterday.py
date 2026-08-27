"""Missed Yesterday — the morning overdue notice for no-deadline (23:59) chores.

Runs HOURLY (Heroku Scheduler). The companion to `sweep_overdue_chores`: that
one handles chores with an EXPLICIT complete-by time and fires same-day, the
moment the time passes. This one handles chores left at the default
`due_time == 23:59`, which can only be judged once the local day has ended.

Why it is a separate mechanism rather than a filter change to that sweep
(OVERDUE_SENTINEL_RECON §2 — worth keeping, because the obvious "fix" is a
silent no-op):

  * A 23:59 chore is overdue on the NEXT local day, and that sweep is
    same-day-only (`due_date=local_today`).
  * Its `due_time__lt=local_time` gate would need a local wall-clock past
    23:59:00. Heroku Scheduler fires at the top of the hour, so `local_time` is
    always `HH:00:xx`, and every timezone in the client's curated picker is a
    whole- or half-hour offset. The condition is unreachable in production —
    deleting the `.exclude()` line over there delivers NOTHING.
  * Even if it did fire at the boundary, that boundary is 00:00 local. Nothing
    in `notify()` suppresses by hour, so it would push at midnight to a
    household with children.

So the notice fires the following MORNING instead, at the household's local
check-in hour (`household_checkin_hour`) — Bryson approved it as "a second
notification at the daily check-in time".

Gate is `>=`, never `==`: this pass is one-shot per instance ever AND
yesterday-only, so a dropped or drifted tick at exactly the send hour would eat
that day's misses permanently, with no later run able to recover them. The `>=`
gate plus per-instance dedupe lets any later tick the same day deliver instead.
(`send_daily_checkin`'s docstring records the same lesson from the other
direction — a strict `== send_hour` gate "dropped it entirely".)

★ Dedupe keys are SHARED with `sweep_overdue_chores` (`chore_overdue:{id}`), so
one chore can never be notified by both. The two filters are disjoint on
`due_time` today, but a parent editing a chore's complete-by time between the
two runs would otherwise re-notify an instance already reported — the shared key
namespace is what makes that impossible rather than merely unlikely.

Backlog: yesterday-only is also the cutoff. At build time prod held 1,851 owed
sentinel instances with a past due date (oldest 2026-05-19), against ~38/day
current. A morning pass structurally cannot see them, so no deploy-date
constant is needed to keep launch day quiet.
"""

from __future__ import annotations

from datetime import time, timedelta

from django.core.management.base import BaseCommand

from apps.chores.models import ChoreInstance
from apps.notifications.models import Notification
from apps.notifications.scheduling import household_checkin_hour, household_now
from apps.notifications.services import notify
from apps.scheduling.observability import scheduled_job
from apps.users.models import Household

OWED_STATUSES = [ChoreInstance.Status.UPCOMING, ChoreInstance.Status.INCOMPLETE]
# The default complete-by time = "no deadline set" = "sometime that day". This
# command owns exactly this value; `sweep_overdue_chores` owns every other.
SENTINEL_DUE_TIME = time(23, 59)


def _overdue_key(instance_id) -> str:
    """The SAME key `sweep_overdue_chores` mints. Do not fork this."""
    return f"chore_overdue:{instance_id}"


class Command(BaseCommand):
    help = "Notify assignees of no-deadline (23:59) chores missed yesterday (hourly; fires at the local check-in hour)."

    def handle(self, *args, **options) -> None:
        with scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_SWEEP_MISSED_YESTERDAY"):
            sent = 0
            for household in Household.objects.all():
                send_hour = household_checkin_hour(household)
                now = household_now(household)
                # Morning gate. See the `>=` note in the module docstring.
                if now.hour < send_hour:
                    continue
                yesterday = now.date() - timedelta(days=1)
                missed = (
                    ChoreInstance.objects.filter(
                        chore__household=household,
                        due_date=yesterday,
                        due_time=SENTINEL_DUE_TIME,
                        status__in=OWED_STATUSES,
                    )
                    .select_related("chore", "assigned_to")
                    # Every row here shares one due_time, so the existing
                    # sweep's "earliest missed first" ordering carries no
                    # information. Order by chore name for a stable, explicable
                    # pick of the instance that gets named in the 1-chore copy
                    # and owns the visible row's dedupe key.
                    .order_by("chore__name", "id")
                )
                by_profile: dict = {}
                for inst in missed:
                    by_profile.setdefault(inst.assigned_to, []).append(inst)

                # One query per household for the one-shot check (same batching
                # as sweep_overdue_chores — a per-instance .exists() is the N+1
                # that PERF #4 removed there). dedupe_key is unique per
                # (profile, key), so the keys alone identify already-notified
                # instances — including any claimed by the same-day sweep.
                already_notified = set(
                    Notification.objects.filter(dedupe_key__in=[_overdue_key(i.id) for i in missed]).values_list(
                        "dedupe_key", flat=True
                    )
                )

                for profile, instances in by_profile.items():
                    newly = [i for i in instances if _overdue_key(i.id) not in already_notified]
                    if not newly:
                        continue
                    representative = newly[0]
                    if len(newly) == 1:
                        body = f'"{representative.chore.name}" was due yesterday and is now overdue.'
                    else:
                        body = f"{len(newly)} chores were due yesterday and are now overdue."
                    result = notify(
                        profile,
                        type=Notification.Type.CHORE_OVERDUE,
                        title="Missed Deadline",
                        body=body,
                        data={"chore_instance_ids": [str(i.id) for i in newly], "count": len(newly)},
                        dedupe_key=_overdue_key(representative.id),
                    )
                    if result is None:
                        # ★ Deliberate divergence from sweep_overdue_chores.
                        # notify() returns None either because the recipient has
                        # notifications off, or because the push failed and it
                        # dropped the deduped row so the next run can retry. In
                        # the retry case, writing the markers anyway would strand
                        # the rest of the group: they'd be marked one-shot with
                        # no visible notification ever sent, and the next tick
                        # would report only the representative. Writing nothing
                        # keeps the group intact for the retry. (The same latent
                        # issue exists in the same-day sweep — flagged, not
                        # changed here; it needs its own test surface.)
                        continue
                    sent += 1
                    # Silent one-shot markers for the rest of a grouped batch so
                    # they don't re-fire on the next hourly tick (pre-read; the
                    # push already went out for the group).
                    for inst in newly[1:]:
                        Notification.objects.get_or_create(
                            profile=profile,
                            dedupe_key=_overdue_key(inst.id),
                            defaults={
                                "type": Notification.Type.CHORE_OVERDUE,
                                "title": "Missed Deadline",
                                "body": body,
                                "data": {"grouped_with": str(representative.id)},
                                "is_read": True,
                            },
                        )
            self.stdout.write(self.style.SUCCESS(f"Missed-yesterday sweep: {sent} notification(s) sent."))
