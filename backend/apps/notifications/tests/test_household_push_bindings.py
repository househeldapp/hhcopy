"""Household-scoped push bindings + the automated adult-only gate (PR-2,
PUSH_BINDING_TARGETING_RECON §1-§2).

THE FEATURE: an admin composes a notification to a family member and it lands
on that member's device — even if the member wasn't the last-active profile.
A device now binds to every household profile that uses it (accumulate, not
steal); cross-household exclusivity (SECURITY_SWEEP #1) is preserved in the
registration transaction; and exactly two AUTOMATED adult-only shapes
(TRIAL_ENDING, automated admin-to-admin CUSTOM_ALERT) are kept off kid-bound
devices — admin-COMPOSED sends are never gated.
"""

from __future__ import annotations

from unittest import mock

import pytest

from apps.notifications.models import DeviceToken, Notification
from apps.notifications.push import send_expo_push, send_expo_push_bulk
from factories import ProfileFactory

pytestmark = pytest.mark.django_db

URL = "/api/notifications/device-tokens/"
SHARED_TOKEN = "ExponentPushToken[shared-device-aaaaaaaa]"
PARENT_TOKEN = "ExponentPushToken[parent-phone-bbbbbbbb]"


def _register(api_client, profile, token=SHARED_TOKEN, platform="ios"):
    api_client.force_authenticate(user=profile.household.owner)
    return api_client.post(URL, {"profile": str(profile.id), "token": token, "platform": platform})


def _bind(profile, token=SHARED_TOKEN, active=True):
    return DeviceToken.objects.create(profile=profile, token=token, platform="ios", is_active=active)


def _notification(profile, type=Notification.Type.CUSTOM_ALERT, data=None):
    return Notification.objects.create(profile=profile, type=type, title="t", body="b", data=data or {})


def _sent_tokens(notification_or_list, bulk=False):
    """Drive a send under a mocked PushClient; return the targeted tokens."""
    with mock.patch("apps.notifications.push.PushClient") as client:
        client.is_exponent_push_token.return_value = True
        client.return_value.publish_multiple.return_value = []
        if bulk:
            assert send_expo_push_bulk(notification_or_list) is True
        else:
            assert send_expo_push(notification_or_list) is True
        if not client.return_value.publish_multiple.called:
            return []
        return [m.to for m in client.return_value.publish_multiple.call_args.args[0]]


# ---- acceptance 1: accumulate, don't steal ----


def test_switching_profiles_adds_binding_instead_of_stealing(api_client):
    kid = ProfileFactory()
    admin = ProfileFactory(household=kid.household, admin=True)

    # kid → admin → (device now serves both)
    assert _register(api_client, kid).status_code == 200
    assert _register(api_client, admin).status_code == 200

    active = DeviceToken.objects.filter(token=SHARED_TOKEN, is_active=True)
    assert {t.profile_id for t in active} == {kid.id, admin.id}


# ---- acceptance 2: cross-household exclusivity preserved (SECURITY_SWEEP #1) ----


def test_other_households_bindings_all_drop_on_reregistration(api_client):
    """A handed-down device: the new household's registration retires EVERY
    binding the prior household had accumulated on the token."""
    old_kid = ProfileFactory()
    old_admin = ProfileFactory(household=old_kid.household, admin=True)
    _bind(old_kid)
    _bind(old_admin)
    new_owner = ProfileFactory()

    assert _register(api_client, new_owner).status_code == 200

    assert not DeviceToken.objects.filter(
        token=SHARED_TOKEN, is_active=True, profile__household=old_kid.household
    ).exists(), "prior household must not keep receiving this device's pushes"
    assert DeviceToken.objects.get(token=SHARED_TOKEN, is_active=True).profile_id == new_owner.id


# ---- acceptance 3: the Emma case — recipient wasn't last-active ----


