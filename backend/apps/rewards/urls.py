from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import RedemptionViewSet, RewardViewSet

router = DefaultRouter()
router.register(r"redemptions", RedemptionViewSet, basename="redemption")
router.register(r"", RewardViewSet, basename="reward")

urlpatterns = [path("", include(router.urls))]
