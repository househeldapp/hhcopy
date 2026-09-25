from __future__ import annotations

from django.urls import path

from .views import (
    AndroidLinkTokenView,
    AppleAccountTokenView,
    AppleClientErrorView,
    AppleSyncView,
    CancelPlanChangeView,
    CancelSubscriptionView,
    CheckoutHandoffRedeemView,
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
    # ★ Unauthenticated by design — the caller is a browser Play just opened,
    # mid-payment, with no session to speak of. See the view docstring.
    path(
        "checkout-handoff/redeem/",
        CheckoutHandoffRedeemView.as_view(),
        name="subscription-checkout-handoff-redeem",
    ),
    path(
        "android-link-token/",
        AndroidLinkTokenView.as_view(),
        name="subscription-android-link-token",
    ),
    # ★ Minted once per household, passed to StoreKit at purchase so Apple can
    # echo it back on every notification for that series. Without it a first
    # purchase has nothing to bind to — see the view docstring.
    path(
        "apple/account-token/",
        AppleAccountTokenView.as_view(),
        name="subscription-apple-account-token",
    ),
    # Client-triggered verification: restore-purchases, and the first-purchase
    # race the webhook cannot resolve on its own.
    path("apple/sync/", AppleSyncView.as_view(), name="subscription-apple-sync"),
    # ★ D17. The ONLY production diagnostic the purchase path has — mobile
    # telemetry is a no-op shim, so without this a repeat of rejection 7 is as
    # unreadable as rejection 7 was. Path must stay exactly this: the client
    # posts to `/api/subscriptions/apple/client-error/` from inside a shipped
    # binary and cannot be corrected by an OTA if it 404s.
    path(
        "apple/client-error/",
        AppleClientErrorView.as_view(),
        name="subscription-apple-client-error",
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
