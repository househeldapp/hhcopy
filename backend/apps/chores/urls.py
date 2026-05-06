from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import ChoreInstanceViewSet, ChoreViewSet, GenerateInstancesView

router = DefaultRouter()
router.register(r"instances", ChoreInstanceViewSet, basename="chore-instance")
router.register(r"", ChoreViewSet, basename="chore")

urlpatterns = [
    # Custom path must precede the empty-prefix chore router; otherwise
    # the router would interpret "generate-instances" as a chore PK lookup.
    path(
        "generate-instances/",
        GenerateInstancesView.as_view(),
        name="generate-instances",
    ),
    path("", include(router.urls)),
]
