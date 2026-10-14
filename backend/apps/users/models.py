from __future__ import annotations

import math
import uuid
from datetime import date, timedelta

from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.core.validators import MaxValueValidator
from django.db import models
from django.utils import timezone

# S1b — failure-based PIN-verify lockout (S1 audit #3/#4). The control keys
# on FAILED attempts per household, never on raw request volume: a family
# rapidly switching profiles with the correct PINs is never throttled. After
# PIN_FAILURE_THRESHOLD consecutive failures an escalating backoff applies,
# and a single correct verify clears the counter. The master-PIN and
# profile-PIN verify endpoints share this counter because profile-verify
# also accepts the master PIN, so it would otherwise be a brute-force bypass.
PIN_FAILURE_THRESHOLD = 5
PIN_LOCKOUT_BASE_SECONDS = 30
PIN_LOCKOUT_MAX_SECONDS = 900


# D-4: a parent's personal PIN can never equal the master PIN.
PERSONAL_PIN_SAME_AS_MASTER = "Your personal PIN can't be the same as the master PIN. Choose a different one."
MASTER_PIN_SAME_AS_PERSONAL = "The master PIN can't be the same as a parent's personal PIN. Choose a different one."


class UserManager(BaseUserManager["User"]):
    use_in_migrations = True

    def create_user(self, email: str, password: str | None = None, **extra_fields) -> User:
        if not email:
            raise ValueError("Email is required")
        # `normalize_email` lowercases the DOMAIN only, leaving the local part
        # as typed — so it alone can mint `Bryson@x.com` alongside an existing
        # `bryson@x.com`. `email` is unique=True, so the database would keep
        # both, and the case-insensitive login backend would then have two
        # candidates for one credential. Signup already lowercases in the
        # serializer; doing it here closes the paths that bypass it
        # (createsuperuser, the admin, management commands, fixtures).
        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email: str, password: str | None = None, **extra_fields) -> User:
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        return self.create_user(email, password, **extra_fields)


