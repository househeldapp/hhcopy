"""Account password reset — the web flow at /accounts/…

Why this file exists: the flow shipped in Sprint D and then sat unreachable.
Nothing in the mobile app linked to it, the pages rendered as Django admin,
both input steps were unthrottled while every neighbouring credential endpoint
was throttled, and a successful reset left already-issued refresh tokens
working — so a stolen session survived the reset that was meant to kill it.

★ These tests cover the ACCOUNT PASSWORD reset only. Master-PIN recovery
(`RecoverMasterPinView` / `ConfirmMasterPinRecoveryView`) is a separate flow
protecting a separate secret and is covered by `test_master_pin.py`.
"""

from __future__ import annotations

import re
import time
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.mail import EmailMultiAlternatives
from django.urls import reverse
from rest_framework.throttling import ScopedRateThrottle
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from apps.users.password_reset_views import (
    RESET_COMPLETED_SESSION_KEY,
    RESET_COMPLETED_WINDOW_SECONDS,
    BrandedPasswordResetConfirmView,
    BrandedPasswordResetView,
)

User = get_user_model()


class _FixedRateThrottle(ScopedRateThrottle):
    """Real ScopedRateThrottle with the rates pinned on the class.

    `SimpleRateThrottle.THROTTLE_RATES` is bound at import time, so
    `override_settings` cannot reach it and the test settings' empty rate dict
    always wins. Pinning here and patching `throttle_class` is the same
    approach `apps/onboarding/tests/test_throttle_firing.py` uses, and it also
    makes the limit deterministic under xdist.
    """

    THROTTLE_RATES = {"password_reset": "2/hour", "password_reset_confirm": "2/hour"}


@pytest.fixture(autouse=True)
def _clear_throttle_cache():
    """Throttle state is cache-backed and keyed per-IP; the test client is
    always the same IP, so leftover counters would make results depend on file
    order."""
    cache.clear()
    yield
    cache.clear()


def _reset_link(body: str) -> str:
    """Pull the /accounts/reset/<uidb64>/<token>/ path out of an email body."""
    match = re.search(r"/accounts/reset/[^/\s]+/[^/\s]+/", body)
    assert match, f"no reset link in email body: {body!r}"
    return match.group(0)


def _title(content: str) -> str:
    """The rendered <title>.

    Asserted per state because the title block used to sit OUTSIDE the
    `validlink` conditional, so the expired page announced itself as "Choose a
    new password" — wrong in the tab, in bookmarks, and to a screen reader.
    Checking the <h1> alone would not have caught it.
    """
    match = re.search(r"<title>(.*?)</title>", content, re.S)
    assert match, "page rendered without a <title>"
    return match.group(1).strip()


# ---------------------------------------------------------------- branding


@pytest.mark.django_db
class TestBranding:
    """The four pages must render OUR chrome, not django.contrib.admin's."""

    def test_request_page_is_branded_not_django_admin(self, client):
        response = client.get(reverse("password_reset"))
        assert response.status_code == 200
        content = response.content.decode()
        assert "Django site admin" not in content
        assert "Reset your password" in content
        # Footer context the shared landing shell reads — absent context would
        # render empty mailto links rather than failing loudly.
        assert "support@househeld.app" in content

    def test_done_page_is_branded_and_does_not_confirm_the_address_exists(self, client):
        response = client.get(reverse("password_reset_done"))
        assert response.status_code == 200
        content = response.content.decode()
        assert "Django site admin" not in content
        # Non-enumeration: the copy must stay conditional.
        assert "If an account exists" in content

    def test_complete_page_is_branded(self, client):
        response = client.get(reverse("password_reset_complete"))
        assert response.status_code == 200
        content = response.content.decode()
        assert "Django site admin" not in content
        assert "Password updated" in content

    def test_confirm_page_with_a_bad_token_is_branded(self, client):
        response = client.get(reverse("password_reset_confirm", kwargs={"uidb64": "bogus", "token": "bogus-token"}))
        assert response.status_code == 200
        content = response.content.decode()
        assert "Django site admin" not in content
        assert "This link has expired" in content

    def test_confirm_page_with_a_valid_token_renders_the_form(self, client, user):
        client.post(reverse("password_reset"), {"email": user.email})
        set_password_url = client.get(_reset_link(str(mail.outbox[0].body))).url

        response = client.get(set_password_url)

        assert response.status_code == 200
        content = response.content.decode()
        assert "Django site admin" not in content
        assert "Choose a new password" in content
        # Both SetPasswordForm fields must render — the template loops the form
        # rather than naming them, so a rename upstream would empty the page.
        assert 'name="new_password1"' in content
        assert 'name="new_password2"' in content
        # The parent is warned that other devices get signed out, because that
        # is what the reset now actually does.
        assert "other devices will end" in content

    def test_support_page_links_to_the_reset_flow(self, client):
        response = client.get(reverse("landing:support"))
        assert response.status_code == 200
        assert reverse("password_reset") in response.content.decode()


