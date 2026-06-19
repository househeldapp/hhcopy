"""R1 — signup re-architecture backend foundations.

signup-lite (User + Household only, no child data; dual-consent attestation
audited) and commit-setup (consent-gated, atomic full-setup creation, idempotent).
The legacy claim path is covered separately (test_signup_and_claim + regression).
"""

from __future__ import annotations

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.compliance.models import ConsentAuditEntry
from apps.users.models import Household, Profile, User

pytestmark = pytest.mark.django_db

SIGNUP_LITE_URL = "/api/auth/signup-lite/"
COMMIT_URL = "/api/onboarding/commit-setup/"


def _signup_lite_payload(**over):
    base = {
        "email": "parent@example.com",
        "password": "Str0ngTestP@ss2026!",
        "household_name": "Smith Family",
        "master_pin": "1234",
        "coppa_consent": True,
        "parental_disclosure_consent": True,
    }
    base.update(over)
    return base


def _setup_payload(**over):
    base = {
        "members": [
            {"name": "Mom", "role": "admin", "avatar_color": "#FF6347"},
            {"name": "Kid", "role": "member", "date_of_birth": "2018-05-01"},
        ],
        "chores": [],
        "rewards": [],
        "allowance": {"period": "disabled"},
    }
    base.update(over)
    return base


class TestSignupLite:
    def test_creates_user_and_household_only_no_profiles(self):
        resp = APIClient().post(SIGNUP_LITE_URL, _signup_lite_payload(), format="json")
        assert resp.status_code == 201, resp.content
        assert "access" in resp.json()["tokens"]
        user = User.objects.get(email="parent@example.com")
        household = Household.objects.get(owner=user)
        # No child data, no consent stamp (that lands on the $1 webhook).
        assert household.profiles.count() == 0
        assert household.coppa_consent_at is None
        assert household.coppa_verification_ref == ""

    def test_audits_dual_consent_attestation(self):
        APIClient().post(SIGNUP_LITE_URL, _signup_lite_payload(), format="json")
        user = User.objects.get(email="parent@example.com")
        actions = set(ConsentAuditEntry.objects.filter(actor=user).values_list("action", flat=True))
        assert ConsentAuditEntry.Action.CONSENT_GRANTED in actions
        assert ConsentAuditEntry.Action.THIRD_PARTY_DISCLOSURE_CONSENT in actions

    def test_rejects_without_consent(self):
        resp = APIClient().post(SIGNUP_LITE_URL, _signup_lite_payload(coppa_consent=False), format="json")
        assert resp.status_code == 400
        assert not User.objects.filter(email="parent@example.com").exists()

    def test_rejects_duplicate_email(self):
        User.objects.create_user(email="parent@example.com", password="x")
        resp = APIClient().post(SIGNUP_LITE_URL, _signup_lite_payload(), format="json")
        assert resp.status_code == 400


class TestCommitSetup:
    def _authed(self, household):
        client = APIClient()
        client.force_authenticate(user=household.owner)
        return client

    def _household(self, *, consented: bool):
        user = User.objects.create_user(email="p@example.com", password="x")
        hh = Household(owner=user, name="Fam")
        hh.set_master_pin("1234")
        if consented:
            hh.coppa_consent_at = timezone.now()
            hh.coppa_consent_method = Profile.VerificationMethod.STRIPE_CHARGE
            hh.coppa_verification_ref = "pi_real_charge_123"
        hh.save()
        return hh

    def test_rejects_when_consent_not_verified(self):
        hh = self._household(consented=False)
        resp = self._authed(hh).post(COMMIT_URL, _setup_payload(), format="json")
        assert resp.status_code == 409
        assert resp.json().get("code") == "consent_pending"
        assert hh.profiles.count() == 0  # no child rows pre-consent

    def test_succeeds_when_consent_verified_and_inherits_real_ref(self):
        hh = self._household(consented=True)
        resp = self._authed(hh).post(COMMIT_URL, _setup_payload(), format="json")
        assert resp.status_code == 201, resp.content
        kid = hh.profiles.get(name="Kid")
        assert kid.coppa_consent_given is True
        # The kid inherits the household's REAL charge ref (not a placeholder).
        assert kid.coppa_verification_ref == "pi_real_charge_123"

    def test_applies_disclosure_consent_from_signuplite_attestation(self):
        # Disclosure attestation recorded at signup-lite is applied to members.
        hh = self._household(consented=True)
        ConsentAuditEntry.objects.create(actor=hh.owner, action=ConsentAuditEntry.Action.THIRD_PARTY_DISCLOSURE_CONSENT)
        self._authed(hh).post(COMMIT_URL, _setup_payload(), format="json")
        kid = hh.profiles.get(name="Kid")
        assert kid.consent_third_party_disclosure is True

    def test_idempotent_refuses_second_commit(self):
        hh = self._household(consented=True)
        first = self._authed(hh).post(COMMIT_URL, _setup_payload(), format="json")
        assert first.status_code == 201
        second = self._authed(hh).post(COMMIT_URL, _setup_payload(), format="json")
        assert second.status_code == 409
        assert second.json().get("code") == "already_committed"
        assert hh.profiles.count() == 2  # not doubled

    def test_requires_auth(self):
        resp = APIClient().post(COMMIT_URL, _setup_payload(), format="json")
        assert resp.status_code in (401, 403)

    def test_atomic_rollback_on_midcreation_failure(self):
        # A malformed member mid-list must roll back the whole commit — no
        # orphaned profile rows (ATOMIC_REQUESTS-unset finding).
        hh = self._household(consented=True)
        bad = _setup_payload(
            members=[
                {"name": "Mom", "role": "admin"},
                {"name": "", "role": "member"},  # blank name → ValidationError mid-loop
            ]
        )
        resp = self._authed(hh).post(COMMIT_URL, bad, format="json")
        assert resp.status_code == 400
        assert hh.profiles.count() == 0  # rolled back fully, no orphan "Mom"
