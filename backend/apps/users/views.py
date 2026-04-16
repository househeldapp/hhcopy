from __future__ import annotations

from django.shortcuts import get_object_or_404
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import Household, Profile
from .serializers import (
    HouseholdSerializer,
    ProfileSerializer,
    RegisterSerializer,
    UserSerializer,
    VerifyMasterPinSerializer,
    VerifyProfilePinSerializer,
)


def _tokens_for(user) -> dict[str, str]:
    refresh = RefreshToken.for_user(user)
    return {"refresh": str(refresh), "access": str(refresh.access_token)}


class RegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(
            {"user": UserSerializer(user).data, "tokens": _tokens_for(user)},
            status=status.HTTP_201_CREATED,
        )


class LoginView(TokenObtainPairView):
    """Email+password login. Returns access + refresh + user payload."""

    permission_classes = [AllowAny]

    def post(self, request: Request, *args, **kwargs) -> Response:
        response = super().post(request, *args, **kwargs)
        if response.status_code == status.HTTP_200_OK:
            from django.contrib.auth import get_user_model

            User = get_user_model()
            user = User.objects.filter(email__iexact=request.data.get("email", "")).first()
            if user is not None:
                response.data["user"] = UserSerializer(user).data
        return response


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        refresh_token = request.data.get("refresh")
        if refresh_token:
            try:
                RefreshToken(refresh_token).blacklist()
            except Exception:
                pass
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        return Response(UserSerializer(request.user).data)


class HouseholdView(APIView):
    """Read the current user's household (includes all profiles)."""

    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        household = get_object_or_404(Household, owner=request.user)
        return Response(HouseholdSerializer(household).data)

    def patch(self, request: Request) -> Response:
        household = get_object_or_404(Household, owner=request.user)
        name = request.data.get("name")
        master_pin = request.data.get("master_pin")
        if name is not None:
            household.name = name
        if master_pin is not None:
            try:
                household.set_master_pin(master_pin)
            except ValueError as exc:
                return Response({"master_pin": [str(exc)]}, status=400)
        household.save()
        return Response(HouseholdSerializer(household).data)


class VerifyMasterPinView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = VerifyMasterPinSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        household = get_object_or_404(Household, owner=request.user)
        valid = household.check_master_pin(serializer.validated_data["master_pin"])
        return Response({"valid": valid})


class ProfileViewSet(viewsets.ModelViewSet):
    serializer_class = ProfileSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if not user.is_authenticated:
            return Profile.objects.none()
        return Profile.objects.filter(household__owner=user)

    def perform_create(self, serializer):
        household = get_object_or_404(Household, owner=self.request.user)
        serializer.save(household=household)

    def perform_destroy(self, instance):
        # Can't delete the last admin.
        if instance.role == Profile.Role.ADMIN:
            remaining_admins = (
                Profile.objects.filter(household=instance.household, role=Profile.Role.ADMIN)
                .exclude(pk=instance.pk)
                .count()
            )
            if remaining_admins == 0:
                raise PermissionDenied("Cannot delete the last admin profile.")
        instance.delete()

    @action(detail=True, methods=["post"], permission_classes=[permissions.IsAuthenticated])
    def verify_pin(self, request: Request, pk=None) -> Response:
        profile = self.get_object()
        serializer = VerifyProfilePinSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        valid = profile.check_pin(serializer.validated_data["pin"])
        return Response({"valid": valid})