# ------------------------------------------------------------ email + flow


@pytest.mark.django_db
class TestEndToEnd:
    def test_full_flow_request_email_link_new_password_login(self, client, user):
        old_password_hash = user.password

        response = client.post(reverse("password_reset"), {"email": user.email})
        assert response.status_code == 302
        assert len(mail.outbox) == 1

        link = _reset_link(str(mail.outbox[0].body))

        # GET the emailed link: Django redirects to the set-password URL with
        # the token stashed in the session.
        response = client.get(link)
        assert response.status_code == 302
        set_password_url = response.url

        response = client.post(
            set_password_url,
            {"new_password1": "fresh-passphrase-42", "new_password2": "fresh-passphrase-42"},
        )
        assert response.status_code == 302
        assert response.url == reverse("password_reset_complete")

        user.refresh_from_db()
        assert user.password != old_password_hash
        assert user.check_password("fresh-passphrase-42")

    def test_unknown_email_still_redirects_and_sends_nothing(self, client):
        response = client.post(reverse("password_reset"), {"email": "nobody@example.com"})
        assert response.status_code == 302
        assert len(mail.outbox) == 0

    def test_email_is_branded_and_carries_the_support_address(self, client, user):
        client.post(reverse("password_reset"), {"email": user.email})
        assert len(mail.outbox) == 1
        assert "HouseHeld" in mail.outbox[0].body
        assert "support@househeld.app" in mail.outbox[0].body


# ------------------------------------------------- the dead-link success state


