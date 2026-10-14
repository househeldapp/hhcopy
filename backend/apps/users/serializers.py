from __future__ import annotations

from django.db import transaction
from rest_framework import serializers

from apps.allowance.models import earned_points_today
from apps.gamification.period_xp import period_progress_for

from .avatar_storage import is_household_avatar_key, signed_photo_url
from .models import PERSONAL_PIN_SAME_AS_MASTER, Household, Profile, User


def _set_pin_or_400(profile: Profile, raw_pin: str) -> None:
    """Profile.set_pin's ValueErrors (format; D-4 same-as-master) as a 400."""
    try:
        profile.set_pin(raw_pin)
    except ValueError as exc:
        raise serializers.ValidationError({"pin": [str(exc)]}) from exc


class ProfileSerializer(serializers.ModelSerializer):
    # Profile.avatar_url now holds an S3 KEY (not a URL) — mirrors the reward
    # image pipeline (rewards/serializers.py:12-19) and the chore-photo
    # pipeline before it. Reads return a signed URL minted on access; writes
    # accept the opaque key from /api/profiles/avatar-upload/ via the
    # write-only `avatar_key` field (source=avatar_url). The model field stays
    # a URLField at the DB (varchar) — its validators never fire because
    # .save() doesn't call full_clean and we override the serializer field, so
    # NO migration is needed. That URLField is exactly what broke the feature:
    # DRF auto-mapped it to a URLField and rejected every locally-picked
    # file:// URI with 400 "Enter a valid URL." NOTE: the field name
    # `avatar_url` is a misnomer (it holds a key); kept for backward compat.
    #
    # Deliberate difference from RewardSerializer.get_image_url, which returns
    # None when empty: this one returns "" so the long-standing
    # `avatar_url: string` response contract is unchanged (mobile's
    # ApiProfile.avatar_url is a non-nullable string and maps '' → null
    # itself, services/auth.ts:82).
    avatar_url = serializers.SerializerMethodField()
    avatar_key = serializers.CharField(write_only=True, required=False, allow_blank=True, source="avatar_url")
    has_pin_set = serializers.BooleanField(read_only=True)
    is_admin = serializers.BooleanField(read_only=True)
    pin = serializers.CharField(write_only=True, required=False, allow_blank=True, allow_null=True)
    # Smoke #4: points earned in the current UTC day, from the same
    # PointTransaction ledger that moves points_balance — the mobile
    # "+X today" reads this instead of its old client-side chore sum.
    earned_today = serializers.SerializerMethodField()
    # XP engine: effort-weighted completion for the CURRENTLY OPEN period.
    #
    # This is the feedback half of "feedback is separate from award". XP now
    # settles once a week, so without a live in-period value the progress
    # indicator would sit frozen for six days. Shape:
    #   {"numerator": int, "denominator": int, "period_start": "YYYY-MM-DD"}
    # Raw numerator/denominator rather than a float, so the client can render
    # "3 of 7" as well as a bar and never has to reverse a rounded ratio.
    period_progress = serializers.SerializerMethodField()

    class Meta:
        model = Profile
        fields = [
            "id",
            "household",
            "name",
            "avatar_url",
            "avatar_key",
            "avatar_color",
            "role",
            "date_of_birth",
            "coppa_consent_given",
            "coppa_consent_date",
            "coppa_verification_method",
            "consent_third_party_disclosure",
            "total_xp",
            "current_level",
            "points_balance",
            "earned_today",
            "period_progress",
            "allowance_amount",
            "notifications_enabled",
            "has_seen_notification_prompt",
            "notification_prompt_count",
            "notification_prompt_dismissed_at",
            "has_pin_set",
            "is_admin",
            "is_active",
            "created_at",
            "pin",
        ]
        read_only_fields = [
            "id",
            "household",
            "total_xp",
            "current_level",
            "points_balance",
            "created_at",
            "coppa_verification_method",
            "coppa_consent_date",
        ]

    def get_earned_today(self, obj: Profile) -> int:
        return earned_points_today(obj.pk)

    def get_period_progress(self, obj: Profile) -> dict:
        """Effort-weighted ratio for the open, household-local period.

        Computed live rather than cached: the numerator moves on every
        completion, which is the whole point of the field.
        """
        return period_progress_for(obj)

    def get_avatar_url(self, obj: Profile) -> str:
        """Sign the stored S3 key on read (empty ⇒ empty string, see above)."""
        return signed_photo_url(obj.avatar_url) if obj.avatar_url else ""

    def validate_avatar_key(self, value):
        """Reject an avatar key that isn't under THIS household's segment.

        Parity with RewardSerializer.validate_image_key and
        ChoreSerializer.validate_photos (PR-SEC-1): without this, an admin
        could PATCH a profile's avatar_key to `avatars/{other}/…` (or any
        foreign key) and get_avatar_url would sign it on read, disclosing a
        photograph of another household's child. Empty ⇒ allowed (clears the
        avatar). Fails CLOSED if the view didn't supply household_id in
        context.
        """
        if not value:
            return value
        household_id = self.context.get("household_id")
        if household_id is None or not is_household_avatar_key(value, household_id):
            raise serializers.ValidationError("Invalid image reference.")
        return value

    def create(self, validated_data):
        raw_pin = validated_data.pop("pin", "") or ""
        profile = Profile(**validated_data)
        if raw_pin:
            _set_pin_or_400(profile, raw_pin)
        profile.save()
        return profile

    def update(self, instance, validated_data):
        raw_pin = validated_data.pop("pin", None)
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        # After the role is applied, so D-4 judges the PIN against the role
        # the profile will actually have.
        if raw_pin is not None:
            _set_pin_or_400(instance, raw_pin or "")
        instance.save()
        return instance


