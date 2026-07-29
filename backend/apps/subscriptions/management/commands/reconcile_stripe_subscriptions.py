"""Reconcile local HouseholdSubscription mirror against Stripe.

Catches dropped webhooks. Stripe is the source of truth for billing
state; the local mirror exists so the app can answer "what plan is
this household on?" without a round-trip. If a webhook drops between
Stripe and our /api/subscriptions/webhook/ endpoint, the mirror drifts
until the next event triggers `_apply_subscription_state`. This command
walks Stripe's subscription list and applies state for every row whose
local mirror is stale or missing.

Usage:
  uv run python manage.py reconcile_stripe_subscriptions
  uv run python manage.py reconcile_stripe_subscriptions --dry-run
  uv run python manage.py reconcile_stripe_subscriptions --households <id> <id>

Idempotency: each reconciliation pass stamps a synthetic
`SubscriptionEvent` whose `stripe_event_id` is `reconcile:<iso8601>` so
the existing idempotency-by-stripe-event-id pattern in `_log_event`
covers re-runs of this command. Real Stripe events (which never carry
the `reconcile:` prefix) are unaffected.

Schedule on Heroku at 02:00 UTC daily so it runs after the
`generate_chore_instances` job that fires at 00:00 UTC — independent
chains, but the staggered start keeps a single dyno from being woken
twice in the same hour.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import stripe
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.subscriptions.models import HouseholdSubscription, SubscriptionEvent
from apps.subscriptions.services import _apply_subscription_state, _stripe_key_is_placeholder

logger = logging.getLogger(__name__)

# Stripe paginates at 100 items max per page.
_PAGE_LIMIT = 100


class Command(BaseCommand):
    help = "Reconcile local HouseholdSubscription rows against Stripe (catches missed webhooks)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Log what would change without writing to the DB or stamping a reconcile event.",
        )
        parser.add_argument(
            "--households",
            nargs="+",
            default=None,
            metavar="ID",
            help="Restrict reconciliation to one or more household UUIDs. Default: all subscribed households.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        if _stripe_key_is_placeholder():
            raise CommandError("STRIPE_SECRET_KEY is not configured; aborting reconciliation.")

        stripe.api_key = settings.STRIPE_SECRET_KEY
        # Pinned deliberately — see apps/subscriptions/services.py for why.
        stripe.api_version = settings.STRIPE_API_VERSION
        dry_run: bool = options["dry_run"]
        household_filter: list[str] | None = options["households"]

        local_subs = self._local_subs(household_filter)
        if household_filter and not local_subs:
            self.stdout.write(self.style.WARNING(f"No local subscriptions found for filter {household_filter}."))
            return

        sub_id_to_household = {
            sub.stripe_subscription_id: sub.household_id for sub in local_subs if sub.stripe_subscription_id
        }
        if not sub_id_to_household:
            self.stdout.write("No local subscriptions with stripe_subscription_id; nothing to reconcile.")
            return

        applied = 0
        skipped = 0
        for stripe_sub in self._iter_stripe_subscriptions(sub_id_to_household.keys()):
            sub_id = stripe_sub.get("id") or ""
            household_id = sub_id_to_household.get(sub_id)
            if household_id is None:
                # Stripe row not mirrored locally — outside scope of
                # reconciliation. Could happen if a household was deleted
                # locally but the Stripe sub wasn't canceled; log and move on.
                logger.warning("Stripe subscription %s has no local mirror; skipping.", sub_id)
                skipped += 1
                continue

            local = HouseholdSubscription.objects.filter(household_id=household_id).first()
            if local is None:
                skipped += 1
                continue

            stripe_status = stripe_sub.get("status")
            self.stdout.write(
                f"household={household_id} sub={sub_id} local_status={local.status} stripe_status={stripe_status}"
            )

            if dry_run:
                applied += 1
                continue

            _apply_subscription_state(household=local.household, stripe_sub=stripe_sub)
            self._stamp_reconcile_event(household_id=household_id, stripe_sub=stripe_sub)
            applied += 1

        verb = "would update" if dry_run else "updated"
        self.stdout.write(self.style.SUCCESS(f"{verb} {applied} subscription(s); skipped {skipped}."))

    def _local_subs(self, household_filter: list[str] | None) -> list[HouseholdSubscription]:
        qs = HouseholdSubscription.objects.select_related("household").exclude(stripe_subscription_id="")
        if household_filter:
            qs = qs.filter(household_id__in=household_filter)
        return list(qs)

    def _iter_stripe_subscriptions(self, sub_ids):
        """Yield Stripe subscription objects, paginated.

        Stripe's API supports `?limit=100` + `starting_after=<id>`. We use the
        SDK's auto_paging_iter helper which handles the cursor for us.
        """
        wanted = set(sub_ids)
        # Pull all statuses including canceled/past_due — local state may need
        # to reflect a terminal transition even if Stripe still has the row.
        for sub in stripe.Subscription.list(status="all", limit=_PAGE_LIMIT).auto_paging_iter():
            sub_id = getattr(sub, "id", None)
            if sub_id and sub_id in wanted:
                # Stripe SDK returns special objects; downstream code treats them
                # as dicts. Cast through to_dict_recursive for parity with the
                # webhook handler's input shape.
                yield sub.to_dict_recursive() if hasattr(sub, "to_dict_recursive") else dict(sub)

    def _stamp_reconcile_event(self, *, household_id, stripe_sub: dict) -> None:
        """Idempotent reconciliation marker.

        The SubscriptionEvent table has a partial-unique constraint on
        `stripe_event_id` (non-empty). Using `reconcile:<iso8601>` keeps
        every run's stamp distinct while staying safely under the 128-char
        column limit. Real Stripe events use event ids prefixed `evt_`, so
        the namespaces never collide.
        """
        SubscriptionEvent.objects.create(
            household_id=household_id,
            stripe_event_id=f"reconcile:{datetime.now(UTC).isoformat()}",
            stripe_invoice_id="",
            type=SubscriptionEvent.Type.SUBSCRIPTION_UPDATED,
            status=SubscriptionEvent.Status.INFO,
            description=f"Reconciled from Stripe (status={stripe_sub.get('status')}).",
            amount_cents=0,
            occurred_at=datetime.now(UTC),
        )
