from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import RedemptionViewSet, RewardImageUploadView, RewardViewSet

router = DefaultRouter()
router.register(r"redemptions", RedemptionViewSet, basename="redemption")
router.register(r"", RewardViewSet, basename="reward")

urlpatterns = [
    # Must precede the r"" router include, else the reward detail route
    # captures "upload-image" as a pk.
    path("upload-image/", RewardImageUploadView.as_view(), name="reward-upload-image"),
    path("", include(router.urls)),
]