class HouseholdSerializer(serializers.ModelSerializer):
    profiles = ProfileSerializer(many=True, read_only=True)

    class Meta:
        model = Household
        fields = [
            "id",
            "name",
            "created_at",
            "updated_at",
            "onboarding_completed_at",
            "timezone",
            "timezone_manually_set",
            "daily_checkin_hour",
            "profiles",
        ]
        # timezone/daily_checkin_hour are written via HouseholdView.patch's
        # explicit field handling (validation + the manually-set flip live
        # there), not through serializer writes — read-only here like `name`
        # isn't. UR #3.
        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
            "onboarding_completed_at",
            "timezone",
            "timezone_manually_set",
            "daily_checkin_hour",
        ]


class UserSerializer(serializers.ModelSerializer):
    household = HouseholdSerializer(read_only=True)

    class Meta:
        model = User
        fields = ["id", "email", "household"]
        read_only_fields = ["id", "household"]


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    household_name = serializers.CharField(max_length=100)
    master_pin = serializers.CharField(min_length=4, max_length=6)
    admin_profile_name = serializers.CharField(max_length=50)
    # Optional admin profile fields — when supplied, the admin profile is
    # created with them in a single atomic txn instead of a blank stub.
    admin_date_of_birth = serializers.DateField(required=False, allow_null=True)
    admin_avatar_color = serializers.CharField(required=False, allow_blank=True, max_length=16)
    admin_pin = serializers.CharField(required=False, allow_blank=True, max_length=6)

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        if User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return normalized

    def validate_master_pin(self, value: str) -> str:
        if not value.isdigit():
            raise serializers.ValidationError("Master PIN must be digits only.")
        return value

    def validate(self, attrs):
        # D-4: the parent's personal PIN can't be the master PIN.
        if attrs.get("admin_pin") and attrs["admin_pin"] == attrs.get("master_pin"):
            raise serializers.ValidationError({"admin_pin": [PERSONAL_PIN_SAME_AS_MASTER]})
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        user = User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
        )
        household = Household(owner=user, name=validated_data["household_name"])
        household.set_master_pin(validated_data["master_pin"])
        household.save()
        profile = Profile(
            household=household,
            name=validated_data["admin_profile_name"],
            role=Profile.Role.ADMIN,
            avatar_color=validated_data.get("admin_avatar_color", "") or "",
        )
        if validated_data.get("admin_date_of_birth"):
            profile.date_of_birth = validated_data["admin_date_of_birth"]
        admin_pin = validated_data.get("admin_pin") or ""
        if admin_pin:
            profile.set_pin(admin_pin)
        profile.save()
        return user


class VerifyMasterPinSerializer(serializers.Serializer):
    master_pin = serializers.CharField(min_length=4, max_length=6)


class VerifyProfilePinSerializer(serializers.Serializer):
    pin = serializers.CharField(min_length=4, max_length=4)


class SetInitialPinSerializer(serializers.Serializer):
    """Payload for the first-set PIN exemption: exactly the `pin` field,
    matching Profile.set_pin's 4-digit rule so an invalid PIN is a 400
    here instead of a 500 from the model's ValueError."""

    pin = serializers.RegexField(r"^\d{4}$", error_messages={"invalid": "PIN must be exactly 4 digits."})
