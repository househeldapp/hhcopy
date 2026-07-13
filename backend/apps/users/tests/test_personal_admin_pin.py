"""Bryson #7 — admin-token minting from a personal ADMIN profile PIN.

A valid personal PIN on an *admin* profile now mints an admin context token
from the profile verify endpoint, reusing VerifyMasterPinView's discipline
(lockout enforced first, shared S1b household counter, token bound to
owner_id + admin_token_version). These tests pin the privilege boundary:

* only an ADMIN profile's proven credential mints (criterion 5 — a member/
  child profile's PIN must never elevate);
* the pinless pass-through (check_pin() is True when no PIN is stored)
  must never mint — otherwise any JWT holder could post garbage at a
  pinless admin profile and walk away with an admin token;
* the master override, the shared S1b lockout, and atv revocation on
  master-PIN change are all intact (criterion 6).
"""

from __future__ import annotations

import pytest
from django.contrib.auth.hashers import make_password

from apps.users.admin_token import AdminTokenInvalidError, verify_admin_token
from apps.users.models import PIN_FAILURE_THRESHOLD
from factories import ProfileFactory

pytestmark = pytest.mark.django_db

MASTER_PIN = "1234"  # HouseholdFactory default
PERSONAL_PIN = "1111"
MEMBER_PIN = "2222"
WRONG_PIN = "0000"


def _verify_url(profile) -> str:
    return f"/api/profiles/{profile.id}/verify_pin/"


def _admin_profile(household, pin: str | None = PERSONAL_PIN):
    return ProfileFactory(
        household=household,
        admin=True,
        pin=make_password(pin) if pin else "",
    )


class TestAdminPersonalPinMintsToken:
    def test_admin_personal_pin_mints_admin_token(self, auth_client, household, user):
        """Criterion 4: a valid ADMIN personal PIN mints a usable admin token."""
        profile = _admin_profile(household)
        resp = auth_client.post(_verify_url(profile), {"pin": PERSONAL_PIN}, format="json")
        assert resp.status_code == 200
        body = resp.json()
        assert body["valid"] is True
        assert body["admin_token"]
        assert body["admin_token_expires_at"]
        # Token is bound to owner_id + current atv (VerifyMasterPinView parity).
        payload = verify_admin_token(body["admin_token"], user.id, household)
        assert payload["atv"] == household.admin_token_version

    def test_minted_token_authorizes_admin_mutation(self, auth_client, household):
        """Criterion 4, end to end: the minted token passes IsAdminProfile."""
        profile = _admin_profile(household)
        token = auth_client.post(_verify_url(profile), {"pin": PERSONAL_PIN}, format="json").json()["admin_token"]
        auth_client.credentials(HTTP_X_ADMIN_TOKEN=token)
        created = auth_client.post(
            "/api/profiles/",
            {"name": "New Kid", "role": "member"},
            format="json",
        )
        assert created.status_code == 201

    def test_master_pin_at_admin_profile_gate_also_mints(self, auth_client, household):
        """Master PIN stays the universal override — and proving it at an
        admin profile's gate is the same privilege proof as the master
        endpoint, so it mints too."""
        profile = _admin_profile(household)
        body = auth_client.post(_verify_url(profile), {"pin": MASTER_PIN}, format="json").json()
        assert body["valid"] is True
        assert "admin_token" in body

    def test_pin_never_returned_or_echoed(self, auth_client, household):
        """PINs stay hashed server-side and never appear in the response."""
        profile = _admin_profile(household)
        body = auth_client.post(_verify_url(profile), {"pin": PERSONAL_PIN}, format="json").json()
        assert PERSONAL_PIN not in str(body)
        assert set(body) == {"valid", "admin_token", "admin_token_expires_at"}


