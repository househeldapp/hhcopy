"""/manage-subscription/ — the retargeted "Manage subscription" email link.

The trial-ending email used to point at ``PAYMENT_WEBSITE_URL`` (the Vercel
Expo web export), landing parents on a login screen that exists only to serve
the Stripe payment-return bounce. These pin the new target and, importantly,
that the bounce URL was not collaterally repointed.
"""

from __future__ import annotations

import pytest
from django.test import Client
from django.urls import reverse

pytestmark = pytest.mark.django_db


class TestManageSubscriptionPage:
    def test_renders(self):
        resp = Client().get(reverse("landing:manage-subscription"))
        assert resp.status_code == 200
        body = resp.content.decode()
        assert "Manage your subscription" in body
        # The instructions are the point of the page — they must name the path.
        assert "Subscription" in body
        assert "Cancel subscription" in body

    def test_links_the_app_store(self, settings):
        resp = Client().get(reverse("landing:manage-subscription"))
        assert settings.APP_STORE_URL in resp.content.decode()

    def test_offers_no_custom_scheme_link(self):
        """Universal Links are not configured and `househeld://` does not
        survive most email clients or work at all on desktop, so the page must
        not present a handoff that silently fails."""
        body = Client().get(reverse("landing:manage-subscription")).content.decode()
        assert "househeld://" not in body


class TestTrialEndingEmailTarget:
    def test_manage_url_is_the_landing_page_not_the_web_app(self, settings):
        from django.template.loader import render_to_string

        html = render_to_string(
            "emails/trial_ending.html",
            {
                "admin_name": "Sam",
                "days_remaining": 3,
                "trial_end_date": "August 30, 2026",
                "manage_url": settings.SUBSCRIPTION_MANAGE_URL,
                "support_email": settings.SUPPORT_EMAIL,
            },
        )
        assert settings.SUBSCRIPTION_MANAGE_URL in html
        assert "vercel.app" not in html

    def test_payment_website_url_is_unchanged(self, settings):
        """The Stripe return bounce still needs the web export.

        `SUBSCRIPTION_MANAGE_URL` is a separate setting precisely so retargeting
        the email cannot break checkout's success/cancel redirects.
        """
        assert settings.PAYMENT_WEBSITE_URL != settings.SUBSCRIPTION_MANAGE_URL
