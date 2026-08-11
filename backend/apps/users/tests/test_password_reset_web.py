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
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.urls import reverse
from rest_framework.throttling import ScopedRateThrottle
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from apps.users.password_reset_views import BrandedPasswordResetConfirmView, BrandedPasswordResetView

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
