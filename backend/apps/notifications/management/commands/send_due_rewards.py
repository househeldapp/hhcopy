"""Reward Due — remind the redeemer when a scheduled reward's time arrives.

Runs HOURLY (Heroku Scheduler). A "scheduled" reward is an APPROVED redemption
with a scheduled_date set and delivered_at still null. When its scheduled
moment (date + time, or midnight if no time) has passed in household-local
time, the redeemer gets one Reward-Due notification.

Reminder ONLY — it never fulfils the redemption or moves points; Mark-Delivered
stays the manual parent action. Once per redemption (dedupe `redemption:{id}:due`).
"""

from __future__ import annotations

from datetime import time

from django.core.management.base import BaseCommand

from apps.notifications.models import Notification
from apps.notifications.scheduling import household_now
from apps.notifications.services import notify
from apps.rewards.models import Redemption
from apps.scheduling.observability import scheduled_job
from apps.users.models import Household


class Command(BaseCommand):
    help = "Notify redeemers when a scheduled reward's date/time has arrived (hourly; once per redemption)."

    def handle(self, *args, **options) -> None:
        with scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_DUE_REWARDS"):
            sent = 0
            for household in Household.objects.all():
                now = household_now(household)
                local_today = now.date()
                local_time = now.time()
                due = Redemption.objects.filter(
                    reward__household=household,
                    status=Redemption.Status.APPROVED,
                    scheduled_date__isnull=False,
                    delivered_at__isnull=True,
                ).select_related("reward", "profile")
                for redemption in due:
                    sched_date = redemption.scheduled_date
                    if sched_date is None:  # guarded by the queryset filter; narrows for type-checkers
                        continue
                    sched_time = redemption.scheduled_time or time(0, 0)
                    reached = sched_date < local_today or (sched_date == local_today and sched_time <= local_time)
                    if not reached:
                        continue
                    result = notify(
                        redemption.profile,
                        type=Notification.Type.REWARD_DUE,
                        title="Reward Due",
                        body=f'{redemption.profile.name} - "{redemption.reward.name}" is scheduled for now.',
                        data={"redemption_id": str(redemption.id), "reward_id": str(redemption.reward.id)},
                        dedupe_key=f"redemption:{redemption.id}:due",
                    )
                    if result is not None:
                        sent += 1
            self.stdout.write(self.style.SUCCESS(f"Reward Due: {sent} notification(s) sent."))
