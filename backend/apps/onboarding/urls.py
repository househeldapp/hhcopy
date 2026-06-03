from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import AnonymousSessionViewSet, SetupImageUploadView, SignupAndClaimView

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
    path("auth/signup-and-claim/", SignupAndClaimView.as_view(), name="auth-signup-and-claim"),
]
