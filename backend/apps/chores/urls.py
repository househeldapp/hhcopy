from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    ChoreInstanceViewSet,
    ChoreViewSet,
    GenerateInstancesView,
    UploadPhotoView,
)

router = DefaultRouter()
router.register(r"instances", ChoreInstanceViewSet, basename="chore-instance")
router.register(r"", ChoreViewSet, basename="chore")

urlpatterns = [
    # Custom paths must precede the empty-prefix chore router; otherwise the
    # router would interpret them as chore PK lookups.
    path(
        "generate-instances/",
        GenerateInstancesView.as_view(),
        name="generate-instances",
    ),
    path("upload-photo/", UploadPhotoView.as_view(), name="upload-photo"),
    path("", include(router.urls)),
]
