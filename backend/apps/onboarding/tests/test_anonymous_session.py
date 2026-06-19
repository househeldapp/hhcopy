"""Tests for the AnonymousSession model + expire_anonymous_sessions command.

Covers the contract that the rest of Phase 3 backend code depends on:
- expires_at auto-stamps to created_at + 7 days
- is_expired / is_claimed properties
- mark_claimed transitions state correctly
- expire_anonymous_sessions deletes only unclaimed + expired rows
"""

from __future__ import annotations

from datetime import timedelta
from io import StringIO
from unittest.mock import patch

import pytest
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.onboarding.models import SESSION_TTL, AnonymousSession
from apps.users.models import User

UPLOAD_URL = "/api/anonymous-session/upload-image/"


@pytest.mark.django_db
class TestAnonymousSessionModel:
    def test_create_sets_expires_at_to_7_days_from_now(self):
        """A fresh session expires 7 days after creation by default."""
        before = timezone.now()
        session = AnonymousSession.objects.create()
        after = timezone.now()

        # expires_at should be within (before + TTL, after + TTL)
        assert session.expires_at >= before + SESSION_TTL
        assert session.expires_at <= after + SESSION_TTL

    def test_data_defaults_to_empty_dict(self):
        session = AnonymousSession.objects.create()
        assert session.data == {}

    def test_data_can_hold_nested_setup_state(self):
        payload = {
            "members": [
                {"name": "Mom", "role": "admin"},
                {"name": "Emma", "role": "member", "date_of_birth": "2014-05-10"},
            ],
            "chores": ["walk_dog", "wash_dishes"],
            "allowance_period": "weekly",
        }
        session = AnonymousSession.objects.create(data=payload)
        session.refresh_from_db()
        assert session.data == payload

    def test_is_expired_false_immediately_after_creation(self):
        session = AnonymousSession.objects.create()
        assert session.is_expired is False

    def test_is_expired_true_when_expires_at_in_past(self):
        session = AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(seconds=1))
        assert session.is_expired is True

    def test_is_claimed_false_when_no_user(self):
        session = AnonymousSession.objects.create()
        assert session.is_claimed is False

    def test_is_claimed_true_after_mark_claimed(self):
        user = User.objects.create_user(email="claimer@example.com", password="pw")
        session = AnonymousSession.objects.create()

        session.mark_claimed(user)
        session.refresh_from_db()

        assert session.is_claimed is True
        assert session.claimed_by_user == user
        assert session.claimed_at is not None

    def test_explicit_expires_at_is_preserved(self):
        """Callers can override the auto-stamped TTL when they need to."""
        custom_expiry = timezone.now() + timedelta(days=30)
        session = AnonymousSession.objects.create(expires_at=custom_expiry)
        # Stored expiry matches what was passed, modulo DB datetime precision.
        assert abs((session.expires_at - custom_expiry).total_seconds()) < 1

    def test_subsequent_save_does_not_reset_expires_at(self):
        """Once stamped, expires_at sticks across updates to data."""
        session = AnonymousSession.objects.create()
        original_expires = session.expires_at

        session.data = {"members": [{"name": "Mom"}]}
        session.save()

        session.refresh_from_db()
        assert session.expires_at == original_expires

    def test_user_deletion_nulls_the_fk_without_deleting_the_session(self):
        """Historical claim records survive User.delete via SET_NULL."""
        user = User.objects.create_user(email="ephemeral@example.com", password="pw")
        session = AnonymousSession.objects.create()
        session.mark_claimed(user)

        user.delete()
        session.refresh_from_db()

        assert session.claimed_by_user_id is None
        # claimed_at stays — we know it was once claimed even if we can't
        # remember by whom.
        assert session.claimed_at is not None


