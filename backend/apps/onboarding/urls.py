from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AnonymousSessionViewSet,
    CommitSetupView,
    SetupImageUploadView,
    SignupLiteView,
)

router = DefaultRouter()
router.register(r"anonymous-session", AnonymousSessionViewSet, basename="anonymous-session")

urlpatterns = [
    # Precedes the router include so "upload-image" isn't captured as a
    # session pk by the anonymous-session detail route.
    path(
        "anonymous-session/upload-image/",
        SetupImageUploadView.as_view(),
        name="setup-upload-image",
    ),
    path("", include(router.urls)),
    # R3 #2b: the legacy `auth/signup-and-claim/` route was removed. It stamped
    # coppa_consent_at optimistically (pre-charge) over an AllowAny surface; the
    # live flow is signup-lite → $1 charge → webhook stamp → commit-setup, which
    # makes "no child data before verified consent" true at the API level.
    path("auth/signup-lite/", SignupLiteView.as_view(), name="auth-signup-lite"),
    path("onboarding/commit-setup/", CommitSetupView.as_view(), name="onboarding-commit-setup"),
]
