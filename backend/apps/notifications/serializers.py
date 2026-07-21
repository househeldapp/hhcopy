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


class SendNotificationSerializer(serializers.Serializer):
    """POST /notifications/send/ — admin-composed one-shot message.

    ``recipients`` omitted/null = all active household members. An explicit
    empty list is a caller mistake, not "all" — rejected (allow_empty=False)
    so a UI bug can't accidentally broadcast.
    """

    title = serializers.CharField(max_length=100)
    body = serializers.CharField(allow_blank=True, required=False, default="")
    recipients = serializers.ListField(
        child=serializers.UUIDField(), required=False, allow_null=True, allow_empty=False
    )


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
