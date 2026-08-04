"""Setup-session reward-image migration slice (was T-1 Phase B / QA-7 PR-C).

`commit_setup(session=...)` promotes a session-scoped temp key
(`setup/{session}/…`) to a permanent per-household key (`rewards/{household}/…`)
and deletes the temp object.

Two removals have since orphaned the *producer* side of that slice without
touching the logic under test: R3 #2b deleted
`POST /api/auth/signup-and-claim/` (it stamped COPPA consent before the $1
charge), and R3 §6 deleted `POST /api/anonymous-session/upload-image/`, the
AllowAny endpoint that used to write the temp object. So nothing can create a
`setup/…` key any more and the live commit passes no `session` — the
`session is not None` branch is unreachable in production and is queued for the
post-launch dead-code sweep. The cases below call the service directly and stay
until that sweep, because they still pin the two security guards it carries:

  * Vuln #8 — migration is scoped to the session's OWN `setup/{session_id}/`
    segment, so a payload can't point at another family's draft image.
  * Vuln #9 — no http(s) passthrough; an external URL is never stored.

Uses real FileSystemStorage with explicit cleanup.
"""

from __future__ import annotations

import pytest
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.utils import timezone

from apps.onboarding.models import AnonymousSession
from apps.onboarding.services import commit_setup
from apps.rewards.image_storage import build_setup_image_key, is_setup_image_key
from apps.rewards.models import Reward
from apps.users.models import Household, Profile, User

pytestmark = pytest.mark.django_db


def _household() -> Household:
    user = User.objects.create_user(email="claimer@example.com", password="Str0ngTestP@ss2026!")
    hh = Household(owner=user, name="Smith Family")
    hh.set_master_pin("1234")
    hh.coppa_consent_at = timezone.now()
    hh.coppa_consent_method = Profile.VerificationMethod.STRIPE_CHARGE
    hh.coppa_verification_ref = "pi_real_charge_123"
    hh.save()
    return hh


def _payload(image_key: str | None = None):
    reward: dict = {"name": "Movie Night", "icon": "🎬", "price": 50}
    if image_key is not None:
        reward["image_key"] = image_key
    return {
        "members": [{"name": "Mom", "role": "admin", "avatar_color": "#FF6347"}],
        "chores": [],
        "rewards": [reward],
        "allowance": {"period": "disabled"},
    }


def test_setup_image_is_migrated_to_permanent_key_and_temp_deleted():
    household = _household()
    session = AnonymousSession.objects.create()
    # Stash a real temp object under the setup prefix, then reference its key
    # from the reward draft.
    setup_key = default_storage.save(build_setup_image_key(session.id), ContentFile(b"fake-image"))

    commit_setup(household=household, data=_payload(setup_key), session=session)

    reward = Reward.objects.get(household=household, name="Movie Night")
    try:
        # Migrated: stored as a permanent rewards/ key, not the temp setup key.
        assert reward.image_url
        assert not is_setup_image_key(reward.image_url)
        assert reward.image_url.startswith(f"rewards/{household.id}/")
        assert default_storage.exists(reward.image_url)
        # Temp object cleaned up.
        assert not default_storage.exists(setup_key)
    finally:
        for key in (reward.image_url, setup_key):
            if key and default_storage.exists(key):
                default_storage.delete(key)


def test_missing_temp_object_lands_reward_imageless_without_blocking_commit():
    # A setup-prefixed key with no backing object: migration is best-effort, so
    # the reward lands imageless and the commit still succeeds.
    household = _household()
    session = AnonymousSession.objects.create()
    missing_key = f"setup/{session.id}/missing.jpg"

    commit_setup(household=household, data=_payload(missing_key), session=session)

    reward = Reward.objects.get(household=household, name="Movie Night")
    assert reward.image_url == ""


def test_foreign_session_setup_key_is_not_migrated():
    # Vuln #8: the migration must be scoped to the COMMITTING session's OWN
    # setup/{session_id}/ segment. A real object under ANOTHER session's segment
    # must NOT be migrated (or it'd disclose/steal a foreign family's draft
    # image), and the foreign object must remain untouched.
    household = _household()
    foreign_session = AnonymousSession.objects.create()
    foreign_key = default_storage.save(build_setup_image_key(foreign_session.id), ContentFile(b"foreign-image"))
    session = AnonymousSession.objects.create()

    try:
        commit_setup(household=household, data=_payload(foreign_key), session=session)

        reward = Reward.objects.get(household=household, name="Movie Night")
        assert reward.image_url == ""  # refused — reward lands imageless
        assert default_storage.exists(foreign_key)  # foreign object untouched
    finally:
        if default_storage.exists(foreign_key):
            default_storage.delete(foreign_key)


def test_http_url_image_key_is_not_stored():
    # Vuln #9: the legacy http(s):// passthrough is removed — an arbitrary
    # external URL supplied as image_key must NOT be stored as the reward image.
    household = _household()
    session = AnonymousSession.objects.create()

    commit_setup(household=household, data=_payload("https://evil.example.com/tracker.jpg"), session=session)

    reward = Reward.objects.get(household=household, name="Movie Night")
    assert reward.image_url == ""


def test_commit_without_session_keeps_a_permanent_household_key():
    """The live commit-setup path passes no session: an already-permanent
    rewards/{household}/ key is kept as-is."""
    household = _household()
    permanent_key = f"rewards/{household.id}/keeper.jpg"

    commit_setup(household=household, data=_payload(permanent_key))

    assert Reward.objects.get(household=household).image_url == permanent_key


def test_commit_without_session_refuses_a_setup_scoped_key():
    """Sessionless commit has no session to scope the migration to, so a temp
    setup/ key can't be promoted — the reward lands imageless."""
    household = _household()
    session = AnonymousSession.objects.create()

    commit_setup(household=household, data=_payload(build_setup_image_key(session.id)))

    assert Reward.objects.get(household=household).image_url == ""
