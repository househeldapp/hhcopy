"""Public legal/policy pages — redirect targets and no-placeholder guarantees.

Why this file exists: /privacy/ and /terms/ used to serve hand-written templates
stamped "DRAFT — NOT FOR PUBLIC USE" with eleven unfilled [PLACEHOLDER] tokens,
live, at the URL the mobile app links to. They now 302 to the finalized iubenda
documents — one document, one source of truth.

Two invariants are worth pinning permanently:

1. The routes must never 404. The mobile app links to them
   (``mobile/src/constants/urls.ts``), the site footer reverses them, and the App
   Store Connect privacy field points at one. Deleting a route would break all
   three, so the tests assert the route still resolves *and* redirects.
2. No page under this app may serve draft/placeholder text again. The sweep test
   walks every rendered public page, so a future template regression is caught
   here rather than by a reviewer reading the published site.
"""

from __future__ import annotations

import re

import pytest
from django.test import override_settings
from django.urls import reverse

# Every rendered (non-redirect) public page in this app.
RENDERED_ROUTES = ["landing:home", "landing:support", "landing:parent-rights"]

# Markers of unfinished legal copy. `[BRACKETED_TOKEN]` is the placeholder form
# the draft templates used; the phrases are the draft banners and the
# counsel-pending section bodies.
PLACEHOLDER_TOKEN = re.compile(r"\[[A-Z][A-Z0-9_]{2,}\]")
DRAFT_PHRASES = [
    "NOT FOR PUBLIC USE",
    "pending legal review",
    "To be drafted",
    "drafted by counsel",
]


@pytest.mark.django_db
class TestLegalRedirects:
    """/privacy/ and /terms/ 302 to the canonical iubenda documents."""

    def test_privacy_redirects_to_iubenda_privacy_policy(self, client):
        resp = client.get(reverse("landing:privacy"))
        assert resp.status_code == 302
        assert resp["Location"] == "https://www.iubenda.com/privacy-policy/67211706"

    def test_terms_redirects_to_iubenda_terms(self, client):
        resp = client.get(reverse("landing:terms"))
        assert resp.status_code == 302
        assert resp["Location"] == "https://www.iubenda.com/terms-and-conditions/67211706"

    @pytest.mark.parametrize("route", ["landing:privacy", "landing:terms"])
    def test_redirect_is_temporary_not_permanent(self, client, route):
        """302, never 301.

        A 301 is cached hard by browsers and by Apple's tooling; if these ever
        need to come back in-house a cached permanent redirect would strand us.
        """
        resp = client.get(reverse(route))
        assert resp.status_code == 302
        assert resp.status_code != 301

    @override_settings(
        LEGAL_PRIVACY_URL="https://example.test/pp",
        LEGAL_TERMS_URL="https://example.test/tos",
    )
    @pytest.mark.parametrize(
        ("route", "expected"),
        [("landing:privacy", "https://example.test/pp"), ("landing:terms", "https://example.test/tos")],
    )
    def test_targets_are_settings_driven(self, client, route, expected):
        """Resolved per-request from settings, so an env override needs no code change."""
        resp = client.get(reverse(route))
        assert resp["Location"] == expected

    @pytest.mark.parametrize("route", ["landing:privacy", "landing:terms"])
    def test_routes_still_resolve(self, client, route):
        """The route must survive: app, footer and ASC all link to it."""
        assert reverse(route)
        assert client.get(reverse(route)).status_code != 404

    @pytest.mark.parametrize("route", ["landing:privacy", "landing:terms"])
    def test_no_local_copy_is_served(self, client, route):
        """A redirect carries no body — proves the draft template is gone, not merely unlinked."""
        resp = client.get(reverse(route))
        assert not resp.content


@pytest.mark.django_db
class TestNoDraftOrPlaceholderContent:
    """No public page in this app serves draft or placeholder copy."""

    @pytest.mark.parametrize("route", RENDERED_ROUTES)
    def test_page_has_no_bracketed_placeholder(self, client, route):
        body = client.get(reverse(route)).content.decode()
        found = PLACEHOLDER_TOKEN.findall(body)
        assert not found, f"{route} still serves placeholder token(s): {found}"

    @pytest.mark.parametrize("route", RENDERED_ROUTES)
    def test_page_has_no_draft_marker(self, client, route):
        body = client.get(reverse(route)).content.decode()
        hits = [p for p in DRAFT_PHRASES if p.lower() in body.lower()]
        assert not hits, f"{route} still serves draft marker(s): {hits}"

    @pytest.mark.parametrize("route", RENDERED_ROUTES)
    def test_page_renders(self, client, route):
        assert client.get(reverse(route)).status_code == 200

    @pytest.mark.parametrize("route", RENDERED_ROUTES)
    def test_no_template_syntax_leaks_into_the_page(self, client, route):
        """Unrendered template syntax must never reach the published body.

        Real regression this caught during the redirect work: Django's short
        hash-style comment is SINGLE-LINE ONLY, so a multi-line one is not a
        comment — every line renders as visible page text. A block comment must
        use the comment tag. This guard makes that class of mistake fail here
        instead of on the live site.
        """
        body = client.get(reverse(route)).content.decode()
        for token in ("{%", "%}", "{#", "#}", "{{", "}}"):
            assert token not in body, f"{route} leaks unrendered template syntax: {token}"