class User(AbstractUser):
    """Account owner. Owns exactly one Household with multiple Profiles."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True)
    username = None  # type: ignore[assignment]

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS: list[str] = []  # type: ignore[misc]

    objects: UserManager = UserManager()  # type: ignore[misc,assignment]

    class Meta:
        db_table = "users"

    def __str__(self) -> str:
        return self.email


class Household(models.Model):
    """Top-level container. One User → one Household → many Profiles."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.OneToOneField(User, on_delete=models.CASCADE, related_name="household")
    name = models.CharField(max_length=100)
    master_pin = models.CharField(
        max_length=128,
        help_text="Hashed master PIN (4-6 digits).",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    pin_reset_token = models.CharField(max_length=12, blank=True, default="")
    pin_reset_expires_at = models.DateTimeField(null=True, blank=True)
    # Bumped on every wrong recovery-code submission; invalidates the
    # current pin_reset_token after MAX_PIN_RESET_ATTEMPTS to make the
    # 6-digit code non-brute-forceable inside its 15-minute window.
    pin_reset_attempts = models.PositiveIntegerField(default=0)

    # S1b PIN-verify lockout state. `pin_failed_attempts` counts consecutive
    # failed master/profile PIN verifies; `pin_locked_until` is set once the
    # threshold is crossed. A correct verify resets both.
    pin_failed_attempts = models.PositiveIntegerField(default=0)
    pin_locked_until = models.DateTimeField(null=True, blank=True)

    # Bumped on master PIN change/recovery. Admin context tokens embed this
    # in their `atv` claim; the IsAdminProfile permission rejects tokens
    # whose atv doesn't match the current value, invalidating old sessions
    # on other devices the moment the PIN is changed.
    admin_token_version = models.PositiveIntegerField(default=1)

    # Household-level COPPA consent. Once a parent completes VPC (Stripe charge
    # or equivalent) for any child, the household is authorized. Subsequent
    # under-13 profiles added to the same household inherit consent
    # automatically — one verifying action covers all kids in the home.
    coppa_consent_at = models.DateTimeField(null=True, blank=True)
    coppa_consent_method = models.CharField(max_length=32, blank=True, default="")
    # R1 (signup re-arch): household-level external proof token for the consent
    # charge — the $1 invoice's PaymentIntent id, stamped by the invoice.paid
    # webhook. Under-13 member profiles copy this onto their own
    # coppa_verification_ref at creation (commit-setup / inheritance), so the
    # kid rows carry a real charge ref instead of the "" / "household_inherited"
    # placeholder. Additive, blank default — Profile already has this field.
    coppa_verification_ref = models.CharField(max_length=255, blank=True, default="")

    # Stamped when the parent completes (or explicitly skips through) the
    # post-signup onboarding setup flow — chore setup, reward setup,
    # allowance setup. Households created before this field existed are
    # backfilled to created_at by the migration so they don't get funneled
    # back through onboarding.
    onboarding_completed_at = models.DateTimeField(null=True, blank=True)

    # IANA timezone (e.g. "America/New_York"), reported by the client device on
    # launch/login (last-write-wins). Phase-2 time-based notifications
    # (Daily Check-In / Overdue / Reward Due) compute local-today, local-now,
    # and the morning send-hour against this. Defaults to "UTC" so jobs are
    # safe before any device has reported. NOTE: deliberately NOT consulted by
    # generate_chore_instances or the chore evaluator — those stay UTC-day.
    timezone = models.CharField(max_length=64, default="UTC")

    # UR #3: True once a parent has set the timezone manually via
    # PATCH /household/ — the device auto-capture (POST /household/timezone/,
    # fired on every login) is server-side SKIPPED from then on so a manual
    # pin can't be clobbered by the next login's Intl report.
    timezone_manually_set = models.BooleanField(default=False)

    # UR #3: household-local hour (0-23) the hourly send_daily_checkin job
    # fires at. Hour-only by design — the scheduler tick is hourly. Consumed
    # EXCLUSIVELY by notification scheduling (household_now comparison);
    # never by chore/allowance day-math (see the timezone note above).
    daily_checkin_hour = models.PositiveSmallIntegerField(default=8, validators=[MaxValueValidator(23)])

    class Meta:
        db_table = "households"

    def __str__(self) -> str:
        return self.name

    def set_master_pin(self, raw_pin: str) -> None:
        if not (4 <= len(raw_pin) <= 6) or not raw_pin.isdigit():
            raise ValueError("Master PIN must be 4-6 digits.")
        # D-4: the master PIN and a parent's personal PIN must differ — a
        # personal PIN is the parent's own key; equal to the master it would
        # be a second copy of it. Checked both ways (see Profile.set_pin).
        if self.pk and any(p.check_pin(raw_pin) for p in self.profiles.filter(role=Profile.Role.ADMIN).exclude(pin="")):
            raise ValueError(MASTER_PIN_SAME_AS_PERSONAL)
        self.master_pin = make_password(raw_pin)

    def check_master_pin(self, raw_pin: str) -> bool:
        return check_password(raw_pin, self.master_pin)

    def pin_lock_remaining(self) -> int:
        """Seconds until PIN verification unlocks; 0 when not locked."""
        if self.pin_locked_until is None:
            return 0
        remaining = (self.pin_locked_until - timezone.now()).total_seconds()
        return max(0, math.ceil(remaining))

    def register_pin_failure(self) -> None:
        """Record a failed PIN verify and apply an escalating lockout once the
        threshold is crossed. Shared by master-PIN + profile-PIN verify.

        The increment is an atomic ``F()`` expression + ``refresh_from_db`` so
        concurrent wrong-PIN requests can't each read a stale counter and clobber
        it back to 1 — that race would let an attacker holding the household JWT
        keep the count under threshold and dodge the lockout (SECURITY_SWEEP #3).
        Mirrors the atomic pattern in ``HouseholdView.patch`` / allowance ``pay``.
        """
        type(self).objects.filter(pk=self.pk).update(pin_failed_attempts=models.F("pin_failed_attempts") + 1)
        self.refresh_from_db(fields=["pin_failed_attempts"])
        if self.pin_failed_attempts >= PIN_FAILURE_THRESHOLD:
            over = self.pin_failed_attempts - PIN_FAILURE_THRESHOLD
            seconds = min(PIN_LOCKOUT_BASE_SECONDS * (2**over), PIN_LOCKOUT_MAX_SECONDS)
            self.pin_locked_until = timezone.now() + timedelta(seconds=seconds)
            type(self).objects.filter(pk=self.pk).update(pin_locked_until=self.pin_locked_until)

    def register_pin_success(self) -> None:
        """Clear the failure counter + lockout after a correct PIN."""
        if self.pin_failed_attempts or self.pin_locked_until is not None:
            self.pin_failed_attempts = 0
            self.pin_locked_until = None
            self.save(update_fields=["pin_failed_attempts", "pin_locked_until"])


class Profile(models.Model):
    """A person in the household — parent (admin) or child (member)."""

    class Role(models.TextChoices):
        ADMIN = "admin", "Admin (Parent)"
        MEMBER = "member", "Member (Child)"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    household = models.ForeignKey(Household, on_delete=models.CASCADE, related_name="profiles")

    # Identity
    name = models.CharField(max_length=50)
    avatar_url = models.URLField(blank=True, default="")
    avatar_color = models.CharField(max_length=9, blank=True, default="")
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.MEMBER)
    date_of_birth = models.DateField(null=True, blank=True)

    # COPPA
    class VerificationMethod(models.TextChoices):
        NONE = "none", "None"
        STRIPE_CHARGE = "stripe_charge", "Stripe Refunded Charge"
        KNOWLEDGE_BASED = "knowledge_based", "Knowledge-Based Auth"
        GOVT_ID = "govt_id", "Government ID + Facial Match"
        SIGNED_FORM = "signed_form", "Signed Consent Form"

    coppa_consent_given = models.BooleanField(default=False)
    coppa_consent_date = models.DateTimeField(null=True, blank=True)
    coppa_verification_method = models.CharField(
        max_length=32,
        choices=VerificationMethod.choices,
        default=VerificationMethod.NONE,
        help_text="How parental consent was verified (FTC VPC method).",
    )
    coppa_verification_ref = models.CharField(
        max_length=255,
        blank=True,
        default="",
        help_text="External proof token — e.g. Stripe PaymentIntent ID.",
    )
    # 2025 COPPA amendment: separate consent required for third-party disclosure
    consent_third_party_disclosure = models.BooleanField(
        default=False,
        help_text="Parent consented to disclosing child PI to non-integral third parties.",
    )

    # Gamification
    total_xp = models.PositiveIntegerField(default=0)
    current_level = models.PositiveIntegerField(default=1)
    points_balance = models.PositiveIntegerField(default=0)

    # Allowance (per-profile override, household config in allowance app)
    allowance_amount = models.PositiveIntegerField(default=0)

    # PIN gate (optional per-profile)
    pin = models.CharField(max_length=128, blank=True, default="")

    # Notification UX
    notifications_enabled = models.BooleanField(default=True)
    has_seen_notification_prompt = models.BooleanField(default=False)
    # Counts dismissals of the OS-permission prompt on profile-select. Single
    # re-prompt rule: 0 = never asked, 1 = dismissed once (re-prompt allowed
    # after 14d), 2+ = stop asking.
    notification_prompt_count = models.PositiveIntegerField(default=0)
    notification_prompt_dismissed_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "profiles"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(
                fields=["household", "name"],
                condition=models.Q(is_active=True),
                name="unique_active_profile_name_per_household",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.household.name})"

    @property
    def has_pin_set(self) -> bool:
        return bool(self.pin)

    @property
    def is_admin(self) -> bool:
        return self.role == self.Role.ADMIN

    @property
    def is_under_13(self) -> bool:
        if not self.date_of_birth:
            return False
        today = date.today()
        age = today.year - self.date_of_birth.year
        if (today.month, today.day) < (self.date_of_birth.month, self.date_of_birth.day):
            age -= 1
        return age < 13

    def set_pin(self, raw_pin: str) -> None:
        if not raw_pin:
            self.pin = ""
            return
        if len(raw_pin) != 4 or not raw_pin.isdigit():
            raise ValueError("Profile PIN must be 4 digits.")
        if self.role == Profile.Role.ADMIN and self.household_id and self.household.check_master_pin(raw_pin):
            raise ValueError(PERSONAL_PIN_SAME_AS_MASTER)  # D-4
        self.pin = make_password(raw_pin)

    def check_pin(self, raw_pin: str) -> bool:
        if not self.pin:
            return True
        return check_password(raw_pin, self.pin)
