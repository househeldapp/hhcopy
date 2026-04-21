from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    BadgeAwardViewSet,
    BadgeTiersView,
    ChoreProgressViewSet,
    LeaderboardView,
    XPTransactionViewSet,
)

router = DefaultRouter()
router.register(r"progress", ChoreProgressViewSet, basename="chore-progress")
router.register(r"badges", BadgeAwardViewSet, basename="badge")
router.register(r"xp", XPTransactionViewSet, basename="xp-transaction")

urlpatterns = [
    path("leaderboard/", LeaderboardView.as_view(), name="leaderboard"),
    path("badge-tiers/", BadgeTiersView.as_view(), name="badge-tiers"),
    path("", include(router.urls)),
]
