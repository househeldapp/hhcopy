"""Critical-path tests for auth: register, check-email, login, logout, me."""

from __future__ import annotations

import pytest
from django.contrib.auth.hashers import make_password
from django.db.utils import IntegrityError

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


class TestLoginIsCaseInsensitive:
    """BRYSON_FIVE_REPORTS_RECON §3.

    Stored emails are always lowercase (the signup serializer lowercases, and
    so does ``UserManager.create_user``). Authentication was nonetheless the
    only email lookup in the codebase doing an exact, case-SENSITIVE match, so
    a capital typed on desktop web 401'd against an account that worked fine on
    iOS — where the email keyboard suppresses capitals as a side effect.
    """

    @pytest.mark.parametrize(
        "typed",
        [
            "Login3@example.com",  # leading capital — the password-manager case
            "LOGIN3@EXAMPLE.COM",  # shouted
            "lOgIn3@ExAmPlE.cOm",  # mixed
            "  login3@example.com  ",  # padded by an autofill
        ],
    )
    def test_login_succeeds_regardless_of_typed_casing(self, api_client, typed):
        UserFactory(email="login3@example.com")
        resp = api_client.post(
            "/api/auth/login/",
            {"email": typed, "password": "testpass123"},
            format="json",
        )
        assert resp.status_code == 200
        assert resp.json()["user"]["email"] == "login3@example.com"

    def test_wrong_password_still_rejected_whatever_the_casing(self, api_client):
        """Case-insensitivity must not become a way in."""
        UserFactory(email="login4@example.com")
        resp = api_client.post(
            "/api/auth/login/",
            {"email": "LOGIN4@example.com", "password": "wrongpass"},
            format="json",
        )
        assert resp.status_code == 401

    def test_unknown_email_and_wrong_password_are_indistinguishable(self, api_client):
        """No email-enumeration oracle — both must be the same 401 + body."""
        UserFactory(email="login5@example.com")
        wrong_pw = api_client.post(
            "/api/auth/login/",
            {"email": "LOGIN5@example.com", "password": "wrongpass"},
            format="json",
        )
        no_such = api_client.post(
            "/api/auth/login/",
            {"email": "NoSuchUser@example.com", "password": "wrongpass"},
            format="json",
        )
        assert wrong_pw.status_code == no_such.status_code == 401
        assert wrong_pw.json() == no_such.json()

    def test_inactive_user_still_rejected(self, api_client):
        """`user_can_authenticate` must survive the lookup override."""
        UserFactory(email="login6@example.com", is_active=False)
        resp = api_client.post(
            "/api/auth/login/",
            {"email": "LOGIN6@example.com", "password": "testpass123"},
            format="json",
        )
        assert resp.status_code == 401


class TestEmailStorageIsNormalized:
    """The ambiguity guard: two rows differing only by case must be unmakeable.

    `email` is unique=True, so the database keeps `Bryson@x.com` and
    `bryson@x.com` as separate rows — and a case-insensitive lookup would then
    have two candidates for one credential. Django's `normalize_email`
    lowercases the DOMAIN only, so it does not prevent this on its own.
    """

    def test_create_user_lowercases_the_local_part_too(self):
        user = User.objects.create_user(email="MixedCase@Example.COM", password="x")
        assert user.email == "mixedcase@example.com"

    def test_create_superuser_lowercases_too(self):
        user = User.objects.create_superuser(email="Admin@Example.COM", password="x")
        assert user.email == "admin@example.com"

    def test_a_second_account_cannot_differ_only_by_case(self):
        User.objects.create_user(email="dupe@example.com", password="x")
        with pytest.raises(IntegrityError):
            User.objects.create_user(email="DUPE@example.com", password="x")

    def test_registration_endpoint_rejects_a_case_variant_of_an_existing_email(self, api_client):
        User.objects.create_user(email="taken@example.com", password="x")
        resp = api_client.post(
            "/api/auth/register/",
            _register_payload(email="TAKEN@example.com"),
            format="json",
        )
        assert resp.status_code == 400


class TestCaseCollisionIsResolvedSafely:
    """If a legacy row ever differed only by case, the backend must not guess.

    Prod has no such pair today (checked: 23 users, zero non-lowercase emails),
    and `create_user` now lowercases so none can be minted through the manager.
    These cases pin the behaviour for a row that predates that guard or was
    inserted by raw SQL — `User.objects.create` bypasses the manager, which is
    how the fixtures below build one.
    """

    def _make_collision(self, *, canonical: bool):
        """Two rows differing only by case; `canonical` adds the lowercase one."""
        User.objects.create(email="Collide@example.com", password=make_password("testpass123"))
        if canonical:
            User.objects.create(email="collide@example.com", password=make_password("testpass123"))

    def test_resolves_to_the_canonical_lowercase_row(self, api_client):
        self._make_collision(canonical=True)
        resp = api_client.post(
            "/api/auth/login/",
            {"email": "COLLIDE@example.com", "password": "testpass123"},
            format="json",
        )
        assert resp.status_code == 200
        # Deterministically the lowercase row, never the mixed-case one.
        assert resp.json()["user"]["email"] == "collide@example.com"

    def test_fails_closed_when_no_canonical_row_exists(self, api_client):
        """Two mixed-case rows, no lowercase one — deny rather than pick."""
        User.objects.create(email="Collide@example.com", password=make_password("testpass123"))
        User.objects.create(email="COLLIDE@example.com", password=make_password("testpass123"))
        resp = api_client.post(
            "/api/auth/login/",
            {"email": "collide@example.com", "password": "testpass123"},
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
