from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import AnonymousSessionViewSet

router = DefaultRouter()
router.register(r"anonymous-session", AnonymousSessionViewSet, basename="anonymous-session")

urlpatterns = [
    path("", include(router.urls)),
]
