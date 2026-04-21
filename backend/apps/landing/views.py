from __future__ import annotations

from django.conf import settings
from django.views.generic import TemplateView


class BaseLandingView(TemplateView):
    def get_context_data(self, **kwargs):
        ctx = super().get_context_data(**kwargs)
        ctx["support_email"] = getattr(settings, "SUPPORT_EMAIL", "support@househeld.app")
        ctx["privacy_email"] = getattr(settings, "PRIVACY_EMAIL", "privacy@househeld.app")
        ctx["company_name"] = getattr(settings, "COMPANY_NAME", "HouseHeld LLC")
        ctx["privacy_policy_version"] = getattr(settings, "PRIVACY_POLICY_VERSION", "1.0.0")
        return ctx


class HomeView(BaseLandingView):
    template_name = "landing/home.html"


class PrivacyView(BaseLandingView):
    template_name = "landing/privacy.html"


class TermsView(BaseLandingView):
    template_name = "landing/terms.html"


class SupportView(BaseLandingView):
    template_name = "landing/support.html"


class ParentRightsView(BaseLandingView):
    template_name = "landing/parent_rights.html"
