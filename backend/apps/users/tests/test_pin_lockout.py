"""S1b — failure-based PIN-verify lockout (S1 audit #3 + #4).

The security control is keyed on FAILED attempts, per household — NOT a
blanket request rate. A family rapidly (and correctly) switching profiles
must never be throttled; only sustained wrong guesses trigger an escalating
backoff. The master-PIN and profile-PIN verify endpoints SHARE the
household counter, because profile-verify also accepts the master PIN as an
override and would otherwise be a brute-force bypass of the master lock.
"""

from __future__ import annotations

import pytest
from django.contrib.auth.hashers import make_password

from apps.users.models import PIN_FAILURE_THRESHOLD, Household
from factories import ProfileFactory

pytestmark = pytest.mark.django_db

MASTER_URL = "/api/household/verify-master-pin/"


def _profile_pin_url(profile) -> str:
    return f"/api/profiles/{profile.id}/verify_pin/"


class TestHouseholdLockoutModel:
    def test_below_threshold_not_locked(self, household: Household):
        for _ in range(PIN_FAILURE_THRESHOLD - 1):
            household.register_pin_failure()
        assert household.pin_lock_remaining() == 0

    def test_threshold_failure_locks(self, household: Household):
        for _ in range(PIN_FAILURE_THRESHOLD):
            household.register_pin_failure()
        assert household.pin_lock_remaining() > 0

    def test_backoff_escalates(self, household: Household):
        for _ in range(PIN_FAILURE_THRESHOLD):
            household.register_pin_failure()
        first = household.pin_lock_remaining()
        household.register_pin_failure()
        second = household.pin_lock_remaining()
        assert second > first

    def test_success_clears_counter_and_lock(self, household: Household):
        for _ in range(PIN_FAILURE_THRESHOLD):
            household.register_pin_failure()
        assert household.pin_lock_remaining() > 0
        household.register_pin_success()
        assert household.pin_lock_remaining() == 0
        assert household.pin_failed_attempts == 0

    def test_failure_increment_is_atomic_across_stale_reads(self, household: Household):
        """SECURITY_SWEEP #3 — concurrent wrong-PIN requests each load a fresh
        household before any writes (the race). The counter must advance once
        per failure (atomic F() increment), not be clobbered to 1."""
        h1 = Household.objects.get(pk=household.pk)
        h2 = Household.objects.get(pk=household.pk)
        h1.register_pin_failure()
        h2.register_pin_failure()
        household.refresh_from_db()
        assert household.pin_failed_attempts == 2

    def test_concurrent_stale_failures_still_engage_lockout(self, household: Household):
        """Threshold stale-read failures must still trip the lockout — the
        brute-force bypass would otherwise keep the count under threshold."""
        stale = [Household.objects.get(pk=household.pk) for _ in range(PIN_FAILURE_THRESHOLD)]
        for inst in stale:
            inst.register_pin_failure()
        household.refresh_from_db()
        assert household.pin_failed_attempts == PIN_FAILURE_THRESHOLD
        assert household.pin_lock_remaining() > 0


class TestMasterPinEndpointLockout:
    def test_wrong_pin_eventually_locks_429(self, auth_client, household):
        # The first THRESHOLD wrong guesses still answer 200 {valid:false};
        # the lock is enforced on the NEXT request.
        for _ in range(PIN_FAILURE_THRESHOLD):
            resp = auth_client.post(MASTER_URL, {"master_pin": "9999"}, format="json")
            assert resp.status_code == 200
            assert resp.json()["valid"] is False
        locked = auth_client.post(MASTER_URL, {"master_pin": "9999"}, format="json")
        assert locked.status_code == 429

    def test_correct_pin_resets_failures(self, auth_client, household):
        for _ in range(PIN_FAILURE_THRESHOLD - 1):
            auth_client.post(MASTER_URL, {"master_pin": "9999"}, format="json")
        # Correct PIN (HouseholdFactory sets '1234') succeeds AND resets.
        ok = auth_client.post(MASTER_URL, {"master_pin": "1234"}, format="json")
        assert ok.status_code == 200
        assert ok.json()["valid"] is True
        household.refresh_from_db()
        assert household.pin_failed_attempts == 0
        # Fresh budget: another wrong guess is still 200, not locked.
        again = auth_client.post(MASTER_URL, {"master_pin": "9999"}, format="json")
        assert again.status_code == 200

    def test_rapid_successful_verifies_never_throttled(self, auth_client, household):
        # The breakfast scenario: correct PINs never burn quota.
        for _ in range(PIN_FAILURE_THRESHOLD * 4):
            resp = auth_client.post(MASTER_URL, {"master_pin": "1234"}, format="json")
            assert resp.status_code == 200
            assert resp.json()["valid"] is True


class TestSharedLockoutAcrossEndpoints:
    def test_profile_verify_failures_lock_master_endpoint(self, auth_client, household):
        # profile-verify accepts the master PIN as override, so failures
        # there must count toward the SAME household lock.
        profile = ProfileFactory(household=household, pin=make_password("1111"))
        for _ in range(PIN_FAILURE_THRESHOLD):
            resp = auth_client.post(_profile_pin_url(profile), {"pin": "0000"}, format="json")
            assert resp.status_code == 200
        # Master endpoint is now locked by the profile-endpoint failures.
        locked = auth_client.post(MASTER_URL, {"master_pin": "9999"}, format="json")
        assert locked.status_code == 429
