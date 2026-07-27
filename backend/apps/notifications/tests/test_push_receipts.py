"""Push receipt polling (PUSH_BINDING_TARGETING_RECON §3, PR-1).

Tickets are now persisted at send (both fan-out paths) and `poll_push_receipts`
fetches the receipts hourly: ok → resolved, DeviceNotRegistered → deactivate
every active row with that token STRING, InvalidCredentials → Sentry error (the
APNs-key tripwire the last incident lacked), plus expiry + pruning so the table
can't grow unbounded. Pure observability — sending behavior is unchanged.
"""

from __future__ import annotations

from datetime import timedelta
from unittest import mock

import pytest
from django.core.management import call_command
from django.utils import timezone
from exponent_server_sdk import PushReceipt
from exponent_server_sdk import PushTicket as SdkTicket

from apps.notifications.models import DeviceToken, Notification, PushTicket
from apps.notifications.push import send_expo_push, send_expo_push_bulk
from factories import ProfileFactory

pytestmark = pytest.mark.django_db

EXPO_TOKEN = "ExponentPushToken[receipt-test-aaaaaaaaaa]"


def _notification(profile, **kwargs):
    return Notification.objects.create(
        profile=profile,
        type=Notification.Type.CUSTOM_ALERT,
        title="t",
        body="b",
        **kwargs,
    )


def _device(profile, token=EXPO_TOKEN, active=True):
    return DeviceToken.objects.create(profile=profile, token=token, platform=DeviceToken.Platform.IOS, is_active=active)


def _sdk_ticket(ticket_id, status="ok", details=None):
    return SdkTicket(push_message=None, status=status, message="", details=details, id=ticket_id)


def _receipt(ticket_id, status="ok", error=None):
    details = {"error": error} if error else None
    return PushReceipt(status=status, message="", details=details, id=ticket_id)


def _age(ticket, **delta):
    """Backdate created_at (auto_now_add can't be set at create time)."""
    PushTicket.objects.filter(pk=ticket.pk).update(created_at=timezone.now() - timedelta(**delta))


def _make_ticket(profile, ticket_id, status=PushTicket.Status.PENDING, token=EXPO_TOKEN, age_minutes=30):
    row = PushTicket.objects.create(
        ticket_id=ticket_id,
        token=token,
        notification=_notification(profile),
        status=status,
    )
    _age(row, minutes=age_minutes)
    return row


# ---- ticket persistence at send ----


def test_send_expo_push_persists_ticket_with_id():
    profile = ProfileFactory()
    _device(profile)
    notification = _notification(profile)

    with mock.patch("apps.notifications.push.PushClient") as client:
        client.is_exponent_push_token.return_value = True
        client.return_value.publish_multiple.return_value = [_sdk_ticket("tid-1")]
        assert send_expo_push(notification) is True

    row = PushTicket.objects.get()
    assert row.ticket_id == "tid-1"
    assert row.token == EXPO_TOKEN
    assert row.notification_id == notification.id
    assert row.status == PushTicket.Status.PENDING


def test_send_expo_push_bulk_persists_ticket_per_message():
    profile_a = ProfileFactory()
    profile_b = ProfileFactory()
    _device(profile_a, token="ExponentPushToken[bulk-aaaaaaaaaaaaaaaaaa]")
    _device(profile_b, token="ExponentPushToken[bulk-bbbbbbbbbbbbbbbbbb]")
    n_a = _notification(profile_a)
    n_b = _notification(profile_b)

    with mock.patch("apps.notifications.push.PushClient") as client:
        client.is_exponent_push_token.return_value = True
        client.return_value.publish_multiple.return_value = [
            _sdk_ticket("tid-a"),
            _sdk_ticket("tid-b"),
        ]
        assert send_expo_push_bulk([n_a, n_b]) is True

    by_id = {t.ticket_id: t for t in PushTicket.objects.all()}
    assert set(by_id) == {"tid-a", "tid-b"}
    assert by_id["tid-a"].notification_id == n_a.id
    assert by_id["tid-b"].notification_id == n_b.id


def test_ticket_without_id_is_not_persisted():
    """Error tickets carry no receipt id — nothing to poll, no row."""
    profile = ProfileFactory()
    _device(profile)

    with mock.patch("apps.notifications.push.PushClient") as client:
        client.is_exponent_push_token.return_value = True
        client.return_value.publish_multiple.return_value = [_sdk_ticket(None, status="error")]
        assert send_expo_push(_notification(profile)) is True

    assert PushTicket.objects.count() == 0


def test_persistence_failure_never_fails_the_send():
    """Acceptance 4: pure observability — a broken bulk_create can't break sends."""
    profile = ProfileFactory()
    _device(profile)

    with (
        mock.patch("apps.notifications.push.PushClient") as client,
        mock.patch(
            "apps.notifications.push.PushTicketRecord.objects.bulk_create",
            side_effect=RuntimeError("db down"),
        ),
        mock.patch("apps.notifications.push.sentry_sdk.capture_exception") as capture,
    ):
        client.is_exponent_push_token.return_value = True
        client.return_value.publish_multiple.return_value = [_sdk_ticket("tid-1")]
        assert send_expo_push(_notification(profile)) is True

    capture.assert_called_once()


