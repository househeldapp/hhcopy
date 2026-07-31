"""Profile-avatar upload + sign-on-read + household-scoped key writes.

The avatar was the one image field still sending a local ``file://`` URI into
a DRF ``URLField`` (400 "Enter a valid URL." — the feature never worked). This
mirrors apps/rewards/tests/test_reward_image_upload +
test_reward_image_key_validation: auth gating, type/size validation,
per-household key namespacing, sign-on-read on BOTH read paths, and rejection
of cross-household keys.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from apps.users.admin_token import issue_admin_token
from apps.users.avatar_storage import build_avatar_key, is_household_avatar_key, is_our_avatar_key
from apps.users.serializers import ProfileSerializer
from factories import HouseholdFactory, ProfileFactory

pytestmark = pytest.mark.django_db

UPLOAD_URL = "/api/profiles/avatar-upload/"
PROFILES_URL = "/api/profiles/"

# Real JPEG magic bytes (FF D8 FF …) so the Vuln #3 signature sniff accepts the
# body; padded to `size`. Tests needing a rejected body pass their own content.
_JPEG_MAGIC = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00"


def _jpeg(name="avatar.jpg", size=1024, content_type="image/jpeg"):
    body = _JPEG_MAGIC + b"\x00" * max(0, size - len(_JPEG_MAGIC))
    return SimpleUploadedFile(name, body, content_type=content_type)


@pytest.fixture()
def admin_client(api_client, household):
    """Owner JWT + admin token — the same gate as editing a profile."""
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


class TestProfileAvatarUpload:
    def test_unauthenticated_401(self, api_client):
        assert api_client.post(UPLOAD_URL, {"image": _jpeg()}, format="multipart").status_code == 401

    def test_authenticated_without_admin_token_403(self, api_client, household):
        """Uploading is gated exactly like profile PATCH — owner JWT alone is not enough."""
        api_client.force_authenticate(user=household.owner)
        resp = api_client.post(UPLOAD_URL, {"image": _jpeg()}, format="multipart")
        assert resp.status_code == 403

    @patch("apps.users.views.default_storage")
    def test_valid_upload_returns_key_and_url(self, mock_storage, admin_client, household):
        mock_storage.save.side_effect = lambda key, _f: key
        mock_storage.url.return_value = "https://bucket.s3/signed?sig=abc"
        resp = admin_client.post(UPLOAD_URL, {"image": _jpeg()}, format="multipart")
        assert resp.status_code == 201
        body = resp.json()
        # Key namespaced under the requester's own household (tenant isolation).
        assert body["key"].startswith(f"avatars/{household.id}/")
        assert body["url"] == "https://bucket.s3/signed?sig=abc"
        mock_storage.save.assert_called_once()

    @patch("apps.users.views.default_storage")
    def test_invalid_file_type_400(self, _mock_storage, admin_client):
        resp = admin_client.post(
            UPLOAD_URL,
            {"image": _jpeg(name="x.pdf", content_type="application/pdf")},
            format="multipart",
        )
        assert resp.status_code == 400
        assert "image" in resp.json()

    @patch("apps.users.views.default_storage")
    def test_content_type_lie_rejected_by_signature_sniff(self, _mock_storage, admin_client):
        """A declared image/jpeg whose bytes aren't an image still fails (Vuln #3 parity)."""
        bad = SimpleUploadedFile("x.jpg", b"GIF89a" + b"\x00" * 64, content_type="image/jpeg")
        resp = admin_client.post(UPLOAD_URL, {"image": bad}, format="multipart")
        assert resp.status_code == 400
        assert "image" in resp.json()

    @override_settings(CHORE_PHOTO_MAX_BYTES=10)
    @patch("apps.users.views.default_storage")
    def test_file_too_large_400(self, _mock_storage, admin_client):
        resp = admin_client.post(UPLOAD_URL, {"image": _jpeg(size=50)}, format="multipart")
        assert resp.status_code == 400
        assert "image" in resp.json()

    def test_missing_image_field_400(self, admin_client):
        assert admin_client.post(UPLOAD_URL, {}, format="multipart").status_code == 400

    def test_upload_route_not_shadowed_by_profile_detail(self, admin_client):
        """The route must resolve to the upload view, not profiles/{pk} with pk='avatar-upload'.

        DRF's default lookup regex is ``[^/.]+``, so registering this path after
        the router include would 404-as-a-bad-pk instead of uploading.
        """
        # A GET is not allowed on the upload view (405) — a detail route would 404.
        assert admin_client.get(UPLOAD_URL).status_code == 405


class TestAvatarStorageHelpers:
    def test_build_avatar_key_namespaced(self, household):
        key = build_avatar_key(household.id)
        assert key.startswith(f"avatars/{household.id}/")
        assert key.endswith(".jpg")

    def test_is_our_avatar_key(self, household):
        assert is_our_avatar_key(f"avatars/{household.id}/a.jpg")
        assert not is_our_avatar_key(f"chores/{household.id}/a.jpg")
        assert not is_our_avatar_key("https://example.com/a.jpg")
        assert not is_our_avatar_key(None)

    def test_is_household_avatar_key_scopes_to_segment(self, household):
        other = HouseholdFactory()
        assert is_household_avatar_key(f"avatars/{household.id}/a.jpg", household.id)
        assert not is_household_avatar_key(f"avatars/{other.id}/a.jpg", household.id)
        # Prefix-adjacent forgery: another household id that merely starts the same.
        assert not is_household_avatar_key(f"avatars/{household.id}x/a.jpg", household.id)


