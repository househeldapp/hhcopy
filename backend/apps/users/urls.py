from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from .views import (
    HouseholdView,
    LoginView,
    LogoutView,
    MeView,
    ProfileViewSet,
    RegisterView,
    VerifyMasterPinView,
)

router = DefaultRouter()
router.register(r"profiles", ProfileViewSet, basename="profile")

urlpatterns = [
    path("auth/register/", RegisterView.as_view(), name="auth-register"),
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/refresh/", TokenRefreshView.as_view(), name="auth-refresh"),
    path("auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("auth/me/", MeView.as_view(), name="auth-me"),
    path("household/", HouseholdView.as_view(), name="household"),
    path("household/verify-master-pin/", VerifyMasterPinView.as_view(), name="verify-master-pin"),
    path("", include(router.urls)),
]
