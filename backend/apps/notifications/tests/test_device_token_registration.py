"""Cross-household push-token isolation (SECURITY_SWEEP #1).

A single Expo push token is device/install-scoped and can be reused across
families (resold / handed-down device, or a second account on the same phone).
The `(profile, token)` uniqueness alone let a token stay active for two profiles
in two households at once, so Household A's pushes — child names, chore detail,
allowance — fanned out to Household B's device. These tests pin the closure:
registering a token retires every other HOUSEHOLD's active binding of that token.
(Since household-scoped multi-binding, PUSH_BINDING_TARGETING_RECON §1, the
exclusivity is cross-household only — same-household profiles accumulate
bindings — and it's enforced by the registration transaction, not a DB
constraint.)
"""

from __future__ import annotations

from unittest import mock

import pytest

from apps.notifications.models import DeviceToken, Notification
from apps.notifications.push import send_expo_push
from factories import ProfileFactory

pytestmark = pytest.mark.django_db

URL = "/api/notifications/device-tokens/"
EXPO_TOKEN = "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]"


def _register(api_client, profile, token=EXPO_TOKEN, platform="ios"):
    api_client.force_authenticate(user=profile.household.owner)
    return api_client.post(URL, {"profile": str(profile.id), "token": token, "platform": platform})


def test_registering_token_for_other_household_deactivates_prior_binding(api_client):
    """The core closure: when household B registers a token already active for
    household A, A's binding is deactivated so the token maps only to B."""
    profile_a = ProfileFactory()
    profile_b = ProfileFactory()  # different household + owner via SubFactory

    assert _register(api_client, profile_a).status_code == 200
    a_token = DeviceToken.objects.get(profile=profile_a, token=EXPO_TOKEN)
    assert a_token.is_active is True

    assert _register(api_client, profile_b).status_code == 200

    a_token.refresh_from_db()
    b_token = DeviceToken.objects.get(profile=profile_b, token=EXPO_TOKEN)
    assert a_token.is_active is False, "household A's binding must be retired"
    assert b_token.is_active is True, "the registering profile keeps the active binding"


def test_fanout_targets_only_latest_registrant(api_client):
    """After B registers the shared token, a push for A's notification reaches
    no device, and a push for B's reaches exactly B's token."""
    profile_a = ProfileFactory()
    profile_b = ProfileFactory()
    _register(api_client, profile_a)
    _register(api_client, profile_b)

    # Build rows directly — notify() would auto-fan-out; we drive send_expo_push
    # ourselves inside the mock so no real Expo call is made.
    note_a = Notification.objects.create(profile=profile_a, type=Notification.Type.CHORE_APPROVED, title="A", body="a")
    note_b = Notification.objects.create(profile=profile_b, type=Notification.Type.CHORE_APPROVED, title="B", body="b")

    with mock.patch("apps.notifications.push.PushClient") as push_client:
        push_client.is_exponent_push_token.return_value = True
        instance = push_client.return_value
        instance.publish_multiple.return_value = []

        send_expo_push(note_a)
        assert instance.publish_multiple.call_count == 0, "no active token for A → no fan-out"

        send_expo_push(note_b)
        instance.publish_multiple.assert_called_once()
        sent = instance.publish_multiple.call_args.args[0]
        assert [m.to for m in sent] == [EXPO_TOKEN]


def test_same_household_registration_accumulates_bindings(api_client):
    """Household-scoped multi-binding: registering a second profile of the SAME
    household on a device ADDS a binding — it must not steal the first one, or
    the earlier profile silently stops receiving pushes (the Emma case)."""
    profile_a = ProfileFactory()
    profile_b = ProfileFactory(household=profile_a.household)

    assert _register(api_client, profile_a).status_code == 200
    assert _register(api_client, profile_b).status_code == 200

    active = DeviceToken.objects.filter(token=EXPO_TOKEN, is_active=True)
    assert {t.profile_id for t in active} == {profile_a.id, profile_b.id}


def test_inactive_duplicate_token_is_permitted(api_client):
    """The constraint is partial (active-only): a retired binding may coexist
    with the active one, so re-registration history is preserved."""
    profile_a = ProfileFactory()
    profile_b = ProfileFactory()
    DeviceToken.objects.create(profile=profile_a, token=EXPO_TOKEN, platform="ios", is_active=False)

    # No IntegrityError — an inactive row alongside an active one is allowed.
    DeviceToken.objects.create(profile=profile_b, token=EXPO_TOKEN, platform="ios", is_active=True)
    assert DeviceToken.objects.filter(token=EXPO_TOKEN).count() == 2


def test_deregister_deactivates_requester_binding(api_client):
    """Logout-deregister: a household retires its own active binding of a token
    so a subsequent owner of the device stops receiving its pushes."""
    profile_a = ProfileFactory()
    _register(api_client, profile_a)

    api_client.force_authenticate(user=profile_a.household.owner)
    resp = api_client.post(f"{URL}deregister/", {"token": EXPO_TOKEN})

    assert resp.status_code == 200
    assert DeviceToken.objects.get(profile=profile_a, token=EXPO_TOKEN).is_active is False


def test_deregister_cannot_touch_another_households_binding(api_client):
    """Deregister is household-scoped: it cannot deactivate a token bound to a
    different household (no cross-household mutation)."""
    profile_a = ProfileFactory()
    _register(api_client, profile_a)
    other_household = ProfileFactory()  # different household + owner

    api_client.force_authenticate(user=other_household.household.owner)
    resp = api_client.post(f"{URL}deregister/", {"token": EXPO_TOKEN})

    assert resp.status_code == 200
    # A's binding is untouched — the requester's queryset never saw it.
    assert DeviceToken.objects.get(profile=profile_a, token=EXPO_TOKEN).is_active is True


def test_reregistering_same_profile_token_reactivates(api_client):
    """The normal happy path still works: a profile re-registering its own
    previously-retired token reactivates it (no duplicate row)."""
    profile_a = ProfileFactory()
    DeviceToken.objects.create(profile=profile_a, token=EXPO_TOKEN, platform="ios", is_active=False)

    assert _register(api_client, profile_a).status_code == 200
    rows = DeviceToken.objects.filter(profile=profile_a, token=EXPO_TOKEN)
    assert rows.count() == 1
    assert rows.get().is_active is True
