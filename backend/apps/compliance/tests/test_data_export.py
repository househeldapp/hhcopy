"""T-1 Phase B (Backend P0) — COPPA parent data-rights coverage.

Covers the data-export path (`build_profile_export` + `export_profile_data`) and
the three previously-uncovered data-rights views: profile data-export,
third-party-disclosure toggle, and the read-only consent audit-log viewset.

Profile deletion is covered separately in `test_profile_deletion.py`; this file
does not duplicate it.
"""

from unittest.mock import patch

import pytest

from apps.compliance.models import ConsentAuditEntry, DataExportRequest
from apps.compliance.services import VPCError, build_profile_export, export_profile_data
from factories import (
    ChoreInstanceFactory,
    HouseholdFactory,
    ProfileFactory,
    RedemptionFactory,
    UserFactory,
)

SERVICES = "apps.compliance.services"


def _audit(action, profile):
    return ConsentAuditEntry.objects.filter(action=action, subject_profile=profile)


def _export_url(profile):
    return f"/api/compliance/profiles/{profile.id}/data-export/"


def _third_party_url(profile):
    return f"/api/compliance/profiles/{profile.id}/third-party-disclosure/"


# ---------------------------------------------------------------------------
# build_profile_export — the JSON-serializable dump
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestBuildProfileExport:
    EXPECTED_KEYS = {
        "profile",
        "chore_assignments",
        "chore_instances",
        "badges",
        "chore_progress",
        "xp_transactions",
        "redemptions",
        "allowance_payments",
        "point_adjustments",
        "point_transactions",
        "notifications",
        "device_tokens",
        "consent_audit_log",
    }

    def test_returns_all_sections_for_empty_profile(self, household):
        profile = ProfileFactory(household=household)
        export = build_profile_export(profile)
        assert self.EXPECTED_KEYS.issubset(export)
        # Profile block is JSON-serializable: UUID id stringified, dates ISO.
        assert export["profile"]["id"] == str(profile.id)
        assert isinstance(export["profile"]["id"], str)

    def test_serializes_related_rows(self, household):
        profile = ProfileFactory(household=household)
        ChoreInstanceFactory(assigned_to=profile, photos=["chores/abc.jpg"])
        RedemptionFactory(profile=profile)
        export = build_profile_export(profile)
        assert len(export["chore_instances"]) == 1
        assert len(export["redemptions"]) == 1
        # Nested values are serialized (no raw UUID/datetime leaks → all JSON-native).
        import json

        json.dumps(export)  # raises TypeError if anything is non-serializable

    def test_includes_consent_audit_trail(self, household, user):
        profile = ProfileFactory(household=household)
        ConsentAuditEntry.objects.create(
            action=ConsentAuditEntry.Action.CONSENT_GRANTED,
            actor=user,
            subject_profile=profile,
        )
        export = build_profile_export(profile)
        actions = [e["action"] for e in export["consent_audit_log"]]
        assert "consent_granted" in actions


# ---------------------------------------------------------------------------
# export_profile_data — request record + audit + failure handling
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestExportProfileData:
    def test_happy_path_completes_and_logs(self, household, user):
        profile = ProfileFactory(household=household)
        req = export_profile_data(actor=user, subject_profile=profile)
        assert req.status == DataExportRequest.Status.COMPLETED
        assert req.payload is not None
        assert req.payload["profile"]["id"] == str(profile.id)
        assert req.completed_at is not None
        assert _audit(ConsentAuditEntry.Action.DATA_EXPORTED, profile).exists()

    def test_rejects_other_households_profile(self, user):
        other = ProfileFactory(household=HouseholdFactory(owner=UserFactory()))
        with pytest.raises(VPCError, match="your own household"):
            export_profile_data(actor=user, subject_profile=other)
        assert not DataExportRequest.objects.filter(subject_profile=other).exists()

    def test_build_failure_persists_failed_record_and_raises(self, household, user):
        # COPPA audit-trail durability (P1 fix): the DataExportRequest is created
        # and its status=FAILED written OUTSIDE the success-path atomic block, so
        # a build failure leaves a PERSISTED FAILED record (not rolled away). The
        # DATA_EXPORTED audit is NOT written — the export never completed.
        profile = ProfileFactory(household=household)
        with (
            patch(f"{SERVICES}.build_profile_export", side_effect=RuntimeError("boom")),
            pytest.raises(VPCError, match="Export failed"),
        ):
            export_profile_data(actor=user, subject_profile=profile)
        req = DataExportRequest.objects.filter(subject_profile=profile).first()
        assert req is not None
        assert req.status == DataExportRequest.Status.FAILED
        assert not _audit(ConsentAuditEntry.Action.DATA_EXPORTED, profile).exists()