def test_send_reaches_profile_that_is_not_last_active(api_client):
    kid = ProfileFactory()
    admin = ProfileFactory(household=kid.household, admin=True)
    _register(api_client, kid)
    _register(api_client, admin)  # admin is last-active on the device

    # Composer-style send TO the kid still reaches the shared device.
    sent = _sent_tokens(_notification(kid, data={"admin_composed": True}))
    assert sent == [SHARED_TOKEN]


# ---- acceptance 4: composed message to a kid IS delivered ----


def test_admin_composed_custom_alert_to_kid_lands_on_kid_device():
    kid = ProfileFactory()
    _bind(kid)

    sent = _sent_tokens(_notification(kid, data={"admin_composed": True}))
    assert sent == [SHARED_TOKEN]


def test_admin_composed_custom_alert_to_admin_is_never_gated():
    """The gate applies to AUTOMATED types only — a composed admin→admin send
    delivers even on a kid-bound shared device."""
    kid = ProfileFactory()
    admin = ProfileFactory(household=kid.household, admin=True)
    _bind(kid)
    _bind(admin)

    sent = _sent_tokens(_notification(admin, data={"admin_composed": True}))
    assert sent == [SHARED_TOKEN]


# ---- acceptance 5: automated adult-only types stay off kid-bound devices ----


def test_trial_ending_skips_kid_bound_device_but_reaches_parent_phone():
    kid = ProfileFactory()
    admin = ProfileFactory(household=kid.household, admin=True)
    _bind(kid)
    _bind(admin)  # shared iPad: kid + admin
    _bind(admin, token=PARENT_TOKEN)  # admin-only phone

    sent = _sent_tokens(_notification(admin, type=Notification.Type.TRIAL_ENDING))
    assert sent == [PARENT_TOKEN], "billing push must reach only the all-admin device"


def test_trial_ending_gated_in_bulk_path_too():
    kid = ProfileFactory()
    admin = ProfileFactory(household=kid.household, admin=True)
    _bind(kid)
    _bind(admin)
    _bind(admin, token=PARENT_TOKEN)

    sent = _sent_tokens([_notification(admin, type=Notification.Type.TRIAL_ENDING)], bulk=True)
    assert sent == [PARENT_TOKEN]


def test_automated_admin_to_admin_custom_alert_gated():
    """Non-composed (automated system) CUSTOM_ALERT to an admin: kid-bound
    device excluded, admin-only device reached."""
    kid = ProfileFactory()
    admin = ProfileFactory(household=kid.household, admin=True)
    _bind(kid)
    _bind(admin)
    _bind(admin, token=PARENT_TOKEN)

    sent = _sent_tokens(_notification(admin))  # no admin_composed flag
    assert sent == [PARENT_TOKEN]


def test_kid_activity_types_are_not_gated():
    """Class-K sanity: a chore push to the kid on the shared device delivers
    (the gate must not creep beyond the two automated adult shapes)."""
    kid = ProfileFactory()
    admin = ProfileFactory(household=kid.household, admin=True)
    _bind(kid)
    _bind(admin)

    sent = _sent_tokens(_notification(kid, type=Notification.Type.CHORE_APPROVED))
    assert sent == [SHARED_TOKEN]


# ---- acceptance 6: DeviceNotRegistered deactivates by token STRING ----


def test_device_not_registered_at_send_deactivates_all_bindings():
    from exponent_server_sdk import PushTicket as SdkTicket

    kid = ProfileFactory()
    admin = ProfileFactory(household=kid.household, admin=True)
    _bind(kid)
    _bind(admin)
    dead_ticket = SdkTicket(
        push_message=None,
        status="error",
        message="not registered",
        details={"error": "DeviceNotRegistered"},
        id=None,
    )

    with mock.patch("apps.notifications.push.PushClient") as client:
        client.is_exponent_push_token.return_value = True
        client.return_value.publish_multiple.return_value = [dead_ticket]
        assert send_expo_push(_notification(kid, type=Notification.Type.CHORE_APPROVED)) is True

    still_active = DeviceToken.objects.filter(token=SHARED_TOKEN, is_active=True).exists()
    assert not still_active, "a dead device is dead for every profile bound to it"
