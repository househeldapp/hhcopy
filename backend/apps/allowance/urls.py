from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AllowanceConfigView,
    AllowancePaymentViewSet,
    PointAdjustmentViewSet,
    PointTransactionViewSet,
)

router = DefaultRouter()
router.register(r"payments", AllowancePaymentViewSet, basename="allowance-payment")
router.register(r"adjustments", PointAdjustmentViewSet, basename="point-adjustment")
router.register(r"transactions", PointTransactionViewSet, basename="point-transaction")

urlpatterns = [
    path("config/", AllowanceConfigView.as_view(), name="allowance-config"),
    path("", include(router.urls)),
]
