from __future__ import annotations

from django.urls import path

from .views import (
    AndroidLinkTokenView,
    CancelPlanChangeView,
    CancelSubscriptionView,
    CheckoutSessionView,
    MySubscriptionView,
    PlanListView,
    ResumeSubscriptionView,
    SwitchPlanView,
    TransactionListView,
    apple_notifications_webhook,
    stripe_webhook,
)

urlpatterns = [
    path("plans/", PlanListView.as_view(), name="subscription-plans"),
    path("me/", MySubscriptionView.as_view(), name="subscription-me"),
    path("checkout/", CheckoutSessionView.as_view(), name="subscription-checkout"),
    path(
        "android-link-token/",
        AndroidLinkTokenView.as_view(),
        name="subscription-android-link-token",
    ),
    path("cancel/", CancelSubscriptionView.as_view(), name="subscription-cancel"),
    path("resume/", ResumeSubscriptionView.as_view(), name="subscription-resume"),
    path("switch-plan/", SwitchPlanView.as_view(), name="subscription-switch-plan"),
    path(
        "cancel-plan-change/",
        CancelPlanChangeView.as_view(),
        name="subscription-cancel-plan-change",
    ),
    path("transactions/", TransactionListView.as_view(), name="subscription-transactions"),
    path("webhook/", stripe_webhook, name="subscription-webhook"),
    # ★ Apple App Store Server Notifications V2. Authenticated by the JWS
    # signature, not a shared secret — see the view docstring. This URL goes
    # into App Store Connect (separately for Production and Sandbox).
    path(
        "apple/notifications/",
        apple_notifications_webhook,
        name="subscription-apple-notifications",
    ),
]
