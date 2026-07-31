from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CheckEmailView,
    CompleteOnboardingView,
    ConfirmMasterPinRecoveryView,
    HouseholdView,
    LoginView,
    LogoutView,
    MeView,
    ProfileAvatarUploadView,
    ProfileViewSet,
    RecoverMasterPinView,
    RegisterView,
    ReportTimezoneView,
    ResetDemoView,
    SafeTokenRefreshView,
    VerifyMasterPinView,
)

router = DefaultRouter()
router.register(r"profiles", ProfileViewSet, basename="profile")

urlpatterns = [
    path("auth/register/", RegisterView.as_view(), name="auth-register"),
    path("auth/check-email/", CheckEmailView.as_view(), name="auth-check-email"),
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/refresh/", SafeTokenRefreshView.as_view(), name="auth-refresh"),
    path("demo/reset/", ResetDemoView.as_view(), name="demo-reset"),
    path("auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("auth/me/", MeView.as_view(), name="auth-me"),
    path("household/", HouseholdView.as_view(), name="household"),
    path(
        "household/complete-onboarding/",
        CompleteOnboardingView.as_view(),
        name="household-complete-onboarding",
    ),
    path("household/timezone/", ReportTimezoneView.as_view(), name="household-timezone"),
    path("household/verify-master-pin/", VerifyMasterPinView.as_view(), name="verify-master-pin"),
    path(
        "household/recover-master-pin/",
        RecoverMasterPinView.as_view(),
        name="recover-master-pin",
    ),
    path(
        "household/confirm-master-pin-recovery/",
        ConfirmMasterPinRecoveryView.as_view(),
        name="confirm-master-pin-recovery",
    ),
    # Must precede the router include, else the profile detail route captures
    # "avatar-upload" as a pk (DRF's default lookup regex is [^/.]+).
    path("profiles/avatar-upload/", ProfileAvatarUploadView.as_view(), name="profile-avatar-upload"),
    path("", include(router.urls)),
]
