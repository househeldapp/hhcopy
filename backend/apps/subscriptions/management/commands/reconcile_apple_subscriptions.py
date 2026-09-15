"""Drift check for Apple-billed subscriptions. Read-only by default.

★ WHY THIS IS OWED DAY ONE, NOT DEFERRED. We have already been bitten by exactly
this once: a Stripe sandbox subscription survived the live cutover and read
``is_entitled`` forever, with a Cancel button that could only 500. That is what
``reconcile_stripe_subscriptions`` was written for. The Apple path has the same
failure mode and two extra ways in:

* **Sandbox rows on production.** ``apple_entitled`` refuses them at read time,
  but the ROW still exists with a future expiry. If ``APPLE_IAP_ENVIRONMENT``
  were ever flipped, every one of them would silently become entitled.
* **Expired-but-never-notified.** App Store Server Notifications are
  at-least-once, not exactly-once-guaranteed. A dropped ``EXPIRED`` leaves a row
  whose ``apple_expires_at`` is in the past — harmless for entitlement (the
  property checks the date) but invisible, so nobody learns the webhook missed.

★ And the case that costs real money: a household holding BOTH a live Stripe
subscription and a live Apple one. ``is_entitled`` is an OR, so the customer sees
nothing wrong while being billed twice. That is a refund incident, and the only
thing that surfaces it is a query nobody would think to run.

★ Read-only by default, and ``--fix`` only ever writes the LOCAL mirror — it
never calls Apple. There is no Apple API that cancels a subscription on the
customer's behalf, and pretending otherwise in a cron job would be worse than
doing nothing.
"""

from __future__ import annotations

from django.core.management.base import BaseCommand
from django.db.models import Q
from django.utils import timezone

from apps.subscriptions.models import AppleBindingConflict, HouseholdSubscription, _expected_apple_environment


class Command(BaseCommand):
    help = "Report (and optionally repair) drift on Apple-billed subscription rows."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--fix",
            action="store_true",
            help="Repair the LOCAL mirror only (never calls Apple).",
        )

    def handle(self, *args, **options) -> None:
        fix: bool = options["fix"]
        now = timezone.now()
        expected_env = _expected_apple_environment()
        problems = 0

        apple_rows = HouseholdSubscription.objects.exclude(apple_original_transaction_id="")
        self.stdout.write(f"Apple-bound rows: {apple_rows.count()} (environment={expected_env})")

        # ---- 1. ★ Both providers live. The one that costs money. -----------
        both = [s for s in apple_rows.select_related("household") if s.stripe_entitled and s.apple_entitled]
        for s in both:
            problems += 1
            self.stdout.write(
                self.style.ERROR(
                    f"  DOUBLE-BILLED household={s.household_id} "
                    f"stripe_status={s.status} apple_expires={s.apple_expires_at}"
                )
            )
        if both:
            # ★ Never auto-resolved. Cancelling the wrong one takes access from
            # someone who paid; cancelling either needs a human to decide which
            # and to handle the refund. Surfacing it IS the job.
            self.stdout.write(
                self.style.WARNING(
                    "  ^ resolve by hand: decide which subscription to cancel and refund. "
                    "Never auto-cancelled — the wrong choice removes access someone paid for."
                )
            )

        # ---- 2. Environment mismatch — inert today, dangerous on a flip ----
        wrong_env = apple_rows.exclude(apple_environment=expected_env)
        for s in wrong_env:
            problems += 1
            self.stdout.write(
                self.style.WARNING(
                    f"  WRONG-ENV household={s.household_id} row={s.apple_environment!r} "
                    f"expected={expected_env!r} (entitles nobody today)"
                )
            )

        # ---- 3. Expired but still marked live-ish --------------------------
        stale = apple_rows.filter(Q(apple_expires_at__lt=now) & Q(apple_is_revoked=False) & Q(apple_auto_renew=True))
        for s in stale:
            problems += 1
            self.stdout.write(
                f"  STALE household={s.household_id} expired={s.apple_expires_at} "
                f"but auto_renew is still on — a renewal notification may have been missed"
            )

        # ---- 4. Bindings with no expiry at all -----------------------------
        never_verified = apple_rows.filter(apple_expires_at__isnull=True)
        for s in never_verified:
            problems += 1
            self.stdout.write(f"  NO-EXPIRY household={s.household_id} bound but never carried an expiry")

        # ---- 5. Conflict backlog -------------------------------------------
        conflicts = AppleBindingConflict.objects.count()
        if conflicts:
            self.stdout.write(
                f"  {conflicts} binding conflict(s) recorded — most are duplicate signups "
                f"needing account recovery, not abuse"
            )

        if fix and stale:
            # ★ The ONLY safe repair: mark a long-expired row as no longer
            # auto-renewing, so the cancel-state UI stops implying a renewal that
            # will not happen. Entitlement is untouched — `apple_entitled`
            # already reads the date, so nothing gains or loses access here.
            updated = stale.update(apple_auto_renew=False)
            self.stdout.write(self.style.WARNING(f"  fixed {updated} stale row(s): auto_renew -> False"))

        if problems == 0:
            self.stdout.write(self.style.SUCCESS("No Apple subscription drift."))
        else:
            self.stdout.write(self.style.WARNING(f"{problems} issue(s) found."))
