from __future__ import annotations

from rest_framework import serializers

from .models import AllowanceConfig, AllowancePayment, PointAdjustment, PointTransaction
from .services import compute_next_payment_date


class AllowanceConfigSerializer(serializers.ModelSerializer):
    # Computed, read-only: the next scheduled payout date derived from the
    # cadence (period + day_of_week / monthly_days / custom_rules) via the
    # shared recurrence evaluator. Replaces the naive frontend "+1 period"
    # computation so the displayed date honors the actual schedule.
    next_payment_date = serializers.SerializerMethodField()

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
            "next_payment_date",
            # Bryson #7: read-only — set only via pay-now's skip_next, and
            # already folded into next_payment_date by the service.
            "skip_next_until",
            # Sweep D-2: read-only — set by the model when auto-payout is
            # switched on; the payout job never pays a date before it.
            "auto_payout_since",
        ]
        read_only_fields = ["id", "household", "skip_next_until", "auto_payout_since"]

    def get_next_payment_date(self, obj: AllowanceConfig) -> str | None:
        next_date = compute_next_payment_date(obj)
        return next_date.isoformat() if next_date else None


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
            "is_early",
        ]
        read_only_fields = ["id", "status", "processed_by", "created_at", "processed_at", "is_early"]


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
