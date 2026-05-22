"""HouseHeld URL Configuration"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from .feedback import FeedbackView


def health_check(request):  # noqa: ARG001
    return JsonResponse({"status": "ok"})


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
    # Landing pages (home, privacy, terms, support, parent-rights) — mount last
    path("", include("apps.landing.urls")),
]

# Serve media files in development
if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
