from __future__ import annotations

from django.urls import path

from .views import (
    HomeView,
    ManageSubscriptionView,
    ParentRightsView,
    PrivacyView,
    SupportView,
    TermsView,
)

app_name = "landing"

urlpatterns = [
    path("", HomeView.as_view(), name="home"),
    path("privacy/", PrivacyView.as_view(), name="privacy"),
    path("terms/", TermsView.as_view(), name="terms"),
    path("support/", SupportView.as_view(), name="support"),
    path("parent-rights/", ParentRightsView.as_view(), name="parent-rights"),
    path("manage-subscription/", ManageSubscriptionView.as_view(), name="manage-subscription"),
]
