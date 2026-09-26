"""Release a stale Apple series binding from a household. Dry-run by default.

★ **Why this ships WITH the #773 fix rather than before it.** Our own sandbox
series (``2000001236861649``) is bound to a Sep-17 test household, "The Setup
Walk Family". Until it is released, no other household can bind that series —
so the green-path purchase run cannot be performed at all, and with the #773
fix in place the attempt now correctly 409s instead of silently 200-ing.

Releasing it first, as a quiet one-off DB edit, would have been the worse order:
the reset would have removed the very symptom the fix is supposed to eliminate,
and a passing green-path run afterwards would not distinguish "the fix works"
from "we deleted the evidence". Shipping them together keeps both reviewable and
keeps the causal claim honest.

★ **Why a command and not a migration.** A migration runs itself, everywhere,
once, silently. This touches money-adjacent state on one row and wants a human
to read the before-state and type ``--execute``. It is also reusable: the same
situation will recur every time a sandbox tester's series gets stuck, and the
alternative is someone improvising raw SQL against production.

★ **Fail-closed on a live binding.** Releasing an ENTITLED series would take a
paying customer's subscription away from them, so that requires ``--force`` and
says so loudly. The expired case this was written for needs no force.
"""

from __future__ import annotations

import logging

from django.core.management.base import BaseCommand, CommandError

from apps.subscriptions.models import HouseholdSubscription

logger = logging.getLogger(__name__)

# ★ Every field that participates in resolution or entitlement, with the value
# that clears it. Spelled out rather than read from the model's own defaults:
# a default is what a NEW row starts with, which is not necessarily what
# "released" means, and reading them reflectively hides the one entry that
# matters — see the `apple_account_token` note in `handle`.
_RELEASED_FIELDS: dict[str, object] = {
    "apple_original_transaction_id": "",
    "apple_product_id": "",
    "apple_expires_at": None,
    "apple_environment": "",
    "apple_is_revoked": False,
    "apple_account_token": None,
}


class Command(BaseCommand):
    help = "Release a stale Apple series binding so the series can be claimed again."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--original-transaction-id",
            required=True,
            help="The Apple series id to release (apple_original_transaction_id).",
        )
        parser.add_argument(
            "--execute",
            action="store_true",
            help="Actually write. Without this the command only reports.",
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help="Release even if the binding is currently ENTITLED. Takes a live "
            "subscription away from the household — read the output first.",
        )

    def handle(self, *args, **options) -> None:
        otid: str = options["original_transaction_id"].strip()
        execute: bool = options["execute"]
        force: bool = options["force"]

        if not otid:
            raise CommandError("--original-transaction-id cannot be blank.")

        sub = (
            HouseholdSubscription.objects.select_related("household").filter(apple_original_transaction_id=otid).first()
        )
        if sub is None:
            # ★ Not an error. "Nothing is bound to this series" is the desired
            # end state, so a re-run after a successful release must be a clean
            # no-op rather than a failure.
            self.stdout.write(f"No household is bound to series {otid}. Nothing to do.")
            return

        self.stdout.write(f"Series {otid} is bound to:")
        self.stdout.write(f"  household   {sub.household_id} ({sub.household.name})")
        self.stdout.write(f"  status      {sub.status}")
        self.stdout.write(f"  expires_at  {sub.apple_expires_at}")
        self.stdout.write(f"  environment {sub.apple_environment}")
        self.stdout.write(f"  entitled    is_entitled={sub.is_entitled} apple_entitled={sub.apple_entitled}")

        # ★ `apple_entitled`, not `is_entitled`. `is_entitled` is an OR across
        # providers, so a household with a live Stripe subscription would read
        # entitled and block a release that has nothing to do with Stripe.
        if sub.apple_entitled and not force:
            raise CommandError(
                "This binding is currently ENTITLED — releasing it would remove a live "
                "subscription from that household. Re-run with --force if that is "
                "genuinely intended."
            )

        if not execute:
            self.stdout.write("")
            self.stdout.write(self.style.WARNING("DRY RUN — nothing written. Re-run with --execute."))
            self.stdout.write(f"Would clear: {', '.join(_RELEASED_FIELDS)}")
            return

        for field, cleared in _RELEASED_FIELDS.items():
            setattr(sub, field, cleared)
        sub.save(update_fields=list(_RELEASED_FIELDS))

        # ★ `apple_account_token` is cleared along with the series id, and
        # leaving it behind is the trap this comment exists for. Resolution
        # order is originalTransactionId → appAccountToken → caller, so a row
        # that keeps its token still answers "this series is mine" for any
        # transaction minted under it. The binding would look released and
        # behave bound — and with the #773 fix now returning a real 409, the
        # next claimant would be refused by a ghost.
        logger.warning(
            "Apple series binding released (series=%s household=%s)",
            otid,
            sub.household_id,
        )
        self.stdout.write("")
        self.stdout.write(self.style.SUCCESS(f"Released series {otid} from household {sub.household_id}."))
        self.stdout.write("Cleared: " + ", ".join(_RELEASED_FIELDS))
