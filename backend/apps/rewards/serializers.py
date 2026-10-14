from __future__ import annotations

from rest_framework import serializers

from apps.users.models import Household

from .image_storage import is_household_reward_image_key, signed_photo_url
from .models import Redemption, Reward


class RewardSerializer(serializers.ModelSerializer):
    # QA-7 PR-C: Reward.image_url now holds an S3 KEY (not a URL) — mirrors
    # the chore-photo pipeline. Reads return a signed URL minted on access;
    # writes accept the opaque key from /api/rewards/upload-image/ via the
    # write-only `image_key` field (source=image_url). The model field stays
    # a URLField at the DB (varchar) — its validators never fire because
    # .save() doesn't call full_clean and we override the serializer field,
    # so NO migration is needed. NOTE: the field name `image_url` is a
    # misnomer (it holds a key); kept as-is for backward compat.
    image_url = serializers.SerializerMethodField()
    image_key = serializers.CharField(write_only=True, required=False, allow_blank=True, source="image_url")

    class Meta:
        model = Reward
        fields = [
            "id",
            "household",
            "name",
            "description",
            "icon",
            "image_url",
            "image_key",
            "assigned_users",
            "user_pricing",
            "limit_type",
            "limit_period",
            "limit_count",
            "requires_scheduling",
            "requires_approval",
            "is_active",
            "created_at",
        ]
        read_only_fields = ["id", "household", "created_at"]

    def get_image_url(self, obj) -> str | None:
        """Sign the stored S3 key on read (empty ⇒ null)."""
        return signed_photo_url(obj.image_url) if obj.image_url else None

    def validate(self, attrs):
        """Sweep S-17: a scheduled reward always needs a parent's approval.

        Every editor locks "Require approval" on while "Require scheduling" is
        on and says so, but the create defaults were scheduling ON + approval
        OFF — and a no-approval reward is fulfilled at purchase (Decision 3),
        so the kid got it instantly with no date and no parent. Coerce rather
        than reject: installed apps still send the old default.
        """
        attrs = super().validate(attrs)
        scheduling = attrs.get("requires_scheduling", getattr(self.instance, "requires_scheduling", False))
        approval = attrs.get("requires_approval", getattr(self.instance, "requires_approval", False))
        if scheduling and not approval:
            attrs["requires_approval"] = True
        return attrs

    def to_representation(self, instance):
        """Sweep S-17: report the EFFECTIVE approval flag.

        The installed app decides whether to show its schedule step from
        `requiresApproval && requiresScheduling`, so a stored scheduling-on /
        approval-off reward (pre-#801 rows, onboarding-created rows, the model
        defaults) skipped the step and was fulfilled instantly. Reporting
        `needs_approval` sends every installed client down the schedule-and-
        approve path with no data migration. The purchase view enforces the
        same rule server-side regardless of what any client sends.
        """
        data = super().to_representation(instance)
        if "requires_approval" in data:
            data["requires_approval"] = instance.needs_approval
        return data

    def validate_image_key(self, value):
        """Reject a reward-image key that isn't under THIS household's segment.

        Parity with ChoreSerializer.validate_photos (PR-SEC-1): without this, an
        admin could PATCH their reward's image_key to `rewards/{other}/…` (or any
        foreign key) and get_image_url would sign it on read, disclosing another
        household's image. Empty ⇒ allowed (clears the image). Fails closed if
        the view didn't supply household_id in context.
        """
        if not value:
            return value
        household_id = self.context.get("household_id")
        if household_id is None or not is_household_reward_image_key(value, household_id):
            raise serializers.ValidationError("Invalid image reference.")
        return value

    def validate_user_pricing(self, value):
        """Reject non-integer or non-positive prices (SECURITY_SWEEP #7).

        ``user_pricing`` maps a profile id (or "__all__") to a point cost that
        ``Reward.price_for`` feeds straight into the redemption debit. A negative
        price would *credit* the kid on redeem and a zero price is a free
        redemption — both incoherent, so every value must be a positive integer.
        """
        if not isinstance(value, dict):
            raise serializers.ValidationError("Pricing must be an object of {profile: points}.")
        for key, raw in value.items():
            try:
                price = int(raw)
            except (TypeError, ValueError) as exc:
                raise serializers.ValidationError(f"Price for '{key}' must be a whole number.") from exc
            if price <= 0:
                raise serializers.ValidationError(f"Price for '{key}' must be greater than 0.")
        return value

    def validate_name(self, value):
        # Mirrors ChoreSerializer.validate_name — surface a clean 400 before
        # the partial unique constraint raises IntegrityError.
        request = self.context.get("request")
        if request is None or not request.user.is_authenticated:
            return value
        household = Household.objects.filter(owner=request.user).first()
        if household is None:
            return value
        qs = Reward.objects.filter(household=household, name=value, is_active=True)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A reward with this name already exists in your household.")
        return value


class RedemptionSerializer(serializers.ModelSerializer):
    reward_name = serializers.CharField(source="reward.name", read_only=True)
    reward_icon = serializers.CharField(source="reward.icon", read_only=True)

    class Meta:
        model = Redemption
        fields = [
            "id",
            "reward",
            "reward_name",
            "reward_icon",
            "profile",
            "points_spent",
            "status",
            "scheduled_date",
            "scheduled_time",
            "approved_by",
            "denial_reason",
            "kid_comment",
            "created_at",
            "processed_at",
            "delivered_at",
        ]
        read_only_fields = [
            "id",
            "points_spent",
            "status",
            "approved_by",
            "kid_comment",
            "created_at",
            "processed_at",
            "delivered_at",
        ]


class PurchaseSerializer(serializers.Serializer):
    reward_id = serializers.UUIDField()
    profile_id = serializers.UUIDField()
    scheduled_date = serializers.DateField(required=False, allow_null=True)
    # Sweep S-18: the app sends the time it shows ("4:38 PM"); ISO-only parsing
    # rejected it (400), so a kid who picked a time could never redeem a
    # scheduled reward. Accept both; the fixed client sends "16:38".
    scheduled_time = serializers.TimeField(
        required=False, allow_null=True, input_formats=["iso-8601", "%I:%M %p", "%I:%M%p"]
    )
    # Bryson QA-B #2: optional kid note, displayed on the approval card.
    kid_comment = serializers.CharField(required=False, allow_blank=True, default="", max_length=500)


class DenyRedemptionSerializer(serializers.Serializer):
    reason = serializers.CharField(allow_blank=True, required=False, default="")
