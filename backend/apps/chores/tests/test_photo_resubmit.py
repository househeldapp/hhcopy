"""PR-FIX-2 — photo re-submit idempotency (unmark → re-complete 400 fix).

Root cause: ChoreInstance.photos is submitted as S3 keys but read back as
signed URLs. After complete→unmark the client holds signed URLs; re-submitting
them was rejected by the key-only validator (400 "Invalid photo reference",
surfaced as a misleading "check your connection"). The fix normalizes a
submitted ref — key passthrough, or recover the key from a signed URL of one of
our keys — so completion is idempotent across a round-trip.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.chores.photo_storage import normalize_photo_ref
from apps.chores.serializers import ChoreInstanceSerializer
from apps.users.admin_token import issue_admin_token
from factories import ChoreFactory, ChoreInstanceFactory, HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _instance(household, *, requires_approval=True, requires_photo=True):
    chore = ChoreFactory(
        household=household,
        requires_approval=requires_approval,
        requires_photo=requires_photo,
        reward_points=10,
    )
    profile = ProfileFactory(household=household)
    return ChoreInstanceFactory(chore=chore, assigned_to=profile)


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


class TestNormalizePhotoRef:
    def test_passes_through_our_key(self, household):
        key = f"chores/{household.id}/20260101_abc.jpg"
        assert normalize_photo_ref(key) == key

    def test_recovers_key_from_signed_url(self, household):
        key = f"chores/{household.id}/20260101_abc.jpg"
        # S3-style signed URL (host + path + query) of one of our keys.
        assert normalize_photo_ref(f"https://bucket.s3.amazonaws.com/{key}?X-Amz-Sig=zzz") == key

    def test_recovers_key_from_local_media_url(self, household):
        key = f"chores/{household.id}/20260101_abc.jpg"
        # Dev/test FileSystemStorage URL (MEDIA_URL prefix).
        assert normalize_photo_ref(f"/media/{key}") == key

    def test_rejects_foreign_and_garbage(self):
        assert normalize_photo_ref("https://evil.example/x.jpg") is None
        assert normalize_photo_ref("file:///var/mobile/x.jpg") is None
        assert normalize_photo_ref("other-bucket/x.jpg") is None
        assert normalize_photo_ref(None) is None


class TestRecompleteAfterUnmark:
    @patch("apps.chores.photo_storage.default_storage")
    def test_resubmitting_signed_url_after_unmark_succeeds(self, mock_storage, owner_client, household):
        # Sign-on-read mints a URL for each stored key (what the client receives).
        mock_storage.url.side_effect = lambda k: f"https://signed/{k}?sig=xyz"
        key = f"chores/{household.id}/20260101120000_abc.jpg"
        inst = _instance(household)
        complete_url = f"/api/chores/instances/{inst.id}/complete/"

        # 1) Initial completion with the real S3 key.
        assert (
            owner_client.post(complete_url, {"checklist_completed": {}, "photos": [key]}, format="json").status_code
            == 200
        )

        # 2) The serialized instance hands the client back a SIGNED URL.
        inst.refresh_from_db()
        signed = ChoreInstanceSerializer(inst).data["photos"]
        assert signed == [f"https://signed/{key}?sig=xyz"]

        # 3) Unmark. mark-incomplete is admin-gated (#7) — attach the parent's
        #    admin token (the mobile api layer re-prompts for the PIN here).
        HouseholdSubscriptionFactory(household=household, active=True)
        token, _ = issue_admin_token(household)
        owner_client.credentials(HTTP_X_ADMIN_TOKEN=token)
        assert (
            owner_client.post(f"/api/chores/instances/{inst.id}/mark-incomplete/", {}, format="json").status_code == 200
        )

        # 4) Re-complete RE-SUBMITTING the signed URL — was 400, now 200 + the
        #    canonical key is persisted (idempotent, not a URL).
        resp = owner_client.post(complete_url, {"checklist_completed": {}, "photos": signed}, format="json")
        assert resp.status_code == 200
        inst.refresh_from_db()
        assert inst.photos == [key]

    def test_foreign_reference_still_rejected(self, owner_client, household):
        inst = _instance(household)
        resp = owner_client.post(
            f"/api/chores/instances/{inst.id}/complete/",
            {"checklist_completed": {}, "photos": ["https://evil.example/x.jpg"]},
            format="json",
        )
        assert resp.status_code == 400
        assert "photos" in resp.json()