# ---------------------------------------------------------------------------
# Data-export endpoint (DRF HTTP)
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestDataExportEndpoint:
    def test_requires_auth(self, api_client, household):
        profile = ProfileFactory(household=household)
        resp = api_client.post(_export_url(profile))
        assert resp.status_code in (401, 403)

    def test_returns_completed_export(self, parent_client, household):
        profile = ProfileFactory(household=household)
        resp = parent_client.post(_export_url(profile))
        assert resp.status_code == 200
        assert resp.data["status"] == DataExportRequest.Status.COMPLETED
        assert resp.data["payload"]["profile"]["id"] == str(profile.id)

    def test_cross_household_rejected(self, parent_client):
        other = ProfileFactory(household=HouseholdFactory(owner=UserFactory()))
        resp = parent_client.post(_export_url(other))
        assert resp.status_code in (400, 403, 404)


# ---------------------------------------------------------------------------
# Third-party disclosure consent toggle
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestThirdPartyDisclosureEndpoint:
    def test_grant_sets_flag_and_logs(self, parent_client, household):
        profile = ProfileFactory(household=household)
        resp = parent_client.post(_third_party_url(profile), {"consent": True}, format="json")
        assert resp.status_code == 200
        assert resp.data["consent_third_party_disclosure"] is True
        profile.refresh_from_db()
        assert profile.consent_third_party_disclosure is True
        assert _audit(ConsentAuditEntry.Action.THIRD_PARTY_DISCLOSURE_CONSENT, profile).exists()

    def test_revoke_clears_flag_and_logs(self, parent_client, household):
        profile = ProfileFactory(household=household, consent_third_party_disclosure=True)
        resp = parent_client.post(_third_party_url(profile), {"consent": False}, format="json")
        assert resp.status_code == 200
        assert resp.data["consent_third_party_disclosure"] is False
        profile.refresh_from_db()
        assert profile.consent_third_party_disclosure is False
        assert _audit(ConsentAuditEntry.Action.THIRD_PARTY_DISCLOSURE_REVOKED, profile).exists()


# ---------------------------------------------------------------------------
# Consent audit-log viewset (read-only, scoped to owner's household)
# ---------------------------------------------------------------------------
@pytest.mark.django_db
class TestAuditLogViewSet:
    URL = "/api/compliance/audit-log/"

    def test_requires_auth(self, api_client):
        assert api_client.get(self.URL).status_code in (401, 403)

    def test_lists_own_household_entries_only(self, parent_client, household, user):
        mine = ProfileFactory(household=household)
        ConsentAuditEntry.objects.create(
            action=ConsentAuditEntry.Action.CONSENT_GRANTED, actor=user, subject_profile=mine
        )
        other = ProfileFactory(household=HouseholdFactory(owner=UserFactory()))
        ConsentAuditEntry.objects.create(
            action=ConsentAuditEntry.Action.CONSENT_GRANTED, actor=other.household.owner, subject_profile=other
        )
        resp = parent_client.get(self.URL)
        assert resp.status_code == 200
        rows = resp.data["results"] if isinstance(resp.data, dict) and "results" in resp.data else resp.data
        subject_ids = {str(r["subject_profile"]) for r in rows}
        assert str(mine.id) in subject_ids
        assert str(other.id) not in subject_ids

    def test_profile_query_param_filters(self, parent_client, household, user):
        a = ProfileFactory(household=household)
        b = ProfileFactory(household=household)
        for p in (a, b):
            ConsentAuditEntry.objects.create(
                action=ConsentAuditEntry.Action.CONSENT_GRANTED, actor=user, subject_profile=p
            )
        resp = parent_client.get(self.URL, {"profile": str(a.id)})
        assert resp.status_code == 200
        rows = resp.data["results"] if isinstance(resp.data, dict) and "results" in resp.data else resp.data
        subject_ids = {str(r["subject_profile"]) for r in rows}
        assert subject_ids == {str(a.id)}
