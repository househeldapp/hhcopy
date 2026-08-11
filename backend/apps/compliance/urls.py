from __future__ import annotations

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AccountDeletionView,
    ConsentAuditEntryViewSet,
    ConsentWithdrawalView,
    ProfileDataExportView,
    ProfileDeletionView,
    ThirdPartyDisclosureConsentView,
)

router = DefaultRouter()
router.register(r"audit-log", ConsentAuditEntryViewSet, basename="consent-audit")

urlpatterns = [
    # The per-child $0.50 VPC routes (vpc/initiate, vpc/checkout, vpc/confirm)
    # were retired here. VPC is the $1 charge on the signup Checkout session,
    # stamped by the invoice.paid webhook; these routes were unreachable from
    # the app but would still have charged a real card if called directly.
    # The Stripe webhook formerly here moved to /api/subscriptions/webhook/
    # (PAYMENTS_SWEEP #6 — one endpoint, one signing secret).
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
    # Consent withdrawal (delete semantics — matches the consent email's
    # "withdrawing consent removes the child's profile")
    path(
        "profiles/<uuid:profile_id>/withdraw-consent/",
        ConsentWithdrawalView.as_view(),
        name="profile-withdraw-consent",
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
