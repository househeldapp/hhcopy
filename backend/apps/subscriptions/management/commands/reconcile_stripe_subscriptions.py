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
  uv run python manage.py reconcile_stripe_subscriptions --heal-orphans --dry-run
  uv run python manage.py reconcile_stripe_subscriptions --heal-orphans --skip-households <id>

Two directions, and they are not symmetric. The default pass walks Stripe's
listing and applies state downward onto local rows — it catches dropped
webhooks. ``--heal-orphans`` adds the reverse: local rows whose
``stripe_subscription_id`` no longer resolves at Stripe at all. Those are
invisible to the default pass by construction (nothing in the listing to
match them against), which is how rows carrying ids from a retired Stripe
account survived a live cutover reading ``is_entitled`` forever. Every orphan
candidate is confirmed with a direct retrieve before anything is written —
see ``_heal_orphans``.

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
from apps.subscriptions.services import (
    _apply_subscription_state,
    _mark_subscription_gone,
    _stripe_key_is_placeholder,
)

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
        parser.add_argument(
            "--heal-orphans",
            action="store_true",
            help=(
                "Also handle the reverse direction: local rows whose stripe_subscription_id no "
                "longer exists at Stripe. Each candidate is confirmed with a DIRECT retrieve "
                "before anything is written. Off by default."
            ),
        )
        parser.add_argument(
            "--skip-households",
            nargs="+",
            default=None,
            metavar="ID",
            help=(
                "Household UUIDs to leave completely untouched. Skips are printed, so an exclusion "
                "is visible in the run output rather than hidden in code."
            ),
        )

    def handle(self, *args: Any, **options: Any) -> None:
        if _stripe_key_is_placeholder():
            raise CommandError("STRIPE_SECRET_KEY is not configured; aborting reconciliation.")

        stripe.api_key = settings.STRIPE_SECRET_KEY
        # Pinned deliberately — see apps/subscriptions/services.py for why.
        stripe.api_version = settings.STRIPE_API_VERSION
        dry_run: bool = options["dry_run"]
        household_filter: list[str] | None = options["households"]
        heal_orphans: bool = options["heal_orphans"]
        skip_households: set[str] = {str(h) for h in (options["skip_households"] or [])}

        local_subs = self._local_subs(household_filter)
        if household_filter and not local_subs:
            self.stdout.write(self.style.WARNING(f"No local subscriptions found for filter {household_filter}."))
            return

        if skip_households:
            excluded = [s for s in local_subs if str(s.household_id) in skip_households]
            for s in excluded:
                # Printed, not silent: an exclusion the operator chose should be
                # visible in the run output alongside the rows that did change.
                self.stdout.write(
                    self.style.WARNING(
                        f"SKIP household={s.household_id} sub={s.stripe_subscription_id} (--skip-households)"
                    )
                )
            local_subs = [s for s in local_subs if str(s.household_id) not in skip_households]

        sub_id_to_household = {
            sub.stripe_subscription_id: sub.household_id for sub in local_subs if sub.stripe_subscription_id
        }
        if not sub_id_to_household:
            self.stdout.write("No local subscriptions with stripe_subscription_id; nothing to reconcile.")
            return

        applied = 0
        skipped = 0
        seen_at_stripe: set[str] = set()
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

            seen_at_stripe.add(sub_id)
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

        if heal_orphans:
            self._heal_orphans(
                sub_id_to_household=sub_id_to_household,
                seen_at_stripe=seen_at_stripe,
                dry_run=dry_run,
            )

    def _heal_orphans(
        self,
        *,
        sub_id_to_household: dict[str, Any],
        seen_at_stripe: set[str],
        dry_run: bool,
    ) -> None:
        """Handle the reverse drift: a local row pointing at nothing.

        The main loop above walks Stripe's listing and matches DOWNWARD onto
        local rows, so a local ``stripe_subscription_id`` that does not exist
        at Stripe is never visited — not skipped, never seen. That is why the
        12 rows carrying sandbox ids from another Stripe account survived the
        live cutover reading ``is_entitled`` forever, with a Cancel button that
        500'd, despite this command running nightly
        (BRYSON_FIVE_REPORTS_RECON §4).

        ★ Absence from the listing is NOT evidence of absence at Stripe.
        ``Subscription.list(status="all")`` surfaces canceled subscriptions for
        a limited window only, and any future filter or pagination change would
        silently shrink it. Deactivating a live payer's row off that inference
        is the one catastrophic mistake available here, so every candidate is
        confirmed with a DIRECT ``Subscription.retrieve`` and is only touched
        when Stripe itself answers ``resource_missing``. A retrieve that
        succeeds means the listing was incomplete, not that the row is stale.
        Any other StripeError (network, auth, rate limit) leaves the row alone:
        we cannot distinguish "gone" from "cannot tell right now", and the safe
        reading of "cannot tell" is "change nothing".
        """
        candidates = {sid: hh for sid, hh in sub_id_to_household.items() if sid not in seen_at_stripe}
        if not candidates:
            self.stdout.write("Orphan pass: no local rows absent from the Stripe listing.")
            return

        self.stdout.write(f"Orphan pass: {len(candidates)} row(s) absent from the listing; confirming each.")
        healed = 0
        false_positives = 0
        indeterminate = 0

        for sub_id, household_id in sorted(candidates.items()):
            try:
                stripe.Subscription.retrieve(sub_id)
            except stripe.StripeError as e:
                if getattr(e, "code", None) != "resource_missing":
                    indeterminate += 1
                    self.stdout.write(
                        self.style.WARNING(
                            f"  INDETERMINATE household={household_id} sub={sub_id} "
                            f"({e.__class__.__name__}); leaving untouched."
                        )
                    )
                    logger.warning("Orphan check inconclusive for %s; not modifying.", sub_id, exc_info=True)
                    continue
            else:
                # Retrieve succeeded → the subscription is alive and the listing
                # simply did not include it. This is the guard that protects a
                # live paying household from the listing being incomplete.
                false_positives += 1
                self.stdout.write(f"  ALIVE household={household_id} sub={sub_id} (listing was incomplete); untouched.")
                continue

            local = HouseholdSubscription.objects.filter(household_id=household_id).first()
            if local is None:
                continue

            self.stdout.write(
                self.style.WARNING(
                    f"  ORPHAN household={household_id} sub={sub_id} "
                    f"status={local.status} entitled={local.is_entitled} → canceled/False"
                )
            )
            healed += 1
            if dry_run:
                continue
            # Same helper the live cancel path uses, so the data fix and the
            # runtime fix cannot drift apart in what "gone" means.
            _mark_subscription_gone(local)

        verb = "would heal" if dry_run else "healed"
        self.stdout.write(
            self.style.SUCCESS(
                f"Orphan pass: {verb} {healed}; {false_positives} alive (listing incomplete); "
                f"{indeterminate} indeterminate."
            )
        )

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
