"""T-1 Phase B (Backend P1) — auth token security paths.

Covers the JWT refresh / blacklist / logout flow that the mobile 401
single-flight interceptor depends on:
  - logout blacklists the refresh token (it can no longer be refreshed)
  - SafeTokenRefreshView returns 401 (not 500) for invalid / blacklisted
    tokens and for a refresh whose user no longer exists
"""

from __future__ import annotations

import pytest
from rest_framework_simplejwt.tokens import RefreshToken

from factories import UserFactory

pytestmark = pytest.mark.django_db

LOGIN_URL = "/api/auth/login/"
LOGOUT_URL = "/api/auth/logout/"
REFRESH_URL = "/api/auth/refresh/"


def _login(api_client, email="tok@example.com"):
    UserFactory(email=email)  # password defaults to testpass123
    resp = api_client.post(LOGIN_URL, {"email": email, "password": "testpass123"}, format="json")
    assert resp.status_code == 200
    return resp.data["access"], resp.data["refresh"]


class TestRefresh:
    def test_valid_refresh_returns_new_access(self, api_client):
        _, refresh = _login(api_client)
        resp = api_client.post(REFRESH_URL, {"refresh": refresh}, format="json")
        assert resp.status_code == 200
        assert "access" in resp.data

    def test_garbage_refresh_token_returns_401_not_500(self, api_client):
        resp = api_client.post(REFRESH_URL, {"refresh": "not-a-real-token"}, format="json")
        assert resp.status_code == 401

    def test_refresh_for_deleted_user_returns_401(self, api_client):
        # SafeTokenRefreshView: a refresh token whose user was deleted (e.g.
        # after seed_demo --reset) must surface as 401, not a 500.
        user = UserFactory(email="gone@example.com")
        refresh = str(RefreshToken.for_user(user))
        user.delete()
        resp = api_client.post(REFRESH_URL, {"refresh": refresh}, format="json")
        assert resp.status_code == 401


class TestLogoutBlacklist:
    def test_logout_blacklists_refresh_token(self, api_client):
        access, refresh = _login(api_client)
        api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

        assert api_client.post(LOGOUT_URL, {"refresh": refresh}, format="json").status_code == 204

        # The blacklisted refresh token can no longer mint a new access token.
        api_client.credentials()  # drop the auth header
        resp = api_client.post(REFRESH_URL, {"refresh": refresh}, format="json")
        assert resp.status_code == 401

    def test_logout_without_refresh_body_still_204(self, auth_client):
        assert auth_client.post(LOGOUT_URL, {}, format="json").status_code == 204

    def test_logout_with_garbage_refresh_is_swallowed_204(self, auth_client):
        # The blacklist() call is best-effort — a bad token must not 500 logout.
        assert auth_client.post(LOGOUT_URL, {"refresh": "garbage"}, format="json").status_code == 204

    def test_logout_requires_auth(self, api_client):
        assert api_client.post(LOGOUT_URL, {}, format="json").status_code in (401, 403)
