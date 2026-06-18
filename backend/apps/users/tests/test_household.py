"""Tests for HouseholdView (get/patch) + CompleteOnboarding."""

from __future__ import annotations

import pytest

from apps.users.admin_token import issue_admin_token

pytestmark = pytest.mark.django_db

TIMEZONE_URL = "/api/household/timezone/"


class TestHouseholdGet:
    def test_returns_owner_household(self, auth_client, household):
        resp = auth_client.get("/api/household/")
        assert resp.status_code == 200
        assert resp.json()["name"] == household.name


class TestHouseholdPatch:
    def test_rename_household(self, auth_client, household):
        resp = auth_client.patch("/api/household/", {"name": "Renamed Fam"}, format="json")
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.name == "Renamed Fam"

    def test_change_master_pin_returns_fresh_admin_token(self, auth_client, household):
        old_version = household.admin_token_version
        resp = auth_client.patch("/api/household/", {"master_pin": "4321"}, format="json")
        assert resp.status_code == 200
        assert "admin_token" in resp.json()
        household.refresh_from_db()
        assert household.check_master_pin("4321")
        assert household.admin_token_version == old_version + 1  # bumped → old tokens invalid

    def test_invalid_master_pin_rejected(self, auth_client, household):
        resp = auth_client.patch("/api/household/", {"master_pin": "99"}, format="json")
        assert resp.status_code == 400


class TestReportTimezone:
    """SECURITY_SWEEP #9 — timezone stamp is admin-gated."""

    def test_non_admin_cannot_set_timezone(self, auth_client, household):
        resp = auth_client.post(TIMEZONE_URL, {"timezone": "America/New_York"}, format="json")
        assert resp.status_code == 403

    def test_admin_can_set_timezone(self, auth_client, household):
        token, _ = issue_admin_token(household)
        auth_client.credentials(HTTP_X_ADMIN_TOKEN=token)
        resp = auth_client.post(TIMEZONE_URL, {"timezone": "America/New_York"}, format="json")
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.timezone == "America/New_York"

    def test_admin_invalid_timezone_rejected(self, auth_client, household):
        token, _ = issue_admin_token(household)
        auth_client.credentials(HTTP_X_ADMIN_TOKEN=token)
        resp = auth_client.post(TIMEZONE_URL, {"timezone": "Not/A_Zone"}, format="json")
        assert resp.status_code == 400


class TestCompleteOnboarding:
    def test_stamps_completed_at_once(self, auth_client, household):
        assert household.onboarding_completed_at is None
        resp = auth_client.post("/api/household/complete-onboarding/", {}, format="json")
        assert resp.status_code == 200
        household.refresh_from_db()
        first = household.onboarding_completed_at
        assert first is not None
        # Idempotent — second call doesn't move the timestamp.
        auth_client.post("/api/household/complete-onboarding/", {}, format="json")
        household.refresh_from_db()
        assert household.onboarding_completed_at == first
