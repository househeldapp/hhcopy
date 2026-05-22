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
    # QA Wave 3 Phase 3 B6: when True, the view adds the one-time $1
    # trial-fee line item (from settings.STRIPE_PRICE_ID_TRIAL_FEE) so
    # the Checkout session bills $1 upfront alongside the recurring
    # price with a 7-day trial. Default False preserves the legacy
    # single-line-item checkout for any existing callers (re-subscribe
    # flow, etc.).
    with_trial_fee = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        if not attrs.get("plan_id") and not attrs.get("stripe_price_id"):
            raise serializers.ValidationError("Provide either plan_id or stripe_price_id.")
        return attrs
