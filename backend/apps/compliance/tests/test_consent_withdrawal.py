"""Bryson #4 — Settings→Privacy consent withdrawal (DELETE semantics).

The consent email promises "withdrawing consent removes the child's
profile". The withdraw-consent endpoint is a thin wrapper: it writes the
CONSENT_WITHDRAWN audit (previously an enum with zero writers), flips
``coppa_consent_given`` False, and delegates to the already-verified
``delete_profile_data`` pipeline. These tests pin the acceptance criteria:

* the child's data is actually deleted (criterion 2);
* CONSENT_WITHDRAWN is written and consent flipped before deletion
  (criterion 3);
* re-adding a withdrawn child re-grants consent via household inheritance,
  no fresh verification (criterion 4 — locked product decision);
* deletion-evidence records retain the child's name (criterion 5 — locked);
* a refused deletion (last-admin guard) rolls the withdrawal back — no
  CONSENT_WITHDRAWN record without the deletion it promises.
"""

from __future__ import annotations

from datetime import date
from unittest.mock import patch

import pytest
from django.utils import timezone

from apps.compliance.models import ConsentAuditEntry, DataDeletionRequest
from apps.users.models import Profile
from factories import ProfileFactory

pytestmark = pytest.mark.django_db


def _withdraw_url(profile) -> str:
    return f"/api/compliance/profiles/{profile.id}/withdraw-consent/"


def _consented_child(household, name: str = "Emma") -> Profile:
    return ProfileFactory(
        household=household,
        name=name,
        date_of_birth=date(2018, 6, 1),
        coppa_consent_given=True,
        coppa_verification_method=Profile.VerificationMethod.STRIPE_CHARGE,
        coppa_verification_ref="pi_test_123",
    )


class TestConsentWithdrawal:
    def test_withdrawal_deletes_the_child(self, parent_client, household):
        """Criterion 2: withdrawal runs the real deletion — the profile row
        (and its cascade) is gone, and the deletion request COMPLETED."""
        child = _consented_child(household)
        child_id = child.id
        with patch("apps.chores.photo_storage.default_storage"):
            resp = parent_client.post(_withdraw_url(child))
        assert resp.status_code == 200
        assert resp.json()["status"] == DataDeletionRequest.Status.COMPLETED
        assert not Profile.objects.filter(pk=child_id).exists()

    def test_withdrawal_writes_consent_withdrawn_audit(self, parent_client, household):
        """Criterion 3: the CONSENT_WITHDRAWN action gets its first writer,
        alongside the deletion pipeline's REQUESTED/COMPLETED entries."""
        child = _consented_child(household)
        with patch("apps.chores.photo_storage.default_storage"):
            parent_client.post(_withdraw_url(child))
        actions = list(ConsentAuditEntry.objects.values_list("action", flat=True))
        assert ConsentAuditEntry.Action.CONSENT_WITHDRAWN in actions
        assert ConsentAuditEntry.Action.DELETION_REQUESTED in actions
        assert ConsentAuditEntry.Action.DELETION_COMPLETED in actions
        withdrawn = ConsentAuditEntry.objects.get(action=ConsentAuditEntry.Action.CONSENT_WITHDRAWN)
        assert withdrawn.scope["withdrawal_semantics"] == "delete"

    def test_consent_flag_flipped_before_deletion(self, parent_client, household):
        """Criterion 3: coppa_consent_given flips False (and the pre_save
        signal clears the date) before the row is deleted — visible in the
        CONSENT_WITHDRAWN entry's subject linkage being written pre-cascade."""
        child = _consented_child(household)
        flips: list[tuple[bool, object]] = []
        original_save = Profile.save

        def spy_save(self, *args, **kwargs):
            result = original_save(self, *args, **kwargs)
            # Capture AFTER save so the compliance pre_save signal (which
            # clears coppa_consent_date on the True->False flip) has run.
            if self.pk == child.pk:
                flips.append((self.coppa_consent_given, self.coppa_consent_date))
            return result

        with patch("apps.chores.photo_storage.default_storage"), patch.object(Profile, "save", spy_save):
            parent_client.post(_withdraw_url(child))
        assert (False, None) in flips  # consent False + date cleared, persisted pre-delete

    def test_evidence_retains_child_name(self, parent_client, household):
        """Criterion 5 (locked): DataDeletionRequest keeps the child's name
        as text after the cascade — deletion evidence, deliberately kept."""
        child = _consented_child(household, name="Emma")
        with patch("apps.chores.photo_storage.default_storage"):
            resp = parent_client.post(_withdraw_url(child))
        req = DataDeletionRequest.objects.get(pk=resp.json()["id"])
        assert req.subject_profile_name == "Emma"
        assert req.subject_profile is None  # FK nulled by cascade, name survives

    def test_readd_regrants_consent_via_inheritance(self, parent_client, household):
        """Criterion 4 (locked): after withdrawal, re-adding the same child
        re-grants consent through household.coppa_consent_at inheritance —
        no fresh verification round."""
        household.coppa_consent_at = timezone.now()
        household.coppa_consent_method = Profile.VerificationMethod.STRIPE_CHARGE
        household.save(update_fields=["coppa_consent_at", "coppa_consent_method"])
        child = _consented_child(household, name="Emma")
        with patch("apps.chores.photo_storage.default_storage"):
            parent_client.post(_withdraw_url(child))

        # Re-add through the real endpoint (admin-gated → mint a token).
        from apps.users.admin_token import issue_admin_token

        token, _ = issue_admin_token(household)
        parent_client.credentials(HTTP_X_ADMIN_TOKEN=token)
        resp = parent_client.post(
            "/api/profiles/",
            {"name": "Emma", "role": "member", "date_of_birth": "2018-06-01"},
            format="json",
        )
        assert resp.status_code == 201
        readded = Profile.objects.get(pk=resp.json()["id"])
        assert readded.coppa_consent_given is True
        assert readded.coppa_verification_ref == "household_inherited"

    def test_refused_deletion_rolls_back_withdrawal(self, parent_client, household):
        """If the deletion service refuses (last-admin guard), the whole
        withdrawal rolls back: profile intact, consent intact, and NO
        CONSENT_WITHDRAWN record for a deletion that never happened."""
        admin = ProfileFactory(household=household, admin=True, coppa_consent_given=True)
        resp = parent_client.post(_withdraw_url(admin))
        assert resp.status_code == 400
        admin.refresh_from_db()
        assert admin.coppa_consent_given is True
        assert not ConsentAuditEntry.objects.filter(action=ConsentAuditEntry.Action.CONSENT_WITHDRAWN).exists()

    def test_foreign_household_profile_404s(self, parent_client, household):
        """Ownership guard: another household's child is unreachable."""
        other_child = ProfileFactory()  # its own household via SubFactory
        resp = parent_client.post(_withdraw_url(other_child))
        assert resp.status_code == 404
        assert Profile.objects.filter(pk=other_child.pk).exists()