@pytest.mark.django_db
class TestAlreadyCompletedState:
    """A used-up link must not read as an expired one.

    Django's reset token embeds a hash of the current password, so a successful
    reset invalidates its own link. Refresh, Back, or re-opening the emailed
    link therefore re-enters the CONFIRM view with `validlink=False` — and
    before this state existed that showed "This link has expired … can only be
    used once" plus "Start a new password reset", telling a parent whose reset
    had just worked to do it again. The branded step-4 page was never missing;
    it was one refresh away from a screen that contradicted it.

    The discriminator is a popped-on-read, time-bounded session stamp. These
    tests pin all three of its outcomes and the titles that go with them.
    """

    def _complete_a_reset(self, client, user) -> str:
        """Run a real reset to completion. Returns the now-dead emailed link."""
        client.post(reverse("password_reset"), {"email": user.email})
        link = _reset_link(str(mail.outbox[0].body))
        set_password_url = client.get(link).url
        response = client.post(
            set_password_url,
            {"new_password1": "fresh-passphrase-42", "new_password2": "fresh-passphrase-42"},
        )
        assert response.status_code == 302, "precondition: the reset itself must succeed"
        return link

    def test_fresh_stamp_shows_the_success_state(self, client, user):
        link = self._complete_a_reset(client, user)

        content = client.get(link).content.decode()

        assert "Password updated" in content
        assert _title(content) == "Password updated — HouseHeld"
        # The shared step-4 body, not a second hand-written copy.
        assert "Open the HouseHeld app" in content
        # ★ The whole point: do not tell someone who just succeeded to redo it.
        assert "This link has expired" not in content
        assert "Start a new password reset" not in content

    def test_stale_stamp_shows_the_expired_state(self, client, user):
        link = self._complete_a_reset(client, user)

        # Push the stamp just outside the window. Rewriting the session rather
        # than sleeping keeps this deterministic under xdist.
        session = client.session
        session[RESET_COMPLETED_SESSION_KEY] = time.time() - (RESET_COMPLETED_WINDOW_SECONDS + 1)
        session.save()

        content = client.get(link).content.decode()

        assert "This link has expired" in content
        assert _title(content) == "This link has expired — HouseHeld"
        assert "Password updated" not in content

    def test_no_stamp_shows_the_expired_state(self, client):
        """A dead link in a browser that never completed a reset here."""
        url = reverse("password_reset_confirm", kwargs={"uidb64": "bogus", "token": "bogus-token"})

        content = client.get(url).content.decode()

        assert "This link has expired" in content
        assert _title(content) == "This link has expired — HouseHeld"
        assert "Password updated" not in content
        # The expired state keeps its route forward; only the success state
        # withholds it.
        assert "Start a new password reset" in content

    def test_the_valid_link_state_titles_itself(self, client, user):
        client.post(reverse("password_reset"), {"email": user.email})
        set_password_url = client.get(_reset_link(str(mail.outbox[0].body))).url

        content = client.get(set_password_url).content.decode()

        assert _title(content) == "Choose a new password — HouseHeld"

    def test_the_success_state_shows_once_then_reverts_to_expired(self, client, user):
        """The stamp is popped on read.

        Left in place it would make every later dead link in the same browser
        session read as a fresh success — including a genuinely stale one.
        """
        link = self._complete_a_reset(client, user)

        first = client.get(link).content.decode()
        second = client.get(link).content.decode()

        assert "Password updated" in first
        assert "This link has expired" in second
        assert "Password updated" not in second

    def test_a_corrupt_stamp_is_not_treated_as_success(self, client):
        url = reverse("password_reset_confirm", kwargs={"uidb64": "bogus", "token": "bogus-token"})
        session = client.session
        session[RESET_COMPLETED_SESSION_KEY] = "not-a-timestamp"
        session.save()

        content = client.get(url).content.decode()

        assert "This link has expired" in content
        assert "Password updated" not in content

    def test_step_four_still_renders_the_shared_body(self, client):
        """The include must reach both surfaces, not just the new one."""
        content = client.get(reverse("password_reset_complete")).content.decode()

        assert "Open the HouseHeld app" in content
        assert "master PIN is unchanged" in content
        assert "support@househeld.app" in content


# ------------------------------------------------------- no leaked template syntax


