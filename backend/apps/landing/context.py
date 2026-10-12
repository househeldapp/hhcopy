"""Template context shared by every page that renders the landing chrome.

`landing/base.html` reads `support_email`, `privacy_email` and `company_name`
in its footer; `_docs_shell.html` inherits that footer. Any view that renders a
template extending either one must supply these, or the footer silently loses
its contact links.

Extracted from `BaseLandingView` so the password-reset pages — which are
Django `auth_views`, not landing views, but extend the same shell — can share
one definition instead of maintaining a parallel copy that drifts.
"""

from __future__ import annotations

from typing import Any

from django.conf import settings


def landing_context() -> dict[str, Any]:
    """Settings-backed context for the shared landing header/footer."""
    return {
        "support_email": getattr(settings, "SUPPORT_EMAIL", "support@househeld.app"),
        "privacy_email": getattr(settings, "PRIVACY_EMAIL", "privacy@househeld.app"),
        "company_name": getattr(settings, "COMPANY_NAME", "HouseHeld LLC"),
        "company_legal_name": getattr(settings, "COMPANY_LEGAL_NAME", "House Held LLC"),
        "company_address": getattr(settings, "COMPANY_ADDRESS", ""),
        "privacy_policy_version": getattr(settings, "PRIVACY_POLICY_VERSION", "1.0.0"),
        # Store badges (landing/_store_badges.html). An empty Play URL hides
        # that badge — see GOOGLE_PLAY_URL in settings.
        "app_store_url": getattr(settings, "APP_STORE_URL", ""),
        "google_play_url": getattr(settings, "GOOGLE_PLAY_URL", ""),
    }