# ---- poll_push_receipts ----


def _run_poll(receipts):
    with mock.patch("apps.notifications.management.commands.poll_push_receipts.PushClient") as client:
        client.return_value.check_receipts_multiple.return_value = receipts
        call_command("poll_push_receipts")
        return client.return_value.check_receipts_multiple


def test_ok_receipt_marks_ticket_resolved():
    profile = ProfileFactory()
    row = _make_ticket(profile, "tid-ok")

    _run_poll([_receipt("tid-ok")])

    row.refresh_from_db()
    assert row.status == PushTicket.Status.OK
    assert row.checked_at is not None


def test_device_not_registered_deactivates_every_row_with_that_token_string():
    """By token STRING: post household-binding one token may be N rows."""
    profile_a = ProfileFactory()
    profile_b = ProfileFactory()
    dev_a = _device(profile_a, active=True)
    # A second, already-retired binding of the same physical device plus an
    # unrelated live token that must NOT be touched.
    dev_b = _device(profile_b, active=False)
    other = _device(profile_b, token="ExponentPushToken[other-zzzzzzzzzzzzzz]")
    row = _make_ticket(profile_a, "tid-dead")

    _run_poll([_receipt("tid-dead", status="error", error="DeviceNotRegistered")])

    row.refresh_from_db()
    dev_a.refresh_from_db()
    dev_b.refresh_from_db()
    other.refresh_from_db()
    assert row.status == PushTicket.Status.ERROR
    assert row.error_code == "DeviceNotRegistered"
    assert dev_a.is_active is False
    assert dev_b.is_active is False  # already inactive; stays that way
    assert other.is_active is True


def test_invalid_credentials_raises_sentry_error():
    profile = ProfileFactory()
    row = _make_ticket(profile, "tid-cred")

    with mock.patch("apps.notifications.management.commands.poll_push_receipts.sentry_sdk.capture_message") as capture:
        _run_poll([_receipt("tid-cred", status="error", error="InvalidCredentials")])

    row.refresh_from_db()
    assert row.status == PushTicket.Status.ERROR
    assert row.error_code == "InvalidCredentials"
    capture.assert_called_once()
    assert capture.call_args.kwargs["level"] == "error"


def test_other_receipt_error_is_sentry_warning():
    profile = ProfileFactory()
    row = _make_ticket(profile, "tid-big")

    with mock.patch("apps.notifications.management.commands.poll_push_receipts.sentry_sdk.capture_message") as capture:
        _run_poll([_receipt("tid-big", status="error", error="MessageTooBig")])

    row.refresh_from_db()
    assert row.status == PushTicket.Status.ERROR
    assert row.error_code == "MessageTooBig"
    capture.assert_called_once()
    assert capture.call_args.kwargs["level"] == "warning"


def test_missing_receipt_stays_pending():
    """Expo hasn't produced the receipt yet → try again next run."""
    profile = ProfileFactory()
    row = _make_ticket(profile, "tid-later")

    _run_poll([])

    row.refresh_from_db()
    assert row.status == PushTicket.Status.PENDING


def test_young_tickets_are_not_polled_yet():
    """Expo asks senders to wait 15 min before checking receipts."""
    profile = ProfileFactory()
    _make_ticket(profile, "tid-young", age_minutes=5)

    checker = _run_poll([])

    checker.assert_not_called()


def test_stale_pending_ticket_expires_without_sentry():
    """Receipts are retained ~24h; a 3-day pending ticket will never resolve."""
    profile = ProfileFactory()
    row = _make_ticket(profile, "tid-stale")
    _age(row, days=3)

    with mock.patch("apps.notifications.management.commands.poll_push_receipts.sentry_sdk.capture_message") as capture:
        _run_poll([])

    row.refresh_from_db()
    assert row.status == PushTicket.Status.ERROR
    assert row.error_code == "ReceiptExpired"
    capture.assert_not_called()


def test_resolved_tickets_pruned_after_retention():
    profile = ProfileFactory()
    old = _make_ticket(profile, "tid-old", status=PushTicket.Status.OK)
    _age(old, days=10)
    PushTicket.objects.filter(pk=old.pk).update(checked_at=timezone.now() - timedelta(days=10))
    fresh = _make_ticket(profile, "tid-fresh", status=PushTicket.Status.OK)
    PushTicket.objects.filter(pk=fresh.pk).update(checked_at=timezone.now())

    _run_poll([])

    remaining = set(PushTicket.objects.values_list("ticket_id", flat=True))
    assert remaining == {"tid-fresh"}


def test_poll_is_idempotent_across_reruns():
    """Second run: resolved ticket is out of the pending set, nothing re-fires."""
    profile = ProfileFactory()
    row = _make_ticket(profile, "tid-once")

    _run_poll([_receipt("tid-once")])
    checker = _run_poll([])

    row.refresh_from_db()
    assert row.status == PushTicket.Status.OK
    checker.assert_not_called()  # no pending tickets left → no API call
