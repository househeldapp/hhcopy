"""HouseHeld URL Configuration"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path, reverse_lazy
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.users.password_reset_views import (
    BrandedPasswordResetCompleteView,
    BrandedPasswordResetConfirmView,
    BrandedPasswordResetDoneView,
    BrandedPasswordResetView,
)


def health_check(request):  # noqa: ARG001
    return JsonResponse({"status": "ok"})


# Account password reset — the web-based flow (Sprint D), now surfaced.
#
# The mobile login screen's "Forgot password?" link opens
# /accounts/password_reset/ in the browser (mobile/src/constants/urls.ts →
# PASSWORD_RESET_URL). It is the ONLY route back in for a parent who has
# forgotten their password, which also makes it a COPPA-rights path: without
# it a locked-out parent cannot export or delete their child's data, or cancel
# a subscription they're still being billed for.
#
# Flow: request form → "check your email" → the emailed link lands on
# /accounts/reset/<uidb64>/<token>/ → new-password form → done. Web-only, not
# deep-linked back into the app; the parent finishes in the browser and signs
# in again with the new password.
#
# Views come from apps.users.password_reset_views rather than auth_views
# directly — they add landing-site branding, scoped throttling on both input
# steps, and refresh-token revocation on success. See that module.
#
# ★ Distinct from MASTER PIN recovery (RecoverMasterPinView /
# ConfirmMasterPinRecoveryView, native, in-app). Different secret.
password_reset_urls = [
    path(
        "accounts/password_reset/",
        BrandedPasswordResetView.as_view(
            email_template_name="emails/password_reset.txt",
            html_email_template_name="emails/password_reset.html",
            subject_template_name="emails/password_reset_subject.txt",
            success_url=reverse_lazy("password_reset_done"),
            extra_email_context={
                "support_email": settings.SUPPORT_EMAIL,
                "company_name": settings.COMPANY_NAME,
            },
        ),
        name="password_reset",
    ),
    path(
        "accounts/password_reset/done/",
        BrandedPasswordResetDoneView.as_view(),
        name="password_reset_done",
    ),
    path(
        "accounts/reset/<uidb64>/<token>/",
        BrandedPasswordResetConfirmView.as_view(
            success_url=reverse_lazy("password_reset_complete"),
        ),
        name="password_reset_confirm",
    ),
    path(
        "accounts/reset/done/",
        BrandedPasswordResetCompleteView.as_view(),
        name="password_reset_complete",
    ),
]


urlpatterns = [
    # Health check (for load balancer)
    path("health/", health_check, name="health-check"),
    # Django Admin
    path("admin/", admin.site.urls),
    # API Documentation
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    # API Endpoints
    path("api/", include("apps.users.urls")),
    path("api/chores/", include("apps.chores.urls")),
    path("api/gamification/", include("apps.gamification.urls")),
    path("api/rewards/", include("apps.rewards.urls")),
    path("api/allowance/", include("apps.allowance.urls")),
    path("api/notifications/", include("apps.notifications.urls")),
    path("api/compliance/", include("apps.compliance.urls")),
    path("api/subscriptions/", include("apps.subscriptions.urls")),
    path("api/", include("apps.onboarding.urls")),
    # Password reset (web flow) — Sprint D
    *password_reset_urls,
    # Landing pages (home, privacy, terms, support, parent-rights) — mount last
    path("", include("apps.landing.urls")),
]

# Serve media files in development
if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