class TestAvatarSignOnRead:
    @patch("apps.chores.photo_storage.default_storage")
    def test_serializer_signs_stored_key(self, mock_storage, household):
        mock_storage.url.side_effect = lambda k: f"https://signed/{k}?sig=xyz"
        key = f"avatars/{household.id}/20260101_a.jpg"
        profile = ProfileFactory(household=household, avatar_url=key)
        data = ProfileSerializer(profile).data
        # Stored value is the key; serialized avatar_url is a signed URL.
        profile.refresh_from_db()
        assert profile.avatar_url == key
        assert data["avatar_url"] == f"https://signed/{key}?sig=xyz"

    def test_empty_avatar_serializes_to_empty_string(self, household):
        """Contract note: '' (not null) — ApiProfile.avatar_url is a non-nullable string."""
        profile = ProfileFactory(household=household, avatar_url="")
        assert ProfileSerializer(profile).data["avatar_url"] == ""

    def test_avatar_key_is_write_only(self, household):
        profile = ProfileFactory(household=household, avatar_url=f"avatars/{household.id}/a.jpg")
        assert "avatar_key" not in ProfileSerializer(profile).data

    @patch("apps.chores.photo_storage.default_storage")
    def test_legacy_full_url_passes_through(self, mock_storage, household):
        """Any pre-existing valid https avatar keeps working (signed_photo_url pass-through)."""
        mock_storage.url.side_effect = AssertionError("must not sign a full URL")
        legacy = "https://example.com/legacy-avatar.jpg"
        profile = ProfileFactory(household=household, avatar_url=legacy)
        assert ProfileSerializer(profile).data["avatar_url"] == legacy


class TestAvatarKeyWrites:
    def test_accepts_own_household_key(self, admin_client, household):
        profile = ProfileFactory(household=household)
        own_key = f"avatars/{household.id}/20260101000000_abc.jpg"

        resp = admin_client.patch(f"{PROFILES_URL}{profile.id}/", {"avatar_key": own_key}, format="json")

        assert resp.status_code == 200
        profile.refresh_from_db()
        assert profile.avatar_url == own_key

    def test_rejects_cross_household_key(self, admin_client, household):
        profile = ProfileFactory(household=household)
        other = HouseholdFactory()
        foreign_key = f"avatars/{other.id}/20260101000000_abc.jpg"

        resp = admin_client.patch(f"{PROFILES_URL}{profile.id}/", {"avatar_key": foreign_key}, format="json")

        assert resp.status_code == 400
        assert "avatar_key" in resp.data
        profile.refresh_from_db()
        assert profile.avatar_url != foreign_key

    def test_rejects_foreign_prefix_key(self, admin_client, household):
        profile = ProfileFactory(household=household)
        # A chore-photo key, a reward key, or an arbitrary bucket path is not an avatar key.
        for bad in (
            f"chores/{household.id}/x.jpg",
            f"rewards/{household.id}/x.jpg",
            "other-bucket/x.jpg",
        ):
            resp = admin_client.patch(f"{PROFILES_URL}{profile.id}/", {"avatar_key": bad}, format="json")
            assert resp.status_code == 400, bad

    def test_blank_key_clears_avatar(self, admin_client, household):
        profile = ProfileFactory(household=household, avatar_url=f"avatars/{household.id}/old.jpg")

        resp = admin_client.patch(f"{PROFILES_URL}{profile.id}/", {"avatar_key": ""}, format="json")

        assert resp.status_code == 200
        profile.refresh_from_db()
        assert profile.avatar_url == ""

    def test_omitting_avatar_key_leaves_avatar_untouched(self, admin_client, household):
        """Name/color-only saves must not disturb the stored avatar (criterion 3)."""
        key = f"avatars/{household.id}/keepme.jpg"
        profile = ProfileFactory(household=household, avatar_url=key, name="Before")

        resp = admin_client.patch(
            f"{PROFILES_URL}{profile.id}/",
            {"name": "After", "avatar_color": "#8B5CF6"},
            format="json",
        )

        assert resp.status_code == 200
        profile.refresh_from_db()
        assert profile.name == "After"
        assert profile.avatar_url == key

    def test_avatar_url_is_no_longer_writable(self, admin_client, household):
        """The old (broken) field is read-only now: a file:// URI is IGNORED, not a 400.

        Pre-OTA binaries still send `avatar_url`; they must not start erroring.
        """
        profile = ProfileFactory(household=household, avatar_url="")

        resp = admin_client.patch(
            f"{PROFILES_URL}{profile.id}/",
            {"avatar_url": "file:///var/mobile/Containers/Data/x.jpg"},
            format="json",
        )

        assert resp.status_code == 200
        profile.refresh_from_db()
        assert profile.avatar_url == ""


class TestAvatarKeyFailsClosed:
    def test_rejects_key_when_context_lacks_household(self, household):
        """No household_id in context ⇒ reject, never sign an unverified key."""
        serializer = ProfileSerializer(
            data={"name": "X", "avatar_key": f"avatars/{household.id}/a.jpg"},
        )
        assert not serializer.is_valid()
        assert "avatar_key" in serializer.errors

    def test_blank_key_allowed_without_context(self, household):
        """Clearing needs no scoping check — '' can't disclose anything."""
        serializer = ProfileSerializer(data={"name": "X", "avatar_key": ""})
        assert serializer.is_valid(), serializer.errors
