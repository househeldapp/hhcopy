from __future__ import annotations

from datetime import datetime, timezone

from django.shortcuts import get_object_or_404
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.users.models import Profile

from .models import DeviceToken, Notification
from .serializers import DeviceTokenSerializer, NotificationSerializer


class NotificationViewSet(viewsets.ModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = Notification.objects.filter(profile__household__owner=self.request.user)
        if (profile_id := self.request.query_params.get("profile")):
            qs = qs.filter(profile_id=profile_id)
        if self.request.query_params.get("unread") == "true":
            qs = qs.filter(is_read=False)
        return qs

    def perform_create(self, serializer):
        profile = serializer.validated_data["profile"]
        if profile.household.owner_id != self.request.user.id:
            from rest_framework.exceptions import ValidationError

            raise ValidationError("Profile not in your household.")
        serializer.save()

    @action(detail=True, methods=["post"], url_path="mark-read")
    def mark_read(self, request: Request, pk=None) -> Response:
        notification = self.get_object()
        notification.is_read = True
        notification.read_at = datetime.now(timezone.utc)
        notification.save(update_fields=["is_read", "read_at"])
        return Response(NotificationSerializer(notification).data)

    @action(detail=False, methods=["post"], url_path="mark-all-read")
    def mark_all_read(self, request: Request) -> Response:
        profile_id = request.data.get("profile")
        qs = self.get_queryset().filter(is_read=False)
        if profile_id:
            qs = qs.filter(profile_id=profile_id)
        qs.update(is_read=True, read_at=datetime.now(timezone.utc))
        return Response({"updated": qs.count()})

    @action(detail=False, methods=["get"], url_path="unread-count")
    def unread_count(self, request: Request) -> Response:
        profile_id = request.query_params.get("profile")
        qs = self.get_queryset().filter(is_read=False)
        if profile_id:
            qs = qs.filter(profile_id=profile_id)
        return Response({"count": qs.count()})


class DeviceTokenViewSet(viewsets.ModelViewSet):
    """Register/deregister Expo push tokens."""

    serializer_class = DeviceTokenSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "delete", "head", "options"]

    def get_queryset(self):
        return DeviceToken.objects.filter(profile__household__owner=self.request.user)

    def create(self, request: Request, *args, **kwargs) -> Response:
        """Upsert — register (profile, token); reactivates if previously deactivated."""
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = serializer.validated_data["profile"]
        if profile.household.owner_id != request.user.id:
            from rest_framework.exceptions import ValidationError

            raise ValidationError("Profile not in your household.")
        token_str = serializer.validated_data["token"]
        platform = serializer.validated_data["platform"]
        token, _ = DeviceToken.objects.update_or_create(
            profile=profile,
            token=token_str,
            defaults={"platform": platform, "is_active": True},
        )
        return Response(DeviceTokenSerializer(token).data)
