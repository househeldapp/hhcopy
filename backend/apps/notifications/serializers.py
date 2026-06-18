from __future__ import annotations

from rest_framework import serializers

from .models import DeviceToken, Notification


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = [
            "id",
            "profile",
            "type",
            "title",
            "body",
            "data",
            "is_read",
            "read_at",
            "created_at",
        ]
        read_only_fields = ["id", "read_at", "created_at"]


class DeviceTokenSerializer(serializers.ModelSerializer):
    class Meta:
        model = DeviceToken
        fields = ["id", "profile", "token", "platform", "is_active", "created_at", "last_used"]
        read_only_fields = ["id", "created_at", "last_used"]
        # Registration is an idempotent UPSERT (DeviceTokenViewSet.create handles
        # ownership, cross-household dedup, and reactivation). Drop DRF's
        # auto-generated unique validators so a re-register or a cross-household
        # token hand-off isn't rejected at validation before the view can upsert.
        # The DB constraints (unique_profile_token, unique_active_token) remain
        # the source of truth.
        validators: list = []
        extra_kwargs: dict = {"token": {"validators": []}}
