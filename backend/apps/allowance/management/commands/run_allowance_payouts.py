"""Pay scheduled allowances for households with auto-payout on (sweep D-2).

Heroku Scheduler: **hourly** (Basic — prod allows only Basic dynos), like the other household-local
jobs. Hourly so each household is paid soon after its own local midnight;
every run is idempotent, so the extra ticks cost nothing and a missed tick
is caught up by the next one.

    python manage.py run_allowance_payouts

The last-run record is the newest ``AllowancePayoutRun`` row; the optional
``HEALTHCHECK_URL_ALLOWANCE_PAYOUTS`` heartbeat is pinged on success.
"""

from __future__ import annotations

import sentry_sdk
from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.allowance.models import AllowanceConfig, AllowancePayoutRun
from apps.allowance.services import pay_scheduled_allowance
from apps.notifications.scheduling import household_now
from apps.scheduling.observability import scheduled_job


class Command(BaseCommand):
    help = "Record and credit scheduled allowance payouts for auto-payout households."

    def handle(self, *args, **options) -> None:
        with scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_ALLOWANCE_PAYOUTS"):
            started = timezone.now()
            configs = (
                AllowanceConfig.objects.filter(auto_payout=True, auto_payout_since__isnull=False)
                .exclude(period=AllowanceConfig.Period.DISABLED)
                .select_related("household")
            )
            checked = created = failed = 0
            for config in configs:
                checked += 1
                try:
                    today = household_now(config.household).date()
                    created += pay_scheduled_allowance(config, today, now=timezone.now())
                except Exception as exc:
                    # One household's failure must not stop everyone else's
                    # allowance. Reported here; the run still exits non-zero.
                    failed += 1
                    sentry_sdk.capture_exception(exc)
            AllowancePayoutRun.objects.create(
                started_at=started,
                finished_at=timezone.now(),
                households_checked=checked,
                payments_created=created,
                households_failed=failed,
            )
            self.stdout.write(f"run_allowance_payouts: {checked} households, {created} payments, {failed} failed")
            if failed:
                raise RuntimeError(f"run_allowance_payouts: {failed} household(s) failed")
