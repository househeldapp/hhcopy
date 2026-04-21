from __future__ import annotations

from rest_framework import serializers

from .models import Redemption, Reward


class RewardSerializer(serializers.ModelSerializer):
    class Meta:
        model = Reward
        fields = [
            "id",
            "household",
            "name",
            "description",
            "icon",
            "image_url",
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
            "created_at",
            "processed_at",
        ]
        read_only_fields = [
            "id",
            "points_spent",
            "status",
            "approved_by",
            "created_at",
            "processed_at",
        ]


class PurchaseSerializer(serializers.Serializer):
    reward_id = serializers.UUIDField()
    profile_id = serializers.UUIDField()
    scheduled_date = serializers.DateField(required=False, allow_null=True)
    scheduled_time = serializers.TimeField(required=False, allow_null=True)


class DenyRedemptionSerializer(serializers.Serializer):
    reason = serializers.CharField(allow_blank=True, required=False, default="")
