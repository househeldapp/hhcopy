"""Tests for the chore-photo upload endpoint + sign-on-read serialization.

Storage is mocked — no real S3/filesystem writes. Verifies auth/entitlement
gating, file-type + size validation, per-household key namespacing, and that
stored keys are turned into (signed) URLs on read.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from apps.chores.photo_storage import build_photo_key, is_our_photo_key
from apps.chores.serializers import ChoreInstanceSerializer
from factories import ChoreInstanceFactory, HouseholdSubscriptionFactory

pytestmark = pytest.mark.django_db

UPLOAD_URL = "/api/chores/upload-photo/"


@pytest.fixture()
def entitled_client(api_client, household):
    """Owner-authenticated client whose household has an active subscription."""
    HouseholdSubscriptionFactory(household=household, active=True)
    api_client.force_authenticate(user=household.owner)
    return api_client


# Real JPEG magic bytes (FF D8 FF …) so the Vuln #3 signature sniff accepts the
# body; padded to `size`. Tests that need a rejected body pass their own content.
_JPEG_MAGIC = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00"


def _jpeg(name="proof.jpg", size=1024, content_type="image/jpeg"):
    body = _JPEG_MAGIC + b"\x00" * max(0, size - len(_JPEG_MAGIC))
    return SimpleUploadedFile(name, body, content_type=content_type)


class TestUploadPhoto:
    def test_unauthenticated_401(self, api_client):
        assert api_client.post(UPLOAD_URL, {"photo": _jpeg()}, format="multipart").status_code == 401

    def test_without_entitlement_402(self, api_client, household):
        # Authenticated owner but no subscription → IsHouseholdEntitled.
        api_client.force_authenticate(user=household.owner)
        resp = api_client.post(UPLOAD_URL, {"photo": _jpeg()}, format="multipart")
        assert resp.status_code == 402

    @patch("apps.chores.views.default_storage")
    def test_valid_upload_returns_key_and_url(self, mock_storage, entitled_client, household):
        mock_storage.save.side_effect = lambda key, _f: key  # echo the key back
        mock_storage.url.return_value = "https://bucket.s3/signed?sig=abc"
        resp = entitled_client.post(UPLOAD_URL, {"photo": _jpeg()}, format="multipart")
        assert resp.status_code == 201
        body = resp.json()
        # Key is namespaced under the requester's own household — a user can
        # only ever create keys in their own prefix (tenant isolation).
        assert body["key"].startswith(f"chores/{household.id}/")
        assert body["url"] == "https://bucket.s3/signed?sig=abc"
        mock_storage.save.assert_called_once()

    @patch("apps.chores.views.default_storage")
    def test_invalid_file_type_400(self, _mock_storage, entitled_client):
        resp = entitled_client.post(
            UPLOAD_URL,
            {"photo": _jpeg(name="x.pdf", content_type="application/pdf")},
            format="multipart",
        )
        assert resp.status_code == 400
        assert "photo" in resp.json()

    @override_settings(CHORE_PHOTO_MAX_BYTES=10)
    @patch("apps.chores.views.default_storage")
    def test_file_too_large_400(self, _mock_storage, entitled_client):
        resp = entitled_client.post(UPLOAD_URL, {"photo": _jpeg(size=50)}, format="multipart")
        assert resp.status_code == 400
        assert "photo" in resp.json()

    def test_missing_photo_field_400(self, entitled_client):
        resp = entitled_client.post(UPLOAD_URL, {}, format="multipart")
        assert resp.status_code == 400


class TestPhotoStorageHelpers:
    def test_build_key_namespaced_and_recognized(self, household):
        key = build_photo_key(household.id)
        assert key.startswith(f"chores/{household.id}/")
        assert key.endswith(".jpg")
        assert is_our_photo_key(key)

    def test_is_our_photo_key_rejects_foreign(self):
        assert not is_our_photo_key("file:///var/mobile/x.jpg")
        assert not is_our_photo_key("https://evil.example/x.jpg")
        assert not is_our_photo_key("other-bucket/x.jpg")


class TestSignOnRead:
    @patch("apps.chores.photo_storage.default_storage")
    def test_serializer_signs_stored_keys(self, mock_storage, household):
        mock_storage.url.side_effect = lambda k: f"https://signed/{k}?sig=xyz"
        key = f"chores/{household.id}/20260101_a.jpg"
        inst = ChoreInstanceFactory()
        inst.photos = [key]
        inst.save(update_fields=["photos"])
        data = ChoreInstanceSerializer(inst).data
        # Stored value is the key; serialized value is a freshly-signed URL.
        assert inst.photos == [key]
        assert data["photos"] == [f"https://signed/{key}?sig=xyz"]

    @patch("apps.chores.photo_storage.default_storage")
    def test_empty_photos_serialize_to_empty_list(self, _mock_storage, household):
        inst = ChoreInstanceFactory()
        assert ChoreInstanceSerializer(inst).data["photos"] == []
