from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import ChoreInstanceViewSet, ChoreViewSet

router = DefaultRouter()
router.register(r"instances", ChoreInstanceViewSet, basename="chore-instance")
router.register(r"", ChoreViewSet, basename="chore")

urlpatterns = [path("", include(router.urls))]
