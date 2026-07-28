"""Backfill `HouseholdSubscription.billing_interval` from live Stripe prices.

ANNUAL_DOWNGRADE_RECON §3. `billing_interval` mirrors the interval of the
live Stripe price and is written by `_apply_subscription_state` on every
`customer.subscription.*` webhook. Rows that last synced BEFORE that field
existed have it empty, and if their `plan` FK is also NULL (the annual
price-id churn of 2026-07-21) the API can only report "unknown" — which is
exactly the case the hardening is for. Those rows do not self-heal until
Stripe happens to send another subscription event, so this command walks
them once and fills the field in.

Only subscriptions that are live in Stripe's eyes are touched; a household
with no `stripe_subscription_id` has no price to read.

Usage:
  uv run python manage.py backfill_billing_intervals --dry-run
  uv run python manage.py backfill_billing_intervals

Idempotent and re-runnable: rows that already have `billing_interval` set
are skipped, and the command only ever writes `billing_interval` and (when
the price now resolves) `plan` — never status, dates, or anything a webhook
owns.
"""

from __future__ import annotations

import logging

import stripe
from django.core.management.base import BaseCommand, CommandError

from apps.subscriptions.models import HouseholdSubscription, SubscriptionPlan
from apps.subscriptions.services import _INTERVAL_FROM_STRIPE, _stripe_key_is_placeholder

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Fill in billing_interval for subscriptions that predate the Stripe-price mirror."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report what would change without writing anything.",
        )

    def handle(self, *args, **options) -> None:
        if _stripe_key_is_placeholder():
            raise CommandError("Stripe is not configured (STRIPE_SECRET_KEY).")

        dry_run: bool = options["dry_run"]
        rows = HouseholdSubscription.objects.filter(billing_interval="").exclude(stripe_subscription_id="")

        updated = 0
        unresolved = 0
        for sub in rows.select_related("plan", "household"):
            try:
                stripe_sub = stripe.Subscription.retrieve(sub.stripe_subscription_id)
            except stripe.StripeError as exc:
                self.stderr.write(f"  ! {sub.stripe_subscription_id}: {exc}")
                unresolved += 1
                continue

            items = (stripe_sub.get("items") or {}).get("data") or []
            price = (items[0].get("price") or {}) if items else {}
            interval = _INTERVAL_FROM_STRIPE.get((price.get("recurring") or {}).get("interval") or "", "")
            if not interval:
                self.stderr.write(f"  ! {sub.stripe_subscription_id}: no recurring interval on the live price")
                unresolved += 1
                continue

            price_id = price.get("id") or ""
            plan = SubscriptionPlan.objects.filter(stripe_price_id=price_id).first() if price_id else None
            fields = ["billing_interval"]
            sub.billing_interval = interval
            # Opportunistic: if the price id now maps to a plan row, repair the
            # NULL FK too. Never clears an existing FK.
            if plan is not None and sub.plan_id is None:
                sub.plan = plan
                fields.append("plan")

            self.stdout.write(
                f"  {'would set' if dry_run else 'set'} {sub.household_id} → {interval}"
                f"{' (+plan)' if 'plan' in fields else ''}"
            )
            if not dry_run:
                sub.save(update_fields=fields)
            updated += 1

        verb = "would update" if dry_run else "updated"
        self.stdout.write(self.style.SUCCESS(f"{verb} {updated} subscription(s); {unresolved} unresolved."))
