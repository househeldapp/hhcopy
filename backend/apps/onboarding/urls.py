from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import AnonymousSessionViewSet, SignupAndClaimView

router = DefaultRouter()
router.register(r"anonymous-session", AnonymousSessionViewSet, basename="anonymous-session")

urlpatterns = [
    path("", include(router.urls)),
    path("auth/signup-and-claim/", SignupAndClaimView.as_view(), name="auth-signup-and-claim"),
]
