from __future__ import annotations

from typing import Any

from django.conf import settings
from django.views.generic import RedirectView, TemplateView

from .context import landing_context


class BaseLandingView(TemplateView):
    def get_context_data(self, **kwargs):
        ctx = super().get_context_data(**kwargs)
        ctx.update(landing_context())
        return ctx


class ExternalLegalRedirectView(RedirectView):
    """302 to a legal document hosted outside this app (iubenda).

    The route is kept — the mobile app links to it
    (``mobile/src/constants/urls.ts``), the site footer reverses it, and the App
    Store Connect privacy field points at it — so it must not 404. Only the
    *content* moves out, which retires the local copy as a drift source.

    ``permanent = False`` (302) is deliberate: a 301 is cached aggressively by
    browsers and by Apple's tooling, and would strand us if these ever need to
    come back in-house.

    The URL is resolved per-request from settings rather than bound at import
    time, so an env override takes effect on restart without a code change and
    tests can use ``override_settings``.
    """

    permanent = False
    setting_name: str = ""

    def get_redirect_url(self, *args: Any, **kwargs: Any) -> str:
        url = getattr(settings, self.setting_name, "")
        if not url:
            raise RuntimeError(f"{self.setting_name} is not configured; cannot redirect legal route.")
        return str(url)


class HomeView(BaseLandingView):
    template_name = "landing/home.html"


class PrivacyView(ExternalLegalRedirectView):
    """/privacy/ → the canonical iubenda privacy policy."""

    setting_name = "LEGAL_PRIVACY_URL"


class TermsView(ExternalLegalRedirectView):
    """/terms/ → the canonical iubenda terms & conditions."""

    setting_name = "LEGAL_TERMS_URL"


class SupportView(BaseLandingView):
    template_name = "landing/support.html"


class ParentRightsView(BaseLandingView):
    template_name = "landing/parent_rights.html"


class DeleteAccountView(BaseLandingView):
    """/delete-account/ — the "Delete account URL" Google Play's Data safety
    declaration requires.

    Play mandates a *web* page (in-app deletion alone does not satisfy the
    form) which names the app or developer, prominently shows the steps to
    request deletion, and states what is deleted, what is kept, and any
    additional retention period. It is displayed permanently on the store
    listing, so it is a published commitment, not marketing copy.

    No extra context: the template needs only ``company_name`` and
    ``privacy_email``, both of which ``landing_context()`` already supplies via
    ``BaseLandingView``.
    """

    template_name = "landing/delete_account.html"


class ManageSubscriptionView(BaseLandingView):
    """/manage-subscription/ — where the trial-ending email now points.

    That email used to link at ``PAYMENT_WEBSITE_URL``, which is the Vercel
    Expo web export. That build exists to serve the Stripe payment-return
    bounce, not as an authentication surface, so "Manage subscription" landed
    people on a login screen nobody scoped — and one where a capitalised email
    silently failed (BRYSON_FIVE_REPORTS_RECON §3).

    ``PAYMENT_WEBSITE_URL`` itself is deliberately NOT changed: it still builds
    the Stripe success/cancel return URLs in ``subscriptions/views.py``.
    Repointing it would break the bounce this page is replacing.
    """

    template_name = "landing/manage_subscription.html"

    def get_context_data(self, **kwargs):
        ctx = super().get_context_data(**kwargs)
        ctx["app_store_url"] = settings.APP_STORE_URL
        return ctx
