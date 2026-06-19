"""Expo Push API send-side.

Fans out an in-app `Notification` to all active `DeviceToken` rows for the
recipient profile. Failures are swallowed and reported to Sentry — the
in-app notification is the source of truth for UX, push is best-effort.

DeviceNotRegistered tickets mark the originating token `is_active=False`
so we stop hammering Expo with dead tokens (FCM/APNs ejections, app
uninstalls, etc.).
"""

from __future__ import annotations

import logging
from typing import Any

import sentry_sdk
from exponent_server_sdk import (
    DeviceNotRegisteredError,
    PushClient,
    PushMessage,
    PushTicket,
)

from .models import DeviceToken, Notification

logger = logging.getLogger(__name__)


# Web tokens never go through Expo push — Expo's service only delivers to
# iOS/Android. Browsers use the in-app polling pipeline.
_PUSH_PLATFORMS = (DeviceToken.Platform.IOS, DeviceToken.Platform.ANDROID)


def send_expo_push(notification: Notification) -> bool:
    """Send a push for `notification` to every active token for its profile.

    Idempotent at the token level: if the same notification fans out twice
    (e.g., a transient retry in the calling code), Expo handles the resend
    cost — the recipient OS de-duplicates by content if delivered fast
    enough; otherwise the user may see two banners. Combined with the
    in-app `Notification.dedupe_key` constraint at the row level, the
    cumulative duplicate exposure is low.

    Returns False only when the Expo publish call itself fails (network
    blip / outage / credential misconfig) — the transient case the caller
    can retry. Returns True when the batch was published (per-ticket errors
    are handled inline and don't count as a transport failure) or there was
    nothing to send (no active push tokens). See notify() (services.py) for
    how the return value gates the dedupe row so a transient failure retries
    instead of permanently suppressing delivery.
    """
    tokens: list[dict[str, Any]] = [
        dict(row)
        for row in DeviceToken.objects.filter(
            profile=notification.profile,
            is_active=True,
            platform__in=_PUSH_PLATFORMS,
        ).values("id", "token")
    ]
    if not tokens:
        return True

    payload = {"notification_id": str(notification.id), **(notification.data or {})}

    messages: list[PushMessage] = []
    valid_tokens: list[dict[str, Any]] = []
    for row in tokens:
        token = row["token"]
        if not PushClient.is_exponent_push_token(token):
            # Format is wrong (corrupted upsert) — drop the token so we
            # don't keep retrying it. No need to alert Sentry; this is
            # data hygiene, not a runtime failure.
            DeviceToken.objects.filter(id=row["id"]).update(is_active=False)
            continue
        messages.append(
            PushMessage(
                to=token,
                title=notification.title,
                body=notification.body,
                data=payload,
                sound="default",
                priority="high",
            )
        )
        valid_tokens.append(row)

    if not messages:
        return True

    try:
        tickets: list[PushTicket] = PushClient().publish_multiple(messages)
    except Exception as exc:
        # Network blip, Expo outage, credential misconfig — everything
        # belongs in Sentry, none of it should propagate. Signal failure so
        # the caller can leave the notification un-deduped and retry.
        sentry_sdk.capture_exception(exc)
        return False

    # Walk tickets in order; publish_multiple preserves request order.
    for row, ticket in zip(valid_tokens, tickets, strict=False):
        try:
            ticket.validate_response()
        except DeviceNotRegisteredError:
            DeviceToken.objects.filter(id=row["id"]).update(is_active=False)
        except Exception as exc:
            # Per-ticket errors (MessageTooBig, rate-limit, generic). Log
            # the offender but don't deactivate — the next attempt may
            # succeed once the upstream issue clears.
            sentry_sdk.capture_exception(exc)
    return True
