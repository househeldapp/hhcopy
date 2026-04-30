from __future__ import annotations

from rest_framework import serializers

from .models import AllowanceConfig, AllowancePayment, PointAdjustment, PointTransaction


class AllowanceConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = AllowanceConfig
        fields = [
            "id",
            "household",
            "period",
            "day_of_week",
            "day_of_month",
            "monthly_days",
            "custom_rules",
            "auto_payout",
            "per_user_amounts",
            "last_payment_date",
        ]
        read_only_fields = ["id", "household"]


class AllowancePaymentSerializer(serializers.ModelSerializer):
    profile_name = serializers.CharField(source="profile.name", read_only=True)

    class Meta:
        model = AllowancePayment
        fields = [
            "id",
            "profile",
            "profile_name",
            "amount",
            "status",
            "period_label",
            "processed_by",
            "created_at",
            "processed_at",
        ]
        read_only_fields = ["id", "status", "processed_by", "created_at", "processed_at"]


class PointAdjustmentSerializer(serializers.ModelSerializer):
    profile_name = serializers.CharField(source="profile.name", read_only=True)

    class Meta:
        model = PointAdjustment
        fields = [
            "id",
            "profile",
            "profile_name",
            "amount",
            "reason",
            "created_by",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]


class PointTransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = PointTransaction
        fields = [
            "id",
            "profile",
            "type",
            "description",
            "amount",
            "reference_id",
            "created_at",
        ]
        read_only_fields = fields