@pytest.mark.django_db
class TestSupportPageContent:
    """ASC requires a support URL that serves real support information."""

    def test_serves_real_contact_addresses(self, client):
        body = client.get(reverse("landing:support")).content.decode()
        assert "support@househeld.app" in body
        assert "privacy@househeld.app" in body

    def test_serves_registered_entity_and_address(self, client):
        body = client.get(reverse("landing:support")).content.decode()
        # Legal name is two words — distinct from the "HouseHeld" product name.
        assert "House Held LLC" in body
        assert "206 Trolley Car Way" in body
        assert "Morrisville" in body

    def test_publishes_no_phone_number(self, client):
        """The draft carried a [PHONE_NUMBER] slot; we publish no number at all.

        Asserted via the `tel:` scheme rather than a digit-run regex — page CSS
        and Tailwind classes are full of digit runs, so a numeric pattern here
        matches noise instead of the thing that matters.
        """
        body = client.get(reverse("landing:support")).content.decode()
        assert "tel:" not in body


@pytest.mark.django_db
class TestParentRightsPage:
    """Kept in-house deliberately: iubenda has no equivalent step-by-step page."""

    def test_still_reachable_and_linked_from_support(self, client):
        assert client.get(reverse("landing:parent-rights")).status_code == 200
        support_body = client.get(reverse("landing:support")).content.decode()
        assert reverse("landing:parent-rights") in support_body

    def test_response_window_makes_no_invented_day_promise(self, client):
        """The finalized policy states no numeric response window — so neither may this page."""
        body = client.get(reverse("landing:parent-rights")).content.decode()
        assert "without undue delay" in body
        assert "RESPONSE_WINDOW" not in body

    def test_describes_the_real_in_app_rights_flows(self, client):
        """★ This test used to assert "Export Data", "Withdraw Consent" and
        "Consent History" appeared on the page. Those were not real in-app
        flows — it pinned the drift in place rather than catching it.

        What is actually in the app (verified against the source):
          - Household Settings          → mobile/app/profile-select.tsx (top left)
          - Manage Profiles             → ADMIN_SECTIONS in app/(admin)/index.tsx
          - Delete Profile              → app/(app)/profile/edit.tsx
          - Privacy → Withdraw          → app/(admin)/privacy.tsx

        Export and consent-history have API endpoints and typed service
        wrappers (mobile/src/services/compliance.ts) but NO screen calls
        either, so the page routes both to email instead. Restore an "In the
        app" claim here only when the UI actually ships.
        """
        body = client.get(reverse("landing:parent-rights")).content.decode()
        for phrase in ["Household Settings", "Manage Profiles", "Delete Profile", "Withdraw"]:
            assert phrase in body, f"missing real in-app flow: {phrase}"

    @pytest.mark.parametrize(
        "heading",
        ["Review your child's data", "View the consent audit log"],
    )
    def test_email_only_rights_claim_no_in_app_step(self, client, heading):
        """Neither data-export nor consent-history has a screen in the app, so
        these two sections must route to email only.

        Asserted per-section rather than by banning the words outright: the
        email subject lines legitimately read "Data Review — [child name]" and
        "Consent History — [child name]", so a blunt string ban would fail on
        correct copy. What must not appear is an "In the app:" step.
        """
        body = client.get(reverse("landing:parent-rights")).content.decode()
        start = body.index(heading)
        nxt = body.find("<h2>", start)
        section = body[start : nxt if nxt != -1 else len(body)]
        assert "In the app" not in section, f"'{heading}' claims an in-app step that does not exist"
        assert "mailto:" in section, f"'{heading}' must offer the email route"

    def test_does_not_reference_a_screen_that_does_not_exist(self, client):
        """The section is "Manage Profiles". "Child Profiles" never existed."""
        body = client.get(reverse("landing:parent-rights")).content.decode()
        assert "Child Profiles" not in body
