from __future__ import annotations

from datetime import UTC, datetime

from django.db import transaction
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.subscriptions.permissions import IsHouseholdEntitled
from apps.users.models import Profile
from apps.users.permissions import IsAdminProfile

from .models import DeviceToken, Notification
from .serializers import DeviceTokenSerializer, NotificationSerializer, SendNotificationSerializer
from .services import notify


class NotificationViewSet(viewsets.ModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = Notification.objects.filter(profile__household__owner=self.request.user)
        if profile_id := self.request.query_params.get("profile"):
            qs = qs.filter(profile_id=profile_id)
        if self.request.query_params.get("unread") == "true":
            qs = qs.filter(is_read=False)
        return qs

    # Generic create/update/destroy are unused by the app and were login-only
    # (a kid session could forge or delete household notifications). Reading,
    # mark-read and mark-all-read stay open to every profile; send() carries
    # its own admin gate.
    _ADMIN_ACTIONS = {"create", "update", "partial_update", "destroy"}

    def get_permissions(self):
        if self.action in self._ADMIN_ACTIONS:
            return [permission() for permission in (IsAuthenticated, IsAdminProfile)]
        return super().get_permissions()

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
        notification.read_at = datetime.now(UTC)
        notification.save(update_fields=["is_read", "read_at"])
        return Response(NotificationSerializer(notification).data)

    @action(detail=False, methods=["post"], url_path="mark-all-read")
    def mark_all_read(self, request: Request) -> Response:
        profile_id = request.data.get("profile")
        qs = self.get_queryset().filter(is_read=False)
        if profile_id:
            qs = qs.filter(profile_id=profile_id)
        qs.update(is_read=True, read_at=datetime.now(UTC))
        return Response({"updated": qs.count()})

    @action(
        detail=False,
        methods=["post"],
        url_path="send",
        permission_classes=[IsAuthenticated, IsAdminProfile, IsHouseholdEntitled],
    )
    def send(self, request: Request) -> Response:
        """Admin-composed one-shot notification to household members.

        Reuses the exact event-notification delivery (services.notify →
        Notification row + Expo push) — never a parallel push mechanism.
        Recipients with notifications disabled are skipped inside notify(),
        so ``sent`` reflects rows actually created. Admin-gated with the
        same discipline as chore/reward/allowance writes (X-Admin-Token +
        entitlement).
        """
        serializer = SendNotificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        profiles = Profile.objects.filter(household__owner=request.user, is_active=True)
        recipient_ids = data.get("recipients")
        if recipient_ids is not None:
            profiles = profiles.filter(id__in=recipient_ids)
            if profiles.count() != len(set(recipient_ids)):
                raise ValidationError({"recipients": "One or more recipients are not in your household."})

        sent = 0
        for profile in profiles:
            # The admin's composed title verbatim — the recipient-name prefix
            # convention is for per-person event notifications only.
            created = notify(
                profile,
                type=Notification.Type.CUSTOM_ALERT,
                title=data["title"],
                body=data.get("body", ""),
                data={"admin_composed": True},
                prefix_recipient_name=False,
            )
            if created is not None:
                sent += 1
        return Response({"sent": sent})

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
        with transaction.atomic():
            # An Expo push token is device/install-scoped and can be reused
            # across households (resold/handed-down device, or a second account
            # on the same phone). Retire only CROSS-household bindings: a prior
            # household stops receiving this device's pushes (SECURITY_SWEEP #1,
            # now enforced here rather than by a DB constraint), while profiles
            # in the registering household ACCUMULATE bindings — every family
            # member who uses the device stays push-reachable, which is what
            # lets Send Notification reach a recipient who wasn't last-active.
            DeviceToken.objects.filter(token=token_str, is_active=True).exclude(
                profile__household=profile.household
            ).update(is_active=False)
            token, _ = DeviceToken.objects.update_or_create(
                profile=profile,
                token=token_str,
                defaults={"platform": platform, "is_active": True},
            )
        return Response(DeviceTokenSerializer(token).data)

    @action(detail=False, methods=["post"], url_path="deregister")
    def deregister(self, request: Request) -> Response:
        """Retire this household's binding(s) of a token (logout deregister).

        Household-scoped via get_queryset — a caller can only deactivate tokens
        in their own household, never another's. Idempotent: deregistering an
        unknown/already-inactive token is a no-op 200. Closes the window where a
        prior owner's binding keeps receiving pushes after the device changes
        hands but before the new owner re-registers (SECURITY_SWEEP #1).
        """
        token_str = request.data.get("token")
        updated = 0
        if token_str:
            updated = self.get_queryset().filter(token=token_str, is_active=True).update(is_active=False)
        return Response({"deactivated": updated})
