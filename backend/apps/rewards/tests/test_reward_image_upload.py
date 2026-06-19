"""QA-7 PR-C — authenticated reward-image upload + sign-on-read.

Mirrors apps/chores/tests/test_upload_photo. Verifies auth/entitlement
gating, type/size validation, per-household key namespacing, and that the
RewardSerializer signs the stored key on read (and returns null for none).
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from apps.rewards.image_storage import build_reward_image_key
from apps.rewards.models import Reward
from apps.rewards.serializers import RewardSerializer
from factories import HouseholdSubscriptionFactory

pytestmark = pytest.mark.django_db

UPLOAD_URL = "/api/rewards/upload-image/"


@pytest.fixture()
def entitled_client(api_client, household):
    HouseholdSubscriptionFactory(household=household, active=True)
    api_client.force_authenticate(user=household.owner)
    return api_client


# Real JPEG magic bytes (FF D8 FF …) so the Vuln #3 signature sniff accepts the
# body; padded to `size`. Tests that need a rejected body pass their own content.
_JPEG_MAGIC = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00"


def _jpeg(name="reward.jpg", size=1024, content_type="image/jpeg"):
    body = _JPEG_MAGIC + b"\x00" * max(0, size - len(_JPEG_MAGIC))
    return SimpleUploadedFile(name, body, content_type=content_type)


class TestRewardImageUpload:
    def test_unauthenticated_401(self, api_client):
        assert api_client.post(UPLOAD_URL, {"image": _jpeg()}, format="multipart").status_code == 401

    def test_without_entitlement_402(self, api_client, household):
        api_client.force_authenticate(user=household.owner)
        resp = api_client.post(UPLOAD_URL, {"image": _jpeg()}, format="multipart")
        assert resp.status_code == 402

    @patch("apps.rewards.views.default_storage")
    def test_valid_upload_returns_key_and_url(self, mock_storage, entitled_client, household):
        mock_storage.save.side_effect = lambda key, _f: key
        mock_storage.url.return_value = "https://bucket.s3/signed?sig=abc"
        resp = entitled_client.post(UPLOAD_URL, {"image": _jpeg()}, format="multipart")
        assert resp.status_code == 201
        body = resp.json()
        # Key namespaced under the requester's own household (tenant isolation).
        assert body["key"].startswith(f"rewards/{household.id}/")
        assert body["url"] == "https://bucket.s3/signed?sig=abc"
        mock_storage.save.assert_called_once()

    @patch("apps.rewards.views.default_storage")
    def test_invalid_file_type_400(self, _mock_storage, entitled_client):
        resp = entitled_client.post(
            UPLOAD_URL,
            {"image": _jpeg(name="x.pdf", content_type="application/pdf")},
            format="multipart",
        )
        assert resp.status_code == 400
        assert "image" in resp.json()

    @override_settings(CHORE_PHOTO_MAX_BYTES=10)
    @patch("apps.rewards.views.default_storage")
    def test_file_too_large_400(self, _mock_storage, entitled_client):
        resp = entitled_client.post(UPLOAD_URL, {"image": _jpeg(size=50)}, format="multipart")
        assert resp.status_code == 400
        assert "image" in resp.json()

    def test_missing_image_field_400(self, entitled_client):
        assert entitled_client.post(UPLOAD_URL, {}, format="multipart").status_code == 400


class TestRewardImageHelpers:
    def test_build_reward_key_namespaced(self, household):
        key = build_reward_image_key(household.id)
        assert key.startswith(f"rewards/{household.id}/")
        assert key.endswith(".jpg")


class TestRewardSignOnRead:
    @patch("apps.chores.photo_storage.default_storage")
    def test_serializer_signs_stored_key(self, mock_storage, household):
        mock_storage.url.side_effect = lambda k: f"https://signed/{k}?sig=xyz"
        key = f"rewards/{household.id}/20260101_a.jpg"
        reward = Reward.objects.create(household=household, name="Movie", image_url=key)
        data = RewardSerializer(reward).data
        # Stored value is the key; serialized image_url is a signed URL.
        assert reward.image_url == key
        assert data["image_url"] == f"https://signed/{key}?sig=xyz"

    def test_empty_image_serializes_to_none(self, household):
        reward = Reward.objects.create(household=household, name="No image", image_url="")
        assert RewardSerializer(reward).data["image_url"] is None