class TestPrivilegeBoundary:
    def test_member_pin_does_not_mint_admin_token(self, auth_client, household):
        """Criterion 5 — THE privilege boundary: a member/child profile's
        valid PIN unlocks the profile but never mints an admin token."""
        member = ProfileFactory(household=household, pin=make_password(MEMBER_PIN))
        body = auth_client.post(_verify_url(member), {"pin": MEMBER_PIN}, format="json").json()
        assert body["valid"] is True
        assert "admin_token" not in body

    def test_master_pin_at_member_profile_gate_does_not_mint(self, auth_client, household):
        """Even the master override at a MEMBER profile's gate stays a
        screen-unlock: minting is keyed on the profile row's role."""
        member = ProfileFactory(household=household, pin=make_password(MEMBER_PIN))
        body = auth_client.post(_verify_url(member), {"pin": MASTER_PIN}, format="json").json()
        assert body["valid"] is True
        assert "admin_token" not in body

    def test_pinless_admin_profile_never_mints_from_garbage(self, auth_client, household):
        """check_pin() passes any input when no PIN is stored (legacy
        pinless pass-through). That pass-through proves nothing and must
        not mint — else a kid holding the session JWT elevates by posting
        garbage at a pinless admin profile."""
        pinless_admin = _admin_profile(household, pin=None)
        body = auth_client.post(_verify_url(pinless_admin), {"pin": WRONG_PIN}, format="json").json()
        assert body["valid"] is True  # unchanged legacy behavior for screen flow
        assert "admin_token" not in body

    def test_wrong_pin_does_not_mint_and_reports_invalid(self, auth_client, household):
        profile = _admin_profile(household)
        body = auth_client.post(_verify_url(profile), {"pin": WRONG_PIN}, format="json").json()
        assert body == {"valid": False}


class TestSharedLockoutAndRevocation:
    def test_mint_path_respects_shared_lockout(self, auth_client, household):
        """Criterion 6: the mint path sits behind the same _enforce_pin_lockout
        + shared S1b counter — a personal-PIN brute force locks out exactly
        like the master endpoint, and the lock blocks minting even with the
        CORRECT pin."""
        profile = _admin_profile(household)
        for _ in range(PIN_FAILURE_THRESHOLD):
            resp = auth_client.post(_verify_url(profile), {"pin": WRONG_PIN}, format="json")
            assert resp.status_code == 200
            assert resp.json() == {"valid": False}
        locked = auth_client.post(_verify_url(profile), {"pin": PERSONAL_PIN}, format="json")
        assert locked.status_code == 429
        # The same failures lock the master endpoint too (shared counter).
        master_locked = auth_client.post("/api/household/verify-master-pin/", {"master_pin": MASTER_PIN}, format="json")
        assert master_locked.status_code == 429

    def test_personal_pin_failures_feed_household_counter(self, auth_client, household):
        profile = _admin_profile(household)
        auth_client.post(_verify_url(profile), {"pin": WRONG_PIN}, format="json")
        household.refresh_from_db()
        assert household.pin_failed_attempts == 1

    def test_master_pin_change_atv_bump_revokes_personal_pin_token(self, auth_client, household, user):
        """Criterion 6: tokens minted from a personal PIN are bound to atv,
        so the master-PIN change/recovery bump revokes them — the personal
        path cannot outlive a master rotation."""
        profile = _admin_profile(household)
        token = auth_client.post(_verify_url(profile), {"pin": PERSONAL_PIN}, format="json").json()["admin_token"]
        verify_admin_token(token, user.id, household)  # valid before the bump
        household.admin_token_version += 1
        household.save(update_fields=["admin_token_version"])
        with pytest.raises(AdminTokenInvalidError):
            verify_admin_token(token, user.id, household)


class TestMasterOverrideIntact:
    def test_master_pin_still_opens_every_profile_gate(self, auth_client, household):
        """Criterion 6: the universal override is untouched — master opens
        admin and member profile gates alike."""
        admin = _admin_profile(household)
        member = ProfileFactory(household=household, pin=make_password(MEMBER_PIN))
        for profile in (admin, member):
            body = auth_client.post(_verify_url(profile), {"pin": MASTER_PIN}, format="json").json()
            assert body["valid"] is True

    def test_personal_pin_distinct_from_master(self, auth_client, household):
        """Criterion 2: Profile.pin and Household.master_pin are separate
        credentials — each verifies only itself at the other's gate."""
        profile = _admin_profile(household)  # personal 1111, master 1234
        master_resp = auth_client.post("/api/household/verify-master-pin/", {"master_pin": PERSONAL_PIN}, format="json")
        assert master_resp.json()["valid"] is False
        profile_resp = auth_client.post(_verify_url(profile), {"pin": PERSONAL_PIN}, format="json")
        assert profile_resp.json()["valid"] is True
