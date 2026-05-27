"""Critical-path tests for auth: register, check-email, login, logout, me."""

from __future__ import annotations

import pytest

from apps.users.models import Household, Profile, User
from factories import UserFactory

pytestmark = pytest.mark.django_db


def _register_payload(**overrides):
    payload = {
        "email": "newparent@example.com",
        "password": "str0ngpass",
        "household_name": "Test Family",
        "master_pin": "1234",
        "admin_profile_name": "Parent",
    }
    payload.update(overrides)
    return payload


class TestRegister:
    def test_valid_register_creates_user_household_profile_and_tokens(self, api_client):
        resp = api_client.post("/api/auth/register/", _register_payload(), format="json")
        assert resp.status_code == 201
        body = resp.json()
        assert "tokens" in body and "access" in body["tokens"]
        assert "admin_token" in body
        user = User.objects.get(email="newparent@example.com")
        household = Household.objects.get(owner=user)
        assert household.name == "Test Family"
        assert household.check_master_pin("1234")
        assert Profile.objects.filter(household=household, role=Profile.Role.ADMIN).exists()

    def test_duplicate_email_rejected(self, api_client):
        UserFactory(email="taken@example.com")
        resp = api_client.post("/api/auth/register/", _register_payload(email="taken@example.com"), format="json")
        assert resp.status_code == 400

    def test_short_password_rejected(self, api_client):
        resp = api_client.post("/api/auth/register/", _register_payload(password="short"), format="json")
        assert resp.status_code == 400

    def test_non_digit_master_pin_rejected(self, api_client):
        resp = api_client.post("/api/auth/register/", _register_payload(master_pin="abcd"), format="json")
        assert resp.status_code == 400


class TestCheckEmail:
    def test_available_email_returns_200(self, api_client):
        resp = api_client.post("/api/auth/check-email/", {"email": "free@example.com"}, format="json")
        assert resp.status_code == 200
        assert resp.json()["available"] is True

    def test_taken_email_returns_409(self, api_client):
        UserFactory(email="dupe@example.com")
        resp = api_client.post("/api/auth/check-email/", {"email": "dupe@example.com"}, format="json")
        assert resp.status_code == 409

    def test_missing_email_returns_400(self, api_client):
        resp = api_client.post("/api/auth/check-email/", {}, format="json")
        assert resp.status_code == 400


class TestLogin:
    def test_valid_login_returns_tokens_and_user(self, api_client):
        UserFactory(email="login@example.com")  # password defaults to testpass123
        resp = api_client.post(
            "/api/auth/login/",
            {"email": "login@example.com", "password": "testpass123"},
            format="json",
        )
        assert resp.status_code == 200
        body = resp.json()
        assert "access" in body and "refresh" in body
        assert body["user"]["email"] == "login@example.com"

    def test_wrong_password_rejected(self, api_client):
        UserFactory(email="login2@example.com")
        resp = api_client.post(
            "/api/auth/login/",
            {"email": "login2@example.com", "password": "wrongpass"},
            format="json",
        )
        assert resp.status_code == 401


class TestMeAndLogout:
    def test_me_requires_auth(self, api_client):
        assert api_client.get("/api/auth/me/").status_code == 401

    def test_me_returns_authenticated_user(self, auth_client, user):
        resp = auth_client.get("/api/auth/me/")
        assert resp.status_code == 200
        assert resp.json()["email"] == user.email

    def test_logout_returns_204(self, auth_client):
        assert auth_client.post("/api/auth/logout/", {}, format="json").status_code == 204
