"""Daily Check-In — morning summary of each profile's chores due today.

Runs HOURLY (Heroku Scheduler). For each household it computes the local hour
and sends once the local hour is at-or-past the configured send-hour (default
8am household-local), so every household gets its check-in in its own morning.
The per-profile dedupe key collapses the hourly re-runs to once/profile/day —
so a drifted or skipped cron tick self-heals on the next run instead of
dropping the whole day (a strict `== send_hour` gate dropped it entirely).

Routing: every active profile (parents + kids), each personalised to THEIR
own due-today count — fires even at 0 ("no chores"), per Bryson's copy.
"""

from __future__ import annotations

from django.core.management.base import BaseCommand

from apps.chores.models import ChoreInstance
from apps.notifications.models import Notification
from apps.notifications.scheduling import household_checkin_hour, household_now
from apps.notifications.services import notify
from apps.scheduling.observability import scheduled_job
from apps.users.models import Household

# Statuses that still count as "owed" today (not yet done / under review).
OWED_STATUSES = [ChoreInstance.Status.UPCOMING, ChoreInstance.Status.INCOMPLETE]


class Command(BaseCommand):
    help = "Send the morning Daily Check-In (hourly; fires per household at local send-hour)."

    def handle(self, *args, **options) -> None:
        with scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_DAILY_CHECKIN"):
            sent = 0
            for household in Household.objects.prefetch_related("profiles"):
                # UR #3: per-household send hour (Household.daily_checkin_hour,
                # parent-set, default 8). Resolution moved to
                # `household_checkin_hour` so `sweep_missed_yesterday` fires at
                # the SAME hour by construction rather than by a second copy of
                # this line — see that helper's docstring.
                send_hour = household_checkin_hour(household)
                now = household_now(household)
                # Fire on the first hourly run at-or-after the local send-hour; the
                # per-profile/day dedupe key (below) makes the later runs no-ops, so
                # a missed/late tick at exactly send_hour still delivers that day.
                if now.hour < send_hour:
                    continue
                local_today = now.date()
                active_profiles = [p for p in household.profiles.all() if p.is_active]
                # PERF #4 (PR-4): batch the per-day dedupe lookup into ONE query per
                # household and short-circuit BEFORE the per-profile count(). Without
                # this the hourly re-runs (~16/day from send-hour on) each fire a
                # count() per profile even though notify() dedupes them downstream —
                # pure waste that scales with profiles × hours. The keys we'd mint
                # this run, and which already exist, let us skip delivered profiles
                # without counting their chores.
                keys_by_profile = {p.id: f"daily_checkin:{p.id}:{local_today.isoformat()}" for p in active_profiles}
                already_sent = set(
                    Notification.objects.filter(dedupe_key__in=list(keys_by_profile.values())).values_list(
                        "dedupe_key", flat=True
                    )
                )
                for profile in active_profiles:
                    if keys_by_profile[profile.id] in already_sent:
                        continue
                    count = ChoreInstance.objects.filter(
                        assigned_to=profile,
                        due_date=local_today,
                        status__in=OWED_STATUSES,
                    ).count()
                    if count == 1:
                        body = "You have 1 chore due today."
                    else:
                        number = "no" if count == 0 else str(count)
                        body = f"You have {number} chores due today."
                    result = notify(
                        profile,
                        type=Notification.Type.DAILY_OVERVIEW,
                        title="Daily Check-In",
                        body=body,
                        data={"due_today": count},
                        dedupe_key=keys_by_profile[profile.id],
                    )
                    if result is not None:
                        sent += 1
            self.stdout.write(self.style.SUCCESS(f"Daily Check-In: {sent} notification(s) sent."))
