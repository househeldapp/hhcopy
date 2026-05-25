"""HouseHeld URL Configuration"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.contrib.auth import views as auth_views
from django.http import JsonResponse
from django.urls import include, path, reverse_lazy
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from .feedback import FeedbackView


def health_check(request):  # noqa: ARG001
    return JsonResponse({"status": "ok"})


# Sprint D: Django's built-in password reset views (web-based reset flow).
# The mobile app links to /accounts/password_reset/ in its login screen for
# forgot-password. Email body + subject come from templates/emails/.
# The link in the email points to /accounts/reset/<uidb64>/<token>/ which
# renders a Django form for the new password (this is web-only — not deep
# linked into the app; users finish the flow in the browser and log back
# in with the new password). Templates use Django's defaults for the
# in-browser pages; only the EMAIL is custom-branded (matches the rest of
# Sprint D's transactional emails).
password_reset_urls = [
    path(
        "accounts/password_reset/",
        auth_views.PasswordResetView.as_view(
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
        auth_views.PasswordResetDoneView.as_view(),
        name="password_reset_done",
    ),
    path(
        "accounts/reset/<uidb64>/<token>/",
        auth_views.PasswordResetConfirmView.as_view(
            success_url=reverse_lazy("password_reset_complete"),
        ),
        name="password_reset_confirm",
    ),
    path(
        "accounts/reset/done/",
        auth_views.PasswordResetCompleteView.as_view(),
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
    path("api/feedback/", FeedbackView.as_view(), name="feedback"),
    # Password reset (web flow) — Sprint D
    *password_reset_urls,
    # Landing pages (home, privacy, terms, support, parent-rights) — mount last
    path("", include("apps.landing.urls")),
]

# Serve media files in development
if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