@pytest.mark.django_db
class TestNoTemplateSyntaxLeaks:
    """Every state of every reset page must be free of unrendered template syntax.

    ★ Real production defect this pins: the shared success body
    (`_password_reset_success_body.html`) opened with a multi-line `{# … #}`.
    Django's hash comment is SINGLE-LINE ONLY — the lexer's `{#.*?#}` carries no
    `re.DOTALL` — so the whole paragraph of internal commentary about template
    surfaces and Django token internals rendered as visible page copy, on the
    page a parent lands on after resetting their password.

    The pre-existing guard (`test_legal_pages.py`) walks a list of three
    `landing:` routes and never saw these pages. This class is the rendered-body
    half of the fix for that gap; `tests/test_template_comment_hygiene.py` is
    the source-level half that needs no route list at all.

    Both parametrised states of the confirm page are covered, because the two
    comments that rendered lived *inside* `{% block %}`s on the `just_completed`
    branch — a guard that only exercised the valid-link and expired states would
    have passed while the bug was live.
    """

    # Distinctive phrases lifted from the comments that shipped. Substring
    # checks, not syntax checks: they fail even if someone "fixes" a leak by
    # deleting the delimiters and leaving the prose behind as page text.
    COMMENT_PHRASES = ["ONE source", "mobile-only", "do not add a web login route", "Same heading and lede"]

    def _assert_clean(self, content: str, where: str) -> None:
        for token in ("{%", "%}", "{#", "#}", "{{", "}}"):
            assert token not in content, f"{where} leaks unrendered template syntax: {token}"
        for phrase in self.COMMENT_PHRASES:
            assert phrase not in content, f"{where} renders developer comment prose: {phrase!r}"

    @pytest.mark.parametrize(
        "route",
        ["password_reset", "password_reset_done", "password_reset_complete"],
    )
    def test_static_pages_are_clean(self, client, route):
        self._assert_clean(client.get(reverse(route)).content.decode(), route)

    def test_confirm_page_expired_state_is_clean(self, client):
        url = reverse("password_reset_confirm", kwargs={"uidb64": "bogus", "token": "bogus-token"})
        self._assert_clean(client.get(url).content.decode(), "confirm/expired")

    def test_confirm_page_valid_link_state_is_clean(self, client, user):
        client.post(reverse("password_reset"), {"email": user.email})
        set_password_url = client.get(_reset_link(str(mail.outbox[0].body))).url

        self._assert_clean(client.get(set_password_url).content.decode(), "confirm/validlink")

    def test_confirm_page_just_completed_state_is_clean(self, client, user):
        """★ The state the leak actually shipped on."""
        client.post(reverse("password_reset"), {"email": user.email})
        link = _reset_link(str(mail.outbox[0].body))
        set_password_url = client.get(link).url
        response = client.post(
            set_password_url,
            {"new_password1": "fresh-passphrase-42", "new_password2": "fresh-passphrase-42"},
        )
        assert response.status_code == 302, "precondition: the reset itself must succeed"

        content = client.get(link).content.decode()

        assert "Password updated" in content, "precondition: this must be the just-completed state"
        self._assert_clean(content, "confirm/just_completed")

    def test_the_reset_email_is_clean(self, client, user):
        """The emails are templates too, and nobody can un-send a leaked one."""
        client.post(reverse("password_reset"), {"email": user.email})

        message = mail.outbox[0]
        self._assert_clean(str(message.subject), "reset email subject")
        self._assert_clean(str(message.body), "reset email body")
        # Multipart because the view is wired with `html_email_template_name`;
        # asserting the type also proves the HTML part is actually being built,
        # so the loop below is never a vacuous zero-iteration pass.
        assert isinstance(message, EmailMultiAlternatives)
        assert message.alternatives, "precondition: the reset email must carry an HTML part"
        # Unpacked rather than attribute-accessed: Django 5.2 hands back an
        # `EmailAlternative` namedtuple, but it is still a 2-tuple and unpacking
        # is what both the runtime and django-stubs agree on.
        for content, _mimetype in message.alternatives:
            self._assert_clean(str(content), "reset email html")


# ---------------------------------------------------------------- throttle


@pytest.mark.django_db
class TestThrottling:
    def test_request_step_is_throttled(self, client, user):
        with mock.patch.object(BrandedPasswordResetView, "throttle_class", _FixedRateThrottle):
            for _ in range(2):
                assert client.post(reverse("password_reset"), {"email": user.email}).status_code == 302
            blocked = client.post(reverse("password_reset"), {"email": user.email})

        assert blocked.status_code == 429
        # The wall must be a readable page, not a DRF JSON blob.
        assert "Too many reset requests" in blocked.content.decode()
        # And the blocked request must not have sent a third email.
        assert len(mail.outbox) == 2

    def test_confirm_step_is_throttled(self, client, user):
        client.post(reverse("password_reset"), {"email": user.email})
        set_password_url = client.get(_reset_link(str(mail.outbox[0].body))).url

        with mock.patch.object(BrandedPasswordResetConfirmView, "throttle_class", _FixedRateThrottle):
            for _ in range(2):
                # Mismatched passwords: a form error, but still a POST that
                # consumes throttle budget — that's the point.
                client.post(set_password_url, {"new_password1": "a-b-c-1", "new_password2": "z-y-x-9"})
            blocked = client.post(set_password_url, {"new_password1": "a-b-c-1", "new_password2": "z-y-x-9"})

        assert blocked.status_code == 429

    def test_get_is_never_throttled(self, client):
        """Rendering the form must stay reachable — throttling GET would lock a
        parent out of the page the app just sent them to."""
        with mock.patch.object(BrandedPasswordResetView, "throttle_class", _FixedRateThrottle):
            for _ in range(5):
                assert client.get(reverse("password_reset")).status_code == 200

    def test_a_scope_with_no_configured_rate_allows_the_request(self, client, user):
        """Fail-open on configuration. The test settings ship
        `DEFAULT_THROTTLE_RATES = {}`, so the unpatched view here has no rate
        for its scope — DRF would raise ImproperlyConfigured and 500. A 500 on
        the password-reset page would lock out exactly the parents it exists to
        rescue, so a missing rate must mean "throttling off", never "error"."""
        response = client.post(reverse("password_reset"), {"email": user.email})

        assert response.status_code == 302
        assert len(mail.outbox) == 1


