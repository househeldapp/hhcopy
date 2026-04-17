from __future__ import annotations

from rest_framework import serializers

from .models import HouseholdSubscription, SubscriptionEvent, SubscriptionPlan


class SubscriptionPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = SubscriptionPlan
        fields = [
            "id",
            "stripe_price_id",
            "name",
            "description",
            "amount_cents",
            "currency",
            "interval",
            "features",
            "is_recommended",
            "is_active",
        ]


class HouseholdSubscriptionSerializer(serializers.ModelSerializer):
    plan = SubscriptionPlanSerializer(read_only=True)
    is_entitled = serializers.BooleanField(read_only=True)

    class Meta:
        model = HouseholdSubscription
        fields = [
            "id",
            "plan",
            "status",
            "is_entitled",
            "started_at",
            "trial_ends_at",
            "current_period_start",
            "current_period_end",
            "cancel_at_period_end",
            "canceled_at",
        ]


class SubscriptionEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = SubscriptionEvent
        fields = [
            "id",
            "type",
            "status",
            "description",
            "amount_cents",
            "currency",
            "occurred_at",
        ]


class CheckoutRequestSerializer(serializers.Serializer):
    plan_id = serializers.UUIDField(required=False)
    stripe_price_id = serializers.CharField(required=False)
    success_url = serializers.URLField(required=False, allow_blank=True)
    cancel_url = serializers.URLField(required=False, allow_blank=True)
    trial_days = serializers.IntegerField(required=False, min_value=0, max_value=90)

    def validate(self, attrs):
        if not attrs.get("plan_id") and not attrs.get("stripe_price_id"):
            raise serializers.ValidationError(
                "Provide either plan_id or stripe_price_id."
            )
        return attrs
