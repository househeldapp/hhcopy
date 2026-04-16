from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import DeviceTokenViewSet, NotificationViewSet

router = DefaultRouter()
router.register(r"device-tokens", DeviceTokenViewSet, basename="device-token")
router.register(r"", NotificationViewSet, basename="notification")

urlpatterns = [path("", include(router.urls))]
