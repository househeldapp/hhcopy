from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AccountDeletionView,
    ConsentAuditEntryViewSet,
    ProfileDataExportView,
    ProfileDeletionView,
    ThirdPartyDisclosureConsentView,
    VPCCheckoutView,
    VPCConfirmView,
    VPCInitiateView,
    stripe_webhook,
)

router = DefaultRouter()
router.register(r"audit-log", ConsentAuditEntryViewSet, basename="consent-audit")

urlpatterns = [
    # VPC
    path("vpc/initiate/", VPCInitiateView.as_view(), name="vpc-initiate"),
    path("vpc/checkout/", VPCCheckoutView.as_view(), name="vpc-checkout"),
    path("vpc/confirm/", VPCConfirmView.as_view(), name="vpc-confirm"),
    # Stripe webhook (no auth, verified via signature)
    path("stripe-webhook/", stripe_webhook, name="stripe-webhook"),
    # Parent data rights
    path(
        "profiles/<uuid:profile_id>/data-export/",
        ProfileDataExportView.as_view(),
        name="profile-data-export",
    ),
    path(
        "profiles/<uuid:profile_id>/delete/",
        ProfileDeletionView.as_view(),
        name="profile-delete",
    ),
    path(
        "profiles/<uuid:profile_id>/third-party-disclosure/",
        ThirdPartyDisclosureConsentView.as_view(),
        name="profile-third-party-disclosure",
    ),
    # Full account/household deletion (Apple 5.1.1(v) + CCPA/GDPR erasure)
    path(
        "account/delete/",
        AccountDeletionView.as_view(),
        name="account-delete",
    ),
    # Audit log
    path("", include(router.urls)),
]
