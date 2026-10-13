"""Tests for HouseholdView (get/patch) + CompleteOnboarding."""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.django_db

TIMEZONE_URL = "/api/household/timezone/"


class TestHouseholdGet:
    def test_returns_owner_household(self, auth_client, household):
        resp = auth_client.get("/api/household/")
        assert resp.status_code == 200
        assert resp.json()["name"] == household.name


class TestHouseholdPatch:
    def test_rename_household(self, parent_client, household):
        resp = parent_client.patch("/api/household/", {"name": "Renamed Fam"}, format="json")
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.name == "Renamed Fam"

    def test_change_master_pin_returns_fresh_admin_token(self, parent_client, household):
        old_version = household.admin_token_version
        resp = parent_client.patch("/api/household/", {"master_pin": "4321"}, format="json")
        assert resp.status_code == 200
        assert "admin_token" in resp.json()
        household.refresh_from_db()
        assert household.check_master_pin("4321")
        assert household.admin_token_version == old_version + 1  # bumped → old tokens invalid

    def test_invalid_master_pin_rejected(self, parent_client, household):
        resp = parent_client.patch("/api/household/", {"master_pin": "99"}, format="json")
        assert resp.status_code == 400

    # ---- UR #3: manual timezone + daily check-in hour --------------------

    def test_patch_timezone_flips_manually_set(self, parent_client, household):
        resp = parent_client.patch("/api/household/", {"timezone": "Europe/London"}, format="json")
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.timezone == "Europe/London"
        assert household.timezone_manually_set is True
        body = resp.json()
        assert body["timezone"] == "Europe/London"
        assert body["timezone_manually_set"] is True

    def test_patch_daily_checkin_hour(self, parent_client, household):
        resp = parent_client.patch("/api/household/", {"daily_checkin_hour": 6}, format="json")
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.daily_checkin_hour == 6
        # Setting the hour alone must NOT flip the timezone pin.
        assert household.timezone_manually_set is False
        assert resp.json()["daily_checkin_hour"] == 6

    def test_patch_invalid_timezone_rejected(self, parent_client, household):
        resp = parent_client.patch("/api/household/", {"timezone": "Mars/Olympus"}, format="json")
        assert resp.status_code == 400
        household.refresh_from_db()
        assert household.timezone_manually_set is False

    @pytest.mark.parametrize("bad", [24, -1, "8", 7.5, True])
    def test_patch_invalid_checkin_hour_rejected(self, parent_client, household, bad):
        resp = parent_client.patch("/api/household/", {"daily_checkin_hour": bad}, format="json")
        assert resp.status_code == 400
        household.refresh_from_db()
        assert household.daily_checkin_hour == 8  # unchanged default


class TestHouseholdGetExposesCheckinFields:
    def test_get_returns_tz_flag_and_hour(self, auth_client, household):
        body = auth_client.get("/api/household/").json()
        assert body["timezone"] == household.timezone
        assert body["timezone_manually_set"] is False
        assert body["daily_checkin_hour"] == 8


class TestReportTimezone:
    """Any authenticated member may stamp THEIR OWN household's tz (not
    admin-gated — see ReportTimezoneView; input is still validated)."""

    def test_authenticated_member_can_set_timezone(self, auth_client, household):
        resp = auth_client.post(TIMEZONE_URL, {"timezone": "America/New_York"}, format="json")
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.timezone == "America/New_York"

    def test_invalid_timezone_rejected(self, auth_client, household):
        resp = auth_client.post(TIMEZONE_URL, {"timezone": "Not/A_Zone"}, format="json")
        assert resp.status_code == 400

    def test_auto_capture_skipped_when_manually_set(self, auth_client, household):
        # UR #3: a parent-pinned timezone must survive the next login's
        # device auto-report — server-enforced skip.
        household.timezone = "Europe/London"
        household.timezone_manually_set = True
        household.save(update_fields=["timezone", "timezone_manually_set"])
        resp = auth_client.post(TIMEZONE_URL, {"timezone": "America/New_York"}, format="json")
        assert resp.status_code == 200
        assert resp.json() == {"timezone": "Europe/London", "timezone_manually_set": True}
        household.refresh_from_db()
        assert household.timezone == "Europe/London"

    def test_auto_capture_still_writes_when_not_manually_set(self, auth_client, household):
        assert household.timezone_manually_set is False
        resp = auth_client.post(TIMEZONE_URL, {"timezone": "America/Chicago"}, format="json")
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.timezone == "America/Chicago"
        # Auto-capture never sets the manual pin.
        assert household.timezone_manually_set is False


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