@pytest.mark.django_db
class TestExpireAnonymousSessionsCommand:
    def _run(self) -> str:
        out = StringIO()
        call_command("expire_anonymous_sessions", stdout=out)
        return out.getvalue()

    def test_deletes_unclaimed_expired_session(self):
        AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(hours=1))

        output = self._run()

        assert AnonymousSession.objects.count() == 0
        assert "Deleted 1 expired" in output

    def test_preserves_unexpired_unclaimed_session(self):
        AnonymousSession.objects.create()  # fresh, expires_at = now + 7 days

        self._run()

        assert AnonymousSession.objects.count() == 1

    def test_preserves_claimed_session_even_when_expired(self):
        """A historical claim record is never reaped by the cron."""
        user = User.objects.create_user(email="historical@example.com", password="pw")
        expired_claimed = AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(days=30))
        expired_claimed.mark_claimed(user)

        self._run()

        assert AnonymousSession.objects.filter(pk=expired_claimed.pk).exists()

    def test_idempotent_second_run_is_noop(self):
        AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(hours=1))

        self._run()
        second_output = self._run()

        assert AnonymousSession.objects.count() == 0
        assert "Deleted 0 expired" in second_output

    def test_mixed_population(self):
        """One sweep through the realistic mix: 2 to delete, 3 to keep."""
        # To be deleted: unclaimed + expired
        AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(hours=2))
        AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(days=1))

        # To be kept: unclaimed but not yet expired
        AnonymousSession.objects.create()

        # To be kept: claimed + still alive
        u1 = User.objects.create_user(email="u1@example.com", password="pw")
        s = AnonymousSession.objects.create()
        s.mark_claimed(u1)

        # To be kept: claimed + expired (historical record)
        u2 = User.objects.create_user(email="u2@example.com", password="pw")
        s2 = AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(days=10))
        s2.mark_claimed(u2)

        output = self._run()

        assert AnonymousSession.objects.count() == 3
        assert "Deleted 2 expired" in output

    def test_purges_orphaned_setup_images(self):
        """QA-7 PR-C: an expired unclaimed session's temp reward images
        (setup/{id}/…) are deleted when its row is reaped."""
        session = AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(hours=1))
        setup_key = f"setup/{session.id}/orphan.jpg"
        default_storage.save(setup_key, ContentFile(b"x"))
        try:
            output = self._run()
            assert not default_storage.exists(setup_key)
            assert AnonymousSession.objects.count() == 0
            assert "purged 1 orphaned setup image" in output
        finally:
            if default_storage.exists(setup_key):
                default_storage.delete(setup_key)


@pytest.mark.django_db
class TestSetupImageUpload:
    """QA-7 PR-C — anonymous reward-image upload during setup."""

    def _img(self, name="r.jpg", size=512, content_type="image/jpeg"):
        # Real JPEG magic bytes so the Vuln #3 signature sniff accepts the body.
        magic = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00"
        body = magic + b"\x00" * max(0, size - len(magic))
        return SimpleUploadedFile(name, body, content_type=content_type)

    @patch("apps.onboarding.views.default_storage")
    def test_valid_upload_returns_setup_key(self, mock_storage):
        mock_storage.save.side_effect = lambda k, _f: k
        mock_storage.url.return_value = "https://signed/x"
        session = AnonymousSession.objects.create()
        resp = APIClient().post(
            UPLOAD_URL,
            {"image": self._img(), "anonymous_session_id": str(session.id)},
            format="multipart",
        )
        assert resp.status_code == 201, resp.data
        assert resp.json()["key"].startswith(f"setup/{session.id}/")

    def test_missing_session_id_400(self):
        resp = APIClient().post(UPLOAD_URL, {"image": self._img()}, format="multipart")
        assert resp.status_code == 400
        assert "anonymous_session_id" in resp.data

    def test_expired_session_rejected(self):
        session = AnonymousSession.objects.create(expires_at=timezone.now() - timedelta(seconds=1))
        resp = APIClient().post(
            UPLOAD_URL,
            {"image": self._img(), "anonymous_session_id": str(session.id)},
            format="multipart",
        )
        assert resp.status_code == 400
        assert "anonymous_session_id" in resp.data

    def test_claimed_session_rejected(self):
        user = User.objects.create_user(email="claimed@example.com", password="pw")
        session = AnonymousSession.objects.create()
        session.mark_claimed(user)
        resp = APIClient().post(
            UPLOAD_URL,
            {"image": self._img(), "anonymous_session_id": str(session.id)},
            format="multipart",
        )
        assert resp.status_code == 400

    @patch("apps.onboarding.views.default_storage")
    def test_invalid_file_type_400(self, _mock_storage):
        session = AnonymousSession.objects.create()
        resp = APIClient().post(
            UPLOAD_URL,
            {
                "image": self._img(name="x.pdf", content_type="application/pdf"),
                "anonymous_session_id": str(session.id),
            },
            format="multipart",
        )
        assert resp.status_code == 400
        assert "image" in resp.json()
