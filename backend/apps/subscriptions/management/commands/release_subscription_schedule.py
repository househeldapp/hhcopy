"""Release a Stripe SubscriptionSchedule and clear its local mirror.

Cleanup for a schedule that should not be attached to a subscription — in
practice, an orphan left behind when the annual→monthly downgrade committed its
`SubscriptionSchedule.create` and then failed the follow-up `modify` that adds
the monthly phase (docs/sweeps/DOWNGRADE_500_DIAGNOSIS.md). The result is a
live, single-phase schedule that mirrors the subscription's existing term: it
changes no billing, but the local mirror never recorded it, so the in-app
"Keep Annual" action cannot clear it.

`release` detaches the schedule and drops its remaining phases while leaving the
subscription itself untouched — same price, same renewal date. It is NOT a
cancellation: releasing does not touch the subscription's status or period.

Read-only unless `--commit` is passed. The default prints what it would do and
exits, because this reaches into live billing objects.

Usage:
  # inspect only (no writes anywhere)
  uv run python manage.py release_subscription_schedule --schedule-id sub_sched_XXX

  # actually release
  uv run python manage.py release_subscription_schedule --schedule-id sub_sched_XXX --commit

Deliberately takes an explicit id rather than scanning for orphans: releasing a
schedule that a household legitimately parked would silently cancel their
pending plan change, so the operator names the target.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import stripe
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.subscriptions.models import HouseholdSubscription, SubscriptionEvent
from apps.subscriptions.services import _log_event, _stripe_key_is_placeholder

logger = logging.getLogger(__name__)

# Statuses where a release is still meaningful. `released` and `canceled` are
# already terminal; `completed` means Stripe ran the phases out and let go.
_RELEASABLE = {"not_started", "active"}


class Command(BaseCommand):
    help = "Release a Stripe SubscriptionSchedule (detach it from its subscription) and clear the local mirror."

    def add_arguments(self, parser):
        parser.add_argument(
            "--schedule-id",
            required=True,
            metavar="SCHED_ID",
            help="The Stripe subscription schedule id to release, e.g. sub_sched_XXX.",
        )
        parser.add_argument(
            "--commit",
            action="store_true",
            help="Actually release. Without this the command only reports what it would do.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        if _stripe_key_is_placeholder():
            raise CommandError("STRIPE_SECRET_KEY is not configured; aborting.")

        stripe.api_key = settings.STRIPE_SECRET_KEY
        # Pinned deliberately — see apps/subscriptions/services.py for why.
        stripe.api_version = settings.STRIPE_API_VERSION

        schedule_id: str = options["schedule_id"]
        commit: bool = options["commit"]

        try:
            schedule = dict(stripe.SubscriptionSchedule.retrieve(schedule_id))
        except stripe.StripeError as e:
            raise CommandError(f"Could not retrieve {schedule_id}: {e}") from e

        status = schedule.get("status") or "unknown"
        subscription_id = schedule.get("subscription") or ""
        phases = schedule.get("phases") or []

        self.stdout.write(f"schedule      {schedule_id}")
        self.stdout.write(f"status        {status}")
        self.stdout.write(f"subscription  {subscription_id or '(detached)'}")
        self.stdout.write(f"end_behavior  {schedule.get('end_behavior') or '-'}")
        self.stdout.write(f"phases        {len(phases)}")
        for i, phase in enumerate(phases):
            prices = ", ".join(str(item.get("price")) for item in (phase.get("items") or []))
            self.stdout.write(
                f"  phase {i}: start={phase.get('start_date')} end={phase.get('end_date')} price(s)={prices}"
            )

        if status not in _RELEASABLE:
            self.stdout.write(
                self.style.WARNING(f"Status is '{status}', which is already terminal — nothing to release.")
            )
            return

        local_sub = HouseholdSubscription.objects.filter(stripe_schedule_id=schedule_id).first()
        if local_sub is None:
            self.stdout.write(
                "local mirror  no HouseholdSubscription references this schedule "
                "(consistent with an orphan from a failed downgrade)"
            )
        else:
            self.stdout.write(
                f"local mirror  household={local_sub.household_id} "
                f"pending_plan={local_sub.pending_plan_id} "
                f"effective_at={local_sub.pending_plan_effective_at}"
            )
            self.stdout.write(
                self.style.WARNING(
                    "This schedule IS recorded locally, so it looks like a plan change the household "
                    "actually asked for. Releasing it cancels that pending change. Confirm before --commit."
                )
            )

        if not commit:
            self.stdout.write(self.style.WARNING("\nDry run — nothing was released. Re-run with --commit to apply."))
            return

        try:
            stripe.SubscriptionSchedule.release(schedule_id)
        except stripe.StripeError as e:
            raise CommandError(f"Release failed for {schedule_id}: {e}") from e

        logger.info("Released subscription schedule %s (subscription=%s)", schedule_id, subscription_id)
        self.stdout.write(self.style.SUCCESS(f"Released {schedule_id}."))

        if local_sub is not None:
            local_sub.stripe_schedule_id = ""
            local_sub.pending_plan = None
            local_sub.pending_plan_effective_at = None
            local_sub.save(update_fields=["stripe_schedule_id", "pending_plan", "pending_plan_effective_at"])
            _log_event(
                household=local_sub.household,
                type=SubscriptionEvent.Type.SUBSCRIPTION_UPDATED,
                status=SubscriptionEvent.Status.INFO,
                description="Scheduled plan change released by operator cleanup.",
                amount_cents=0,
                occurred_at=datetime.now(UTC),
            )
            self.stdout.write(self.style.SUCCESS("Cleared the local pending-plan mirror."))