# --------------------------------------------------- refresh-token revocation


@pytest.mark.django_db
class TestSessionInvalidation:
    def _complete_reset(self, client, user, new_password="fresh-passphrase-42"):
        client.post(reverse("password_reset"), {"email": user.email})
        link = _reset_link(str(mail.outbox[-1].body))
        set_password_url = client.get(link).url
        return client.post(set_password_url, {"new_password1": new_password, "new_password2": new_password})

    @staticmethod
    def _refresh_is_rejected(api_client, token: str) -> bool:
        """Exercise the real /auth/refresh/ endpoint rather than poking the
        token object — a blacklist that isn't consulted on the live path is
        worth nothing."""
        response = api_client.post(reverse("auth-refresh"), {"refresh": token}, format="json")
        return bool(response.status_code == 401)

    def test_outstanding_refresh_tokens_are_blacklisted(self, client, api_client, user):
        refresh = str(RefreshToken.for_user(user))
        assert OutstandingToken.objects.filter(user=user).count() == 1

        self._complete_reset(client, user)

        assert BlacklistedToken.objects.filter(token__user=user).count() == 1
        assert self._refresh_is_rejected(api_client, refresh)

    def test_rotated_tokens_are_also_caught(self, client, api_client, user):
        """ROTATE_REFRESH_TOKENS + BLACKLIST_AFTER_ROTATION are both on, so a
        long-lived session's *current* refresh token was minted by rotation,
        not by login. Rotation calls `outstand()`, so it lands in
        OutstandingToken too — this pins that assumption, because if it ever
        stopped holding, the revocation would silently miss exactly the
        sessions it most needs to kill."""
        from rest_framework_simplejwt.serializers import TokenRefreshSerializer

        original = RefreshToken.for_user(user)
        serializer = TokenRefreshSerializer(data={"refresh": str(original)})
        assert serializer.is_valid(), serializer.errors
        rotated = str(serializer.validated_data["refresh"])

        # Two rows now: the original (already blacklisted by rotation) and the
        # rotated one (live).
        assert OutstandingToken.objects.filter(user=user).count() == 2
        live = OutstandingToken.objects.filter(user=user).exclude(blacklistedtoken__isnull=False)
        assert live.count() == 1

        self._complete_reset(client, user)

        assert BlacklistedToken.objects.filter(token__user=user).count() == 2
        assert self._refresh_is_rejected(api_client, rotated)

    def test_next_login_still_works_after_revocation(self, client, api_client, user):
        """The revocation must not wedge the user out. A fresh login mints a new
        jti and a new OutstandingToken row; only rows that existed at reset time
        were blacklisted."""
        RefreshToken.for_user(user)
        self._complete_reset(client, user, new_password="fresh-passphrase-42")

        response = api_client.post(
            reverse("auth-login"),
            {"email": user.email, "password": "fresh-passphrase-42"},
            format="json",
        )
        assert response.status_code == 200, response.data
        assert "refresh" in response.data

        # And the brand-new refresh token is usable, not collateral damage.
        refresh_response = api_client.post(
            reverse("auth-refresh"), {"refresh": response.data["refresh"]}, format="json"
        )
        assert refresh_response.status_code == 200, refresh_response.data

    def test_other_users_tokens_are_untouched(self, client, user, django_user_model):
        bystander = django_user_model.objects.create_user(email="bystander@example.com", password="testpass123")
        RefreshToken.for_user(bystander)
        RefreshToken.for_user(user)

        self._complete_reset(client, user)

        assert BlacklistedToken.objects.filter(token__user=bystander).count() == 0
        assert BlacklistedToken.objects.filter(token__user=user).count() == 1
