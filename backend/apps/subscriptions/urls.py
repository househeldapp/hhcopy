from __future__ import annotations

from django.urls import path

from .views import (
    CancelSubscriptionView,
    CheckoutSessionView,
    MySubscriptionView,
    PlanListView,
    ResumeSubscriptionView,
    SwitchPlanView,
    TransactionListView,
    stripe_webhook,
)

urlpatterns = [
    path("plans/", PlanListView.as_view(), name="subscription-plans"),
    path("me/", MySubscriptionView.as_view(), name="subscription-me"),
    path("checkout/", CheckoutSessionView.as_view(), name="subscription-checkout"),
    path("cancel/", CancelSubscriptionView.as_view(), name="subscription-cancel"),
    path("resume/", ResumeSubscriptionView.as_view(), name="subscription-resume"),
    path("switch-plan/", SwitchPlanView.as_view(), name="subscription-switch-plan"),
    path("transactions/", TransactionListView.as_view(), name="subscription-transactions"),
    path("webhook/", stripe_webhook, name="subscription-webhook"),
]
