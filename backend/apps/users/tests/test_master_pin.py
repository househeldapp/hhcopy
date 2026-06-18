"""Critical-path tests for master-PIN verify + recovery flow."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.core import mail
from django.utils import timezone

from apps.users.views import MAX_PIN_RESET_ATTEMPTS

pytestmark = pytest.mark.django_db


class TestVerifyMasterPin:
    def test_correct_pin_returns_admin_token(self, auth_client, household):
        # HouseholdFactory sets master PIN to '1234'.
        resp = auth_client.post("/api/household/verify-master-pin/", {"master_pin": "1234"}, format="json")
        assert resp.status_code == 200
        body = resp.json()
        assert body["valid"] is True
        assert "admin_token" in body

    def test_wrong_pin_returns_valid_false(self, auth_client, household):
        resp = auth_client.post("/api/household/verify-master-pin/", {"master_pin": "9999"}, format="json")
        assert resp.status_code == 200
        assert resp.json()["valid"] is False


class TestRecoverMasterPin:
    def test_known_email_sends_reset_code(self, api_client, household):
        resp = api_client.post(
            "/api/household/recover-master-pin/",
            {"email": household.owner.email},
            format="json",
        )
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.pin_reset_token  # a 6-digit code was set
        assert len(mail.outbox) == 1
        assert household.owner.email in mail.outbox[0].to

    def test_unknown_email_returns_200_without_leaking(self, api_client):
        resp = api_client.post(
            "/api/household/recover-master-pin/",
            {"email": "nobody@example.com"},
            format="json",
        )
        assert resp.status_code == 200
        assert len(mail.outbox) == 0


class TestConfirmMasterPinRecovery:
    def _prime_token(self, household, token="654321", expired=False, attempts=0):
        household.pin_reset_token = token
        household.pin_reset_expires_at = timezone.now() + timedelta(minutes=-1 if expired else 15)
        household.pin_reset_attempts = attempts
        household.save()
        return household

    def test_valid_token_resets_pin(self, api_client, household):
        self._prime_token(household, token="654321")
        resp = api_client.post(
            "/api/household/confirm-master-pin-recovery/",
            {"email": household.owner.email, "token": "654321", "new_pin": "4321"},
            format="json",
        )
        assert resp.status_code == 200
        household.refresh_from_db()
        assert household.check_master_pin("4321")
        assert household.pin_reset_token == ""  # token consumed

    def test_wrong_token_increments_attempts(self, api_client, household):
        self._prime_token(household, token="654321")
        resp = api_client.post(
            "/api/household/confirm-master-pin-recovery/",
            {"email": household.owner.email, "token": "000000", "new_pin": "4321"},
            format="json",
        )
        assert resp.status_code == 400
        household.refresh_from_db()
        assert household.pin_reset_attempts == 1
        assert household.check_master_pin("1234")  # unchanged

    def test_same_length_wrong_token_rejected(self, api_client, household):
        """SECURITY_SWEEP #10 — the code is compared with hmac.compare_digest
        (constant-time). A same-length code differing only in the first byte is
        still rejected. (Timing-constancy itself isn't unit-assertable; this
        guards the compare's correctness.)"""
        self._prime_token(household, token="654321")
        resp = api_client.post(
            "/api/household/confirm-master-pin-recovery/",
            {"email": household.owner.email, "token": "754321", "new_pin": "4321"},
            format="json",
        )
        assert resp.status_code == 400
        household.refresh_from_db()
        assert household.pin_reset_attempts == 1
        assert household.check_master_pin("1234")  # unchanged

    def test_expired_token_rejected(self, api_client, household):
        self._prime_token(household, token="654321", expired=True)
        resp = api_client.post(
            "/api/household/confirm-master-pin-recovery/",
            {"email": household.owner.email, "token": "654321", "new_pin": "4321"},
            format="json",
        )
        assert resp.status_code == 400

    def test_token_burned_after_max_attempts(self, api_client, household):
        self._prime_token(household, token="654321", attempts=MAX_PIN_RESET_ATTEMPTS)
        resp = api_client.post(
            "/api/household/confirm-master-pin-recovery/",
            {"email": household.owner.email, "token": "654321", "new_pin": "4321"},
            format="json",
        )
        assert resp.status_code == 400
        household.refresh_from_db()
        assert household.pin_reset_token == ""  # burned
