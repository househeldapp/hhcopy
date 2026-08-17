"""Backfill `HouseholdSubscription.current_period_start` / `_end` from Stripe.

Companion to the read fix in `_apply_subscription_state`. Stripe moved both
fields off the Subscription object and onto each subscription item in API
version **2025-03-31.basil**, which predates both the code pin
(`2026-01-28.clover`) and the live webhook endpoint (`2026-04-22.dahlia`).
Every post-basil sync therefore read an absent top-level key and mirrored
NULL. This is pre-existing, not a live-flip regression: 13 of 14 Stripe-backed
rows were NULL, legacy sandbox rows included.

The read fix stops the bleeding but does not self-heal existing rows — they
stay NULL until Stripe happens to send another `customer.subscription.*` event
for that household. This command walks them once and fills the fields in.

Usage:
  uv run python manage.py backfill_subscription_periods --dry-run
  uv run python manage.py backfill_subscription_periods

Safety and idempotency:

* Only rows with at least one of the two fields NULL are considered, and only
  the NULL field is ever written. A populated value is never overwritten —
  the demo/App-Review household's periods are written directly by
  `seed_demo`, not by Stripe, and must survive. (It is doubly protected: it
  also has no `stripe_subscription_id`, so it never enters the queryset.)
* Legacy pre-cutover rows hold test-mode `sub_` ids that do not exist under
  the live key, so Stripe answers 404. Those are counted and reported, not
  raised — they are dead rows and a hard failure would block the live ones
  behind them.
* Writes only these two date fields. Never status, plan, or anything else a
  webhook owns.
* Re-running after a successful pass is a no-op: the rows it fixed no longer
  match the NULL filter.
"""

from __future__ import annotations

import logging
from typing import Any

import stripe
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db.models import Q

from apps.subscriptions.models import HouseholdSubscription
from apps.subscriptions.services import _period_ts, _stripe_key_is_placeholder

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Fill in current_period_start/end for subscriptions that synced under a post-basil Stripe API version."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report what would change without writing anything.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        if _stripe_key_is_placeholder():
            raise CommandError("Stripe is not configured (STRIPE_SECRET_KEY).")

        stripe.api_key = settings.STRIPE_SECRET_KEY
        # Pinned deliberately — see apps/subscriptions/services.py for why. The
        # fix does not need a version bump: the item carries the fields on both
        # sides of the pin.
        stripe.api_version = settings.STRIPE_API_VERSION
        dry_run: bool = options["dry_run"]

        needs_backfill = Q(current_period_start__isnull=True) | Q(current_period_end__isnull=True)
        rows = list(
            HouseholdSubscription.objects.filter(needs_backfill)
            .exclude(stripe_subscription_id="")
            .select_related("household")
        )

        # Reported for completeness so the operator can reconcile the totals
        # against the table without running their own query.
        already_populated = (
            HouseholdSubscription.objects.exclude(stripe_subscription_id="").exclude(needs_backfill).count()
        )
        no_stripe_id = HouseholdSubscription.objects.filter(needs_backfill, stripe_subscription_id="").count()

        updated = 0
        not_found = 0
        no_period_data = 0
        errored = 0

        for sub in rows:
            try:
                stripe_sub = dict(stripe.Subscription.retrieve(sub.stripe_subscription_id))
            except stripe.StripeError as exc:
                if getattr(exc, "http_status", None) == 404:
                    # Test-mode object under the live key — a dead pre-cutover row.
                    self.stdout.write(f"  - {sub.household_id} {sub.stripe_subscription_id}: 404 at Stripe (skipping)")
                    not_found += 1
                else:
                    self.stderr.write(f"  ! {sub.household_id} {sub.stripe_subscription_id}: {exc}")
                    errored += 1
                continue

            items = (stripe_sub.get("items") or {}).get("data") or []
            first_item = items[0] if items else None
            period_start = _period_ts("current_period_start", stripe_sub=stripe_sub, item=first_item)
            period_end = _period_ts("current_period_end", stripe_sub=stripe_sub, item=first_item)

            # Only ever fill a NULL. A populated field stays as stored even if
            # Stripe disagrees — this command repairs gaps, it does not reconcile
            # (that is reconcile_stripe_subscriptions' job).
            fields: list[str] = []
            if sub.current_period_start is None and period_start is not None:
                sub.current_period_start = period_start
                fields.append("current_period_start")
            if sub.current_period_end is None and period_end is not None:
                sub.current_period_end = period_end
                fields.append("current_period_end")

            if not fields:
                self.stdout.write(
                    f"  - {sub.household_id} {sub.stripe_subscription_id}: Stripe carried no period data (skipping)"
                )
                no_period_data += 1
                continue

            self.stdout.write(
                f"  {'would set' if dry_run else 'set'} {sub.household_id} → "
                f"start={sub.current_period_start} end={sub.current_period_end} ({', '.join(fields)})"
            )
            if not dry_run:
                sub.save(update_fields=fields)
            updated += 1

        verb = "would update" if dry_run else "updated"
        self.stdout.write(
            self.style.SUCCESS(
                f"{verb} {updated} subscription(s); {not_found} not found at Stripe (404); "
                f"{no_period_data} with no period data; {errored} errored; "
                f"{already_populated} skipped as already populated; {no_stripe_id} skipped with no Stripe id."
            )
        )
