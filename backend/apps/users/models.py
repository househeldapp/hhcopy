from __future__ import annotations

import uuid
from datetime import date

from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models


class UserManager(BaseUserManager["User"]):
    use_in_migrations = True

    def create_user(self, email: str, password: str | None = None, **extra_fields) -> User:
        if not email:
            raise ValueError("Email is required")
        email = self.normalize_email(email)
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

    # Stamped when the parent completes (or explicitly skips through) the
    # post-signup onboarding setup flow — chore setup, reward setup,
    # allowance setup. Households created before this field existed are
    # backfilled to created_at by the migration so they don't get funneled
    # back through onboarding.
    onboarding_completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "households"

    def __str__(self) -> str:
        return self.name

    def set_master_pin(self, raw_pin: str) -> None:
        if not (4 <= len(raw_pin) <= 6) or not raw_pin.isdigit():
            raise ValueError("Master PIN must be 4-6 digits.")
        self.master_pin = make_password(raw_pin)

    def check_master_pin(self, raw_pin: str) -> bool:
        return check_password(raw_pin, self.master_pin)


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
        self.pin = make_password(raw_pin)

    def check_pin(self, raw_pin: str) -> bool:
        if not self.pin:
            return True
        return check_password(raw_pin, self.pin)
