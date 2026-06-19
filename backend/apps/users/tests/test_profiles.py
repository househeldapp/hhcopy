"""Tests for ProfileViewSet — read access, admin-gated writes, verify_pin."""

from __future__ import annotations

from datetime import date

import pytest
from django.contrib.auth.hashers import make_password
from django.utils import timezone

from apps.users.admin_token import issue_admin_token
from apps.users.models import Profile
from factories import ChoreInstanceFactory, ProfileFactory


def _rows(resp):
    """Unwrap a DRF list response (paginated dict or bare list)."""
    data = resp.json()
    return data["results"] if isinstance(data, dict) else data


pytestmark = pytest.mark.django_db


def _admin_client(api_client, household):
    """Authenticate as the owner + attach a valid admin token header."""
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


class TestProfileReads:
    def test_lists_only_own_household_profiles(self, auth_client, household):
        ProfileFactory(household=household, name="Mine")
        ProfileFactory(name="Someone Else")  # different household
        resp = auth_client.get("/api/profiles/")
        assert resp.status_code == 200
        names = {p["name"] for p in _rows(resp)}
        assert "Mine" in names
        assert "Someone Else" not in names


class TestProfileVerifyPin:
    def test_master_pin_overrides_profile_pin(self, auth_client, household):
        profile = ProfileFactory(household=household)
        resp = auth_client.post(f"/api/profiles/{profile.id}/verify_pin/", {"pin": "1234"}, format="json")
        assert resp.status_code == 200
        assert resp.json()["valid"] is True  # household master PIN is '1234'

    def test_wrong_pin_invalid(self, auth_client, household):
        # A profile WITH its own PIN set — wrong PIN (and not the master) → invalid.
        profile = ProfileFactory(household=household, pin=make_password("1111"))
        resp = auth_client.post(f"/api/profiles/{profile.id}/verify_pin/", {"pin": "0000"}, format="json")
        assert resp.status_code == 200
        assert resp.json()["valid"] is False

    def test_profile_without_pin_passes(self, auth_client, household):
        # No PIN set → no gate → any input is valid (per Profile.check_pin).
        profile = ProfileFactory(household=household, pin="")
        resp = auth_client.post(f"/api/profiles/{profile.id}/verify_pin/", {"pin": "9999"}, format="json")
        assert resp.status_code == 200
        assert resp.json()["valid"] is True


class TestProfileWritesAdminGated:
    def test_create_without_admin_token_forbidden(self, auth_client, household):
        resp = auth_client.post("/api/profiles/", {"name": "New Kid", "role": "member"}, format="json")
        assert resp.status_code == 403

    def test_create_with_admin_token_succeeds(self, api_client, household):
        client = _admin_client(api_client, household)
        resp = client.post("/api/profiles/", {"name": "New Kid", "role": "member"}, format="json")
        assert resp.status_code == 201
        assert Profile.objects.filter(household=household, name="New Kid").exists()

    def test_cannot_delete_last_admin(self, api_client, household):
        client = _admin_client(api_client, household)
        admin = ProfileFactory(household=household, admin=True)
        resp = client.delete(f"/api/profiles/{admin.id}/")
        assert resp.status_code == 403  # PermissionDenied — last admin guard
        assert Profile.objects.filter(pk=admin.id).exists()


class TestCoppaConsentInheritance:
    """Vuln PR-1 #4: in a VPC-verified household, a newly-added under-13 member
    inherits COPPA consent in the same create request.

    Regression for a property-called-as-method bug: ``perform_create`` invoked
    ``profile.is_under_13()`` but ``is_under_13`` is a ``@property``, so the call
    raised ``TypeError`` → 500. Because the profile is saved *before* that block,
    the child persisted with ``coppa_consent_given=False`` inside a verified
    household — the opposite of the intended inheritance.
    """

    def _verify_household(self, household):
        household.coppa_consent_at = timezone.now()
        household.save(update_fields=["coppa_consent_at"])

    def test_second_under_13_child_inherits_consent(self, api_client, household):
        self._verify_household(household)
        client = _admin_client(api_client, household)
        dob = date(date.today().year - 5, 1, 1)  # ~5 years old → under 13
        resp = client.post(
            "/api/profiles/",
            {"name": "Second Kid", "role": "member", "date_of_birth": dob.isoformat()},
            format="json",
        )
        assert resp.status_code == 201, resp.content
        created = Profile.objects.get(id=resp.json()["id"])
        assert created.coppa_consent_given is True
        assert created.coppa_verification_ref == "household_inherited"
        assert created.coppa_verification_method == Profile.VerificationMethod.STRIPE_CHARGE

    def test_over_13_member_does_not_inherit(self, api_client, household):
        # The is_under_13 branch must still gate correctly: a 13+ member added to
        # a verified household does NOT auto-inherit consent.
        self._verify_household(household)
        client = _admin_client(api_client, household)
        dob = date(date.today().year - 20, 1, 1)  # adult → not under 13
        resp = client.post(
            "/api/profiles/",
            {"name": "Teen", "role": "member", "date_of_birth": dob.isoformat()},
            format="json",
        )
        assert resp.status_code == 201, resp.content
        created = Profile.objects.get(id=resp.json()["id"])
        assert created.coppa_consent_given is False


class TestProfileDeleteRoutesThroughCompliance:
    """The plain REST DELETE must NOT bypass the compliance pipeline (S1
    audit finding #2): deleting a profile has to produce an audit + deletion
    record and clean up the child's S3 photos, exactly like the dedicated
    compliance deletion endpoint."""

    def test_delete_creates_compliance_records_and_cleans_s3(self, api_client, household):
        from unittest.mock import patch

        from apps.compliance.models import ConsentAuditEntry, DataDeletionRequest

        # Need an admin so the deleted member is not the last admin.
        ProfileFactory(household=household, admin=True)
        child = ProfileFactory(household=household)
        inst = ChoreInstanceFactory(assigned_to=child)
        key = f"chores/{household.id}/20260101000001_abc.jpg"
        inst.photos = [key]
        inst.save(update_fields=["photos"])

        client = _admin_client(api_client, household)
        with patch("apps.chores.photo_storage.default_storage") as storage:
            resp = client.delete(f"/api/profiles/{child.id}/")

        assert resp.status_code == 204
        assert not Profile.objects.filter(pk=child.id).exists()
        # Bypass is closed: a deletion record + audit trail now exist.
        assert DataDeletionRequest.objects.filter(subject_profile_name=child.name).exists()
        assert ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.DELETION_COMPLETED).exists()
        # And the child's photo was removed from S3.
        storage.delete.assert_called_once_with(key)
