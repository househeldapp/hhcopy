"""Create the SECOND demo household — the unsubscribed one App Review buys on.

★ Why a second account exists at all. `subscribe.tsx` renders
``alreadySubscribed ? renderAlreadySubscribed() : renderSelect()``, and
``isAlreadySubscribed`` is ``status in {trial, active}``. Production's original
demo household (bryson@demo.household) is ACTIVE and entitled, so a reviewer
following the notes reaches a nothing-to-do screen and never sees the In-App
Purchase at all. Lapsing that household instead would fix the purchase screen
and break everything else — an un-entitled household 402s on admin writes, so a
reviewer exploring before buying would hit walls. Two accounts: this one to buy
on, the original to explore on.

★ Idempotent, and specifically idempotent about CREDENTIALS. The App Store
review notes carry this account's email, password and master PIN, so a re-run
that silently rotated them would break review exactly the way a `seed_demo
--reset` against production would — the hazard guarded in seed_demo.py. Re-runs
therefore repair the SUBSCRIPTION STATE (the thing that drifts) and never touch
credentials unless --rotate is passed explicitly.

★ Credentials are generated, not hardcoded. Production's original demo password
was deliberately rotated out of this repo; a committed literal for an account
Apple signs into would undo that. The generated values are printed once, on
creation, for pasting into the review notes — they are not recoverable
afterwards, by design. Use --rotate if they are lost.

Usage:
    python manage.py create_review_demo_household
    python manage.py create_review_demo_household --rotate
"""

from __future__ import annotations

import secrets
import string
from datetime import date

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone as djtz

from apps.subscriptions.models import HouseholdSubscription
from apps.users.models import Household, Profile, User

DEFAULT_EMAIL = "review@demo.household"
HOUSEHOLD_NAME = "The Carter Family"

# Deliberately distinct from seed_demo's "The Johnson Family" so the two demo
# households are never confused in prod data or in a reviewer's screenshots.


def _generate_password() -> str:
    """A password a reviewer can retype: no ambiguous glyphs, no shell-hostile chars."""
    alphabet = (string.ascii_letters + string.digits).translate(str.maketrans("", "", "O0lI1"))
    return "-".join("".join(secrets.choice(alphabet) for _ in range(5)) for _ in range(4))


def _generate_pin() -> str:
    # Never 1234 — that is seed_demo's value and the one place a reviewer's
    # muscle memory would collide with the other demo household.
    while (pin := "".join(secrets.choice(string.digits) for _ in range(4))) in {"1234", "1233", "0000"}:
        continue
    return pin


class Command(BaseCommand):
    help = "Create or repair the unsubscribed App Review demo household."

    def add_arguments(self, parser) -> None:
        parser.add_argument("--email", default=DEFAULT_EMAIL)
        parser.add_argument(
            "--rotate",
            action="store_true",
            help="Generate a NEW password and master PIN for an existing account. "
            "The App Store review notes must be updated afterwards.",
        )

    @transaction.atomic
    def handle(self, *args, **options) -> None:
        email = options["email"]
        existing = User.objects.filter(email=email).first()
        password = pin = None

        # Branch on `existing is None` rather than a separate `created` flag so
        # the type narrows for both arms — otherwise every use in the else
        # branch is a `User | None`.
        if existing is None:
            password = _generate_password()
            pin = _generate_pin()
            user = User.objects.create_user(email=email, password=password)
            household = Household(owner=user, name=HOUSEHOLD_NAME)
            household.set_master_pin(pin)
            # Consent and onboarding are pre-satisfied: without them the client
            # routes back into the setup funnel (which would demand the $1
            # consent charge again) instead of into the app.
            household.coppa_consent_at = djtz.now()
            household.coppa_consent_method = "stripe_charge"
            household.onboarding_completed_at = djtz.now()
            household.save()

            Profile.objects.create(
                household=household,
                name="Dad",
                role=Profile.Role.ADMIN,
                avatar_color="#2563EB",
                date_of_birth=date(1986, 7, 22),
            )
            Profile.objects.create(
                household=household,
                name="Emma",
                role=Profile.Role.MEMBER,
                avatar_color="#ebad25",
                date_of_birth=date(2014, 5, 10),
                coppa_consent_given=True,
                coppa_verification_method="stripe_charge",
            )
            self.stdout.write(self.style.SUCCESS(f"Created {email}"))
        else:
            user = existing
            household = Household.objects.get(owner=user)
            if options["rotate"]:
                password = _generate_password()
                pin = _generate_pin()
                user.set_password(password)
                user.save(update_fields=["password"])
                household.set_master_pin(pin)
                household.save(update_fields=["master_pin"])
                self.stdout.write(self.style.WARNING("Credentials ROTATED — update the review notes."))
            else:
                self.stdout.write(
                    f"{email} already exists. Credentials left untouched "
                    "(the review notes depend on them); use --rotate to change them."
                )

        # ★ The part a re-run DOES repair. This is the state that drifts — a
        # webhook, a reconcile pass or a completed review purchase can all leave
        # the household entitled, which puts the purchase screen back into its
        # nothing-to-do branch and hides the In-App Purchase from the reviewer.
        sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
        was = sub.status
        sub.status = HouseholdSubscription.Status.CANCELED
        sub.apple_expires_at = None
        sub.apple_is_revoked = False
        sub.apple_original_transaction_id = ""
        sub.save()

        self.stdout.write("")
        self.stdout.write(f"  household id : {household.pk}")
        self.stdout.write(f"  email        : {email}")
        self.stdout.write(f"  password     : {password or '<unchanged — not recoverable, use --rotate>'}")
        self.stdout.write(f"  master PIN   : {pin or '<unchanged — not recoverable, use --rotate>'}")
        self.stdout.write(f"  status       : {was} -> {sub.status}  (is_entitled={sub.is_entitled})")
        self.stdout.write("")
        self.stdout.write(
            self.style.WARNING(
                "Add this household id to APPLE_IAP_SANDBOX_HOUSEHOLD_IDS, alongside the "
                "original demo household, or a reviewer's sandbox purchase will verify "
                "and still not entitle."
            )
        )
