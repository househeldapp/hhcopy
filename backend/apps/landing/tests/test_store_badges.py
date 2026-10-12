"""househeld.app store badges — "Download on the App Store" live, "Get it on
Google Play" built but switched off until GOOGLE_PLAY_URL is set.

The site is where the ads land, so the contract pinned here is: the App Store
badge is present and points at the configured listing, the Play badge cannot
appear (and 404) before Android is published, flipping one setting turns it on,
and old `/#coming-soon` links still land on the download section.
"""

from __future__ import annotations

import pytest
from django.test import Client
from django.urls import reverse

pytestmark = pytest.mark.django_db

PLAY_URL = "https://play.google.com/store/apps/details?id=com.benmore.househeld"


def _home() -> str:
    resp = Client().get(reverse("landing:home"))
    assert resp.status_code == 200
    return resp.content.decode()


class TestAppStoreBadge:
    def test_badge_links_the_configured_listing(self, settings):
        body = _home()
        assert 'data-badge="app-store"' in body
        assert f'href="{settings.APP_STORE_URL}"' in body
        assert "landing/app-store-badge.svg" in body
        assert 'alt="Download on the App Store"' in body

    def test_listing_url_comes_from_settings(self, settings):
        settings.APP_STORE_URL = "https://apps.apple.com/us/app/househeld/id6769126579"
        assert 'href="https://apps.apple.com/us/app/househeld/id6769126579"' in _home()

    def test_badge_in_both_the_hero_and_the_download_section(self):
        assert _home().count('data-badge="app-store"') == 2


class TestGooglePlayBadge:
    def test_off_by_default(self, settings):
        settings.GOOGLE_PLAY_URL = ""
        body = _home()
        assert 'data-badge="google-play"' not in body
        assert "google-play-badge.png" not in body
        # Android visitors from an ad still get an answer, not silence.
        assert 'data-badge="google-play-soon"' in body

    def test_switched_on_by_setting_the_url(self, settings):
        settings.GOOGLE_PLAY_URL = PLAY_URL
        body = _home()
        assert body.count('data-badge="google-play"') == 2
        assert f'href="{PLAY_URL}"' in body
        assert 'alt="Get it on Google Play"' in body
        assert 'data-badge="google-play-soon"' not in body


class TestWaitlistRetired:
    def test_no_waitlist_form_or_coming_soon_copy(self):
        body = _home()
        # The form had no action and submitted nowhere.
        assert "Join waitlist" not in body
        assert 'type="email"' not in body
        assert "Coming soon — waitlist open" not in body
        # Positive control: the string really is the page.
        assert "Bring HouseHeld home." in body

    def test_old_coming_soon_links_still_land(self):
        body = _home()
        assert 'id="coming-soon"' in body
        assert 'id="download"' in body


def test_announcement_bar_links_the_app_store(settings):
    """Home only — the doc pages (_docs_shell.html) blank this bar on purpose."""
    body = _home()
    assert "HouseHeld is now on the App Store." in body
    assert f'href="{settings.APP_STORE_URL}" target="_blank"' in body


@pytest.mark.parametrize(
    "route",
    [
        "landing:home",
        "landing:support",
        "landing:parent-rights",
        "landing:delete-account",
        "landing:manage-subscription",
    ],
)
def test_header_cta_is_download_on_every_page(route):
    """The header CTA lives in base.html, shared by every page; it used to say
    "Join the waitlist" and jump to a form that submitted nowhere."""
    resp = Client().get(reverse(route))
    assert resp.status_code == 200
    body = resp.content.decode()
    assert 'href="/#download"' in body
    assert "Download the app" in body
    assert "Join the waitlist" not in body
