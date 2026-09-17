"""Create the household that lands on ``(setup)/payment`` in its CONSENTED state.

★ What this exists to make walkable. `(setup)/payment.tsx` has two halves: the
$1 parental-consent charge (a Stripe link-out to the browser) and, after it, the
Apple in-app purchase. Only the second half is new, and nothing has ever walked
it end to end — a reviewer creating their own account reaches it first.

★ Why it cannot simply be walked by paying the $1 on production. The consent
checkout is not a $1 charge: `views.py` sets ``trial_days=7`` AND the $1 fee
line item on a new household, so one Checkout creates a LIVE subscription with
a trial. That makes the household Stripe-entitled — and `payment.tsx` only
shows the `consented` step while ``consentRecorded && !isEntitled``. Paying the
$1 therefore skips straight past the Apple leg, which is the one thing the walk
is for. It also costs $1 now plus $7.99 in seven days on live Stripe.

★ The two facts that put a household on that screen, both load-bearing:

  * **ZERO profiles.** `onboardingGate.ts` routes to ``/(setup)/payment`` when
    ``profiles.length === 0`` and to ``/profile-select`` otherwise. This is the
    documented R2 resume branch, not a trick. A household WITH profiles — the
    other demo account has two — never reaches the setup funnel at all.
  * **``coppa_consent_at`` set, entitlement absent.** That combination is what
    `payment.tsx` reads as the `consented` step: the $1 already cleared, the
    subscription has not started. Consent here is stamped directly rather than
    bought, which is the whole point.

★ What a walk on this household does NOT cover, stated so nobody later assumes
otherwise: the $1 Stripe leg itself — the browser hand-off, the return deep
link, and ``consentRecorded`` flipping true. That code is unchanged since the
last release and has been exercised by prior reviews; it is not exercised here.

Idempotent about credentials for the same reason as
``create_review_demo_household``: a re-run that silently rotated them would
strand whoever is mid-walk. Re-runs repair STATE only.

Usage:
    python manage.py create_setup_walk_household
    python manage.py create_setup_walk_household --reset    # walk it again
    python manage.py create_setup_walk_household --rotate   # new credentials
"""

from __future__ import annotations

import secrets
import string

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone as djtz

from apps.subscriptions.models import HouseholdSubscription
from apps.users.models import Household, Profile, User

DEFAULT_EMAIL = "setupwalk@demo.household"
HOUSEHOLD_NAME = "The Setup Walk Family"


def _generate_password() -> str:
    """Retypable on a phone: no ambiguous glyphs, no shell-hostile characters."""
    alphabet = (string.ascii_letters + string.digits).translate(str.maketrans("", "", "O0lI1"))
    return "-".join("".join(secrets.choice(alphabet) for _ in range(5)) for _ in range(4))


def _generate_pin() -> str:
    while (pin := "".join(secrets.choice(string.digits) for _ in range(4))) in {
        "1234",
        "1233",
        "0000",
        "4829",
    }:
        continue
    return pin


class Command(BaseCommand):
    help = "Create or reset the household used to walk the (setup)/payment Apple leg."

    def add_arguments(self, parser) -> None:
        parser.add_argument("--email", default=DEFAULT_EMAIL)
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Return an already-walked household to the walkable state. ★ This DELETES "
            "its profiles: completing the walk runs commit-setup, which creates the admin "
            "profile, and a household with any profile routes to /profile-select instead of "
            "back into the setup funnel.",
        )
        parser.add_argument(
            "--rotate",
            action="store_true",
            help="Generate a NEW password and master PIN for an existing account.",
        )

    @transaction.atomic
    def handle(self, *args, **options) -> None:
        email = options["email"]
        existing = User.objects.filter(email=email).first()
        password = pin = None

        if existing is None:
            password = _generate_password()
            pin = _generate_pin()
            user = User.objects.create_user(email=email, password=password)
            household = Household(owner=user, name=HOUSEHOLD_NAME)
            household.set_master_pin(pin)
            # ★ Consent stamped, NOT purchased — see the module docstring. The
            # method string matches what the real charge records so nothing
            # downstream has to special-case this household.
            household.coppa_consent_at = djtz.now()
            household.coppa_consent_method = "stripe_charge"
            # ★ Deliberately NOT stamping onboarding_completed_at: onboarding
            # genuinely has not completed. The zero-profile branch in
            # onboardingGate wins regardless, so this is honesty rather than
            # mechanism.
            household.save()
            # ★ NO Profile rows created. That is the whole point.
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
                self.stdout.write(self.style.WARNING("Credentials ROTATED."))
            else:
                self.stdout.write(f"{email} already exists. Credentials left untouched; use --rotate to change them.")

        removed = 0
        if options["reset"] or existing is None:
            # ★ The part that makes a SECOND walk possible. commit-setup creates
            # the admin profile on a completed walk, and one profile is enough to
            # route the next login to /profile-select — the setup funnel becomes
            # unreachable and the household looks "broken" for no visible reason.
            removed = Profile.objects.filter(household=household).count()
            Profile.objects.filter(household=household).delete()
            household.coppa_consent_at = household.coppa_consent_at or djtz.now()
            household.coppa_consent_method = "stripe_charge"
            household.onboarding_completed_at = None
            household.save(
                update_fields=[
                    "coppa_consent_at",
                    "coppa_consent_method",
                    "onboarding_completed_at",
                ]
            )

        # Entitlement must be absent or the `consented` step never renders.
        sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
        was = sub.status
        sub.status = HouseholdSubscription.Status.CANCELED
        sub.apple_expires_at = None
        sub.apple_is_revoked = False
        sub.apple_original_transaction_id = ""
        sub.save()

        profiles_now = Profile.objects.filter(household=household).count()

        self.stdout.write("")
        self.stdout.write(f"  household id    : {household.pk}")
        self.stdout.write(f"  email           : {email}")
        self.stdout.write(f"  password        : {password or '<unchanged — use --rotate>'}")
        self.stdout.write(f"  master PIN      : {pin or '<unchanged — use --rotate>'}")
        self.stdout.write(f"  profiles        : {profiles_now} (must be 0)  [deleted {removed}]")
        self.stdout.write(f"  coppa_consent_at: {household.coppa_consent_at}")
        self.stdout.write(f"  status          : {was} -> {sub.status}  (is_entitled={sub.is_entitled})")
        self.stdout.write("")

        if profiles_now != 0:
            self.stdout.write(self.style.ERROR("*** profiles != 0 — this household will NOT reach (setup)/payment."))
        if sub.is_entitled:
            self.stdout.write(self.style.ERROR("*** entitled — the `consented` step will NOT render."))
        self.stdout.write(
            self.style.WARNING(
                "★ Add this household id to APPLE_IAP_SANDBOX_HOUSEHOLD_IDS, or the sandbox "
                "purchase is refused by the environment check and reads as a defect."
            )
        )
