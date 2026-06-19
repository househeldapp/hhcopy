"""T-1 Phase B (P2) — _claim() setup-image migration slice.

The signup-and-claim flow migrates a reward's temporary setup-session image
(`setup/{session}/…`) to a permanent per-household key (`rewards/{household}/…`)
and deletes the temp object. Upload + cron-purge were tested; this asserts the
in-claim migration slice itself (and its best-effort failure path).
"""

from __future__ import annotations

import pytest
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from rest_framework.test import APIClient

from apps.onboarding.models import AnonymousSession
from apps.rewards.image_storage import build_setup_image_key, is_setup_image_key
from apps.rewards.models import Reward

pytestmark = pytest.mark.django_db

URL = "/api/auth/signup-and-claim/"


def _session_data():
    return {
        "household_name": "Smith Family",
        "master_pin": "1234",
        "members": [{"name": "Mom", "role": "admin", "avatar_color": "#FF6347"}],
        "chores": [],
        "rewards": [{"name": "Movie Night", "icon": "🎬", "price": 50}],
        "allowance": {"period": "disabled"},
    }


def _payload(session_id):
    return {
        "email": "claimer@example.com",
        "password": "Str0ngTestP@ss2026!",
        "anonymous_session_id": str(session_id),
        "coppa_consent": True,
        "parental_disclosure_consent": True,
    }


def test_setup_image_is_migrated_to_permanent_key_and_temp_deleted():
    data = _session_data()
    session = AnonymousSession.objects.create(data=data)
    # Stash a real temp object under the setup prefix, then reference its key
    # from the reward draft.
    setup_key = default_storage.save(build_setup_image_key(session.id), ContentFile(b"fake-image"))
    data["rewards"][0]["image_key"] = setup_key
    session.data = data
    session.save(update_fields=["data"])

    resp = APIClient().post(URL, _payload(session.id), format="json")
    assert resp.status_code == 201

    reward = Reward.objects.get(name="Movie Night")
    try:
        # Migrated: stored as a permanent rewards/ key, not the temp setup key.
        assert reward.image_url
        assert not is_setup_image_key(reward.image_url)
        assert reward.image_url.startswith("rewards/")
        assert default_storage.exists(reward.image_url)
        # Temp object cleaned up.
        assert not default_storage.exists(setup_key)
    finally:
        if reward.image_url and default_storage.exists(reward.image_url):
            default_storage.delete(reward.image_url)


def test_missing_temp_object_lands_reward_imageless_without_blocking_claim():
    # A setup-prefixed key with no backing object: migration is best-effort,
    # so the reward lands imageless and the claim still succeeds.
    data = _session_data()
    data["rewards"][0]["image_key"] = "setup/00000000-0000-0000-0000-000000000000/missing.jpg"
    session = AnonymousSession.objects.create(data=data)

    resp = APIClient().post(URL, _payload(session.id), format="json")
    assert resp.status_code == 201
    reward = Reward.objects.get(name="Movie Night")
    assert reward.image_url == ""


def test_foreign_session_setup_key_is_not_migrated():
    # Vuln #8: the claim must scope the setup→reward migration to the CLAIMING
    # session's OWN setup/{session_id}/ segment. A real object under ANOTHER
    # session's segment must NOT be migrated (or it'd disclose/steal a foreign
    # family's draft image), and the foreign object must remain untouched.
    foreign_session = AnonymousSession.objects.create(data=_session_data())
    foreign_key = default_storage.save(build_setup_image_key(foreign_session.id), ContentFile(b"foreign-image"))

    data = _session_data()
    data["rewards"][0]["image_key"] = foreign_key  # points at another session's segment
    session = AnonymousSession.objects.create(data=data)

    try:
        resp = APIClient().post(URL, _payload(session.id), format="json")
        assert resp.status_code == 201
        reward = Reward.objects.get(name="Movie Night")
        assert reward.image_url == ""  # refused — reward lands imageless
        assert default_storage.exists(foreign_key)  # foreign object untouched
    finally:
        if default_storage.exists(foreign_key):
            default_storage.delete(foreign_key)


def test_http_url_image_key_is_not_stored():
    # Vuln #9: the legacy http(s):// passthrough is removed — an arbitrary
    # external URL supplied as image_key must NOT be stored as the reward image.
    data = _session_data()
    data["rewards"][0]["image_key"] = "https://evil.example.com/tracker.jpg"
    session = AnonymousSession.objects.create(data=data)

    resp = APIClient().post(URL, _payload(session.id), format="json")
    assert resp.status_code == 201
    reward = Reward.objects.get(name="Movie Night")
    assert reward.image_url == ""
