"""Tests for ProfileViewSet — read access, admin-gated writes, verify_pin."""

from __future__ import annotations

import pytest
from django.contrib.auth.hashers import make_password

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
