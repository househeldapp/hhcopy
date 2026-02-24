"""HouseHeld URL Configuration"""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

urlpatterns = [
    # Django Admin
    path("admin/", admin.site.urls),
    # API Documentation
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    # API Endpoints
    path("api/users/", include("apps.users.urls")),
    path("api/chores/", include("apps.chores.urls")),
    path("api/gamification/", include("apps.gamification.urls")),
    path("api/rewards/", include("apps.rewards.urls")),
    path("api/notifications/", include("apps.notifications.urls")),
    path("api/subscriptions/", include("apps.subscriptions.urls")),
]

# Serve media files in development
if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)

    def trigger_error(request):  # noqa: ARG001
        _ = 1 / 0

    urlpatterns += [path("sentry-debug/", trigger_error)]
