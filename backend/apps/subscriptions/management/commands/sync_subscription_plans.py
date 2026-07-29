"""Sync SubscriptionPlan rows from Stripe prices.

Usage:
  uv run python manage.py sync_subscription_plans

Pulls every active recurring price for the configured product(s) and upserts
them into the database. Also inserts curated feature lists for the two canonical
HouseHeld plans (Monthly / Annual) so the mobile UI has something to render.
"""

from __future__ import annotations

import logging

import stripe
from django.conf import settings
from django.core.management.base import BaseCommand

from apps.subscriptions.models import SubscriptionPlan

logger = logging.getLogger(__name__)


MONTHLY_FEATURES = [
    "Unlimited family members",
    "Unlimited chores",
    "Full rewards system",
    "Gamification & badges",
    "Allowance tracking",
]

ANNUAL_FEATURES = [
    "Unlimited family members",
    "Unlimited chores",
    "Full rewards system",
    "Gamification & badges",
    "Allowance tracking",
    "SAVE 58% vs monthly",
]


class Command(BaseCommand):
    help = "Sync SubscriptionPlan rows from the configured Stripe prices."

    def handle(self, *args, **options):  # noqa: ARG002
        if not settings.STRIPE_SECRET_KEY or "local" in settings.STRIPE_SECRET_KEY:
            self.stderr.write("STRIPE_SECRET_KEY not configured.")
            return

        stripe.api_key = settings.STRIPE_SECRET_KEY
        # Pinned deliberately — see apps/subscriptions/services.py for why.
        stripe.api_version = settings.STRIPE_API_VERSION

        monthly_id = settings.STRIPE_PRICE_ID_MONTHLY
        annual_id = settings.STRIPE_PRICE_ID_ANNUAL

        created_or_updated = 0
        for stripe_price_id, features, sort_order, is_recommended in (
            (monthly_id, MONTHLY_FEATURES, 0, False),
            (annual_id, ANNUAL_FEATURES, 1, True),
        ):
            if not stripe_price_id or "local" in stripe_price_id:
                self.stdout.write(f"Skipping placeholder price id: {stripe_price_id!r}")
                continue
            try:
                price = stripe.Price.retrieve(stripe_price_id, expand=["product"])
            except stripe.StripeError as e:
                self.stderr.write(f"Failed to fetch {stripe_price_id}: {e}")
                continue

            product = price.product if isinstance(price.product, dict) else {}
            product_id = price.product if isinstance(price.product, str) else product.get("id", "")
            product_name = (product.get("name") if isinstance(product, dict) else "") or "HouseHeld Family"
            product_desc = (product.get("description") if isinstance(product, dict) else "") or ""

            interval = (price.recurring or {}).get("interval", "month")
            interval_value = (
                SubscriptionPlan.Interval.YEARLY if interval == "year" else SubscriptionPlan.Interval.MONTHLY
            )
            plan_name = "Annual" if interval_value == SubscriptionPlan.Interval.YEARLY else "Monthly"

            obj, created = SubscriptionPlan.objects.update_or_create(
                stripe_price_id=stripe_price_id,
                defaults={
                    "stripe_product_id": product_id,
                    "name": plan_name,
                    "description": product_desc,
                    "amount_cents": price.unit_amount or 0,
                    "currency": price.currency,
                    "interval": interval_value,
                    "features": features,
                    "is_recommended": is_recommended,
                    "is_active": bool(price.active),
                    "sort_order": sort_order,
                },
            )
            verb = "Created" if created else "Updated"
            self.stdout.write(f"{verb} plan: {plan_name} ({stripe_price_id}) · {product_name}")
            created_or_updated += 1

        self.stdout.write(self.style.SUCCESS(f"Done. {created_or_updated} plan(s) synced."))
