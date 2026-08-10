from __future__ import annotations

from typing import Any

from django.conf import settings
from django.views.generic import RedirectView, TemplateView


class BaseLandingView(TemplateView):
    def get_context_data(self, **kwargs):
        ctx = super().get_context_data(**kwargs)
        ctx["support_email"] = getattr(settings, "SUPPORT_EMAIL", "support@househeld.app")
        ctx["privacy_email"] = getattr(settings, "PRIVACY_EMAIL", "privacy@househeld.app")
        ctx["company_name"] = getattr(settings, "COMPANY_NAME", "HouseHeld LLC")
        ctx["company_legal_name"] = getattr(settings, "COMPANY_LEGAL_NAME", "House Held LLC")
        ctx["company_address"] = getattr(settings, "COMPANY_ADDRESS", "")
        ctx["privacy_policy_version"] = getattr(settings, "PRIVACY_POLICY_VERSION", "1.0.0")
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
