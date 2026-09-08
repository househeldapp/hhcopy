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

from apps.users.models import Profile

from .models import DeviceToken, Notification
from .models import PushTicket as PushTicketRecord

logger = logging.getLogger(__name__)


# Web tokens never go through Expo push — Expo's service only delivers to
# iOS/Android. Browsers use the in-app polling pipeline.
_PUSH_PLATFORMS = (DeviceToken.Platform.IOS, DeviceToken.Platform.ANDROID)

# ★ (connect, read) seconds for every Expo call. The SDK defaults to NO
# timeout — `PushClient.__init__` reads it from **kwargs and leaves
# `self.timeout = None`, which propagates to `requests`' `session.post` and
# blocks FOREVER on an unresponsive Expo. Bare `PushClient()` was therefore an
# unbounded hang, and it mattered most where nothing else bounds it: the
# Scheduler commands have no HTTP router in front of them, so a hung send stalls
# the whole job and the next tick overlaps a process that never exits — nobody
# levels, no overdue sweep goes out. 3.05 is the `requests` convention (just
# over the TCP connect-retry window); the read budget is what a healthy Expo
# publish returns well inside. See docs/sweeps/PUSH_INSIDE_TRANSACTION_RECON.md.
PUSH_TIMEOUT = (3.05, 10)

# Types the adult-only gate can apply to — the cheap pre-check before any
# role/binding queries run (Class-K types never reach the classifier's
# profile access).
_ADULT_ONLY_CANDIDATE_TYPES = (
    Notification.Type.TRIAL_ENDING,
    Notification.Type.CUSTOM_ALERT,
)


def _is_adult_only(notification: Notification) -> bool:
    """AUTOMATED adult-only content must not banner on a kid-bound device.

    Gated: TRIAL_ENDING (billing) and automated (non-composer) admin-to-admin
    CUSTOM_ALERT system messages. Admin-COMPOSED sends (data.admin_composed)
    are NEVER gated — the composer's chosen recipient IS the target, and a
    parent composing a message to their kid must reach the kid's device
    (that's the feature). Enforcement is server-side token selection only:
    the client cannot gate background banners (recon §0).
    """
    if notification.type == Notification.Type.TRIAL_ENDING:
        return True
    if notification.type == Notification.Type.CUSTOM_ALERT:
        if (notification.data or {}).get("admin_composed"):
            return False
        # Automated CUSTOM_ALERT: adult-only iff aimed at an admin. The
        # profile FK is passed as an instance by every creator (notify()),
        # so this doesn't re-query in practice.
        return notification.profile.is_admin
    return False


def _kid_bound_tokens(token_strings: set[str]) -> set[str]:
    """The subset of `token_strings` holding any active non-admin binding."""
    if not token_strings:
        return set()
    return set(
        DeviceToken.objects.filter(
            token__in=token_strings,
            is_active=True,
            profile__role=Profile.Role.MEMBER,
        ).values_list("token", flat=True)
    )


def _persist_tickets(
    pairs: list[tuple[Notification, dict[str, Any]]],
    tickets: list[PushTicket],
) -> None:
    """Persist Expo ticket ids so `poll_push_receipts` can fetch the receipts.

    Best-effort: ticket persistence must never fail (or slow-fail) the send —
    push is already best-effort, and observability can't be allowed to break
    the thing it observes. `ignore_conflicts` keeps a retried fan-out from
    tripping the unique ticket_id.
    """
    rows = [
        PushTicketRecord(
            ticket_id=ticket.id,
            token=pair[1]["token"],
            notification=pair[0],
        )
        for pair, ticket in zip(pairs, tickets, strict=False)
        if ticket.id
    ]
    if not rows:
        return
    try:
        PushTicketRecord.objects.bulk_create(rows, ignore_conflicts=True)
    except Exception as exc:
        sentry_sdk.capture_exception(exc)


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
    if tokens and _is_adult_only(notification):
        kid_bound = _kid_bound_tokens({row["token"] for row in tokens})
        tokens = [row for row in tokens if row["token"] not in kid_bound]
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
        tickets: list[PushTicket] = PushClient(timeout=PUSH_TIMEOUT).publish_multiple(messages)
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
            # By token STRING: a dead device is dead for every profile bound
            # to it (multi-binding), not just the row that surfaced the error.
            DeviceToken.objects.filter(token=row["token"], is_active=True).update(is_active=False)
        except Exception as exc:
            # Per-ticket errors (MessageTooBig, rate-limit, generic). Log
            # the offender but don't deactivate — the next attempt may
            # succeed once the upstream issue clears.
            sentry_sdk.capture_exception(exc)
    _persist_tickets([(notification, row) for row in valid_tokens], tickets)
    return True


def send_expo_push_bulk(notifications: list[Notification]) -> bool:
    """Send pushes for many notifications in ONE Expo publish_multiple (PERF #6).

    Per-recipient `send_expo_push` issues a token query + a blocking HTTPS
    round-trip *per notification*; a fan-out (e.g. request_assignments to N
    assignees) does N of each inside the request. This gathers every recipient's
    active push tokens in one query and ships the whole batch in a single
    publish_multiple. Same best-effort contract as `send_expo_push`: per-ticket
    errors are handled inline (DeviceNotRegistered → deactivate), only a publish
    transport failure returns False. Returns True when nothing needs sending.

    Note: callers that pass deduped notifications must own the retry-gating —
    the current caller (request_assignments) uses keyless notifications, which
    are kept regardless of delivery, so there is nothing to roll back here.
    """
    if not notifications:
        return True

    profile_ids = {n.profile_id for n in notifications}
    tokens_by_profile: dict[Any, list[dict[str, Any]]] = {}
    for db_row in DeviceToken.objects.filter(
        profile_id__in=profile_ids,
        is_active=True,
        platform__in=_PUSH_PLATFORMS,
    ).values("id", "token", "profile_id"):
        row = dict(db_row)
        tokens_by_profile.setdefault(row["profile_id"], []).append(row)

    # Adult-only gating (one query, only when a gated type is present):
    # which of the fetched tokens carry any active kid binding.
    gate_by_id = {n.id: n.type in _ADULT_ONLY_CANDIDATE_TYPES and _is_adult_only(n) for n in notifications}
    kid_bound: set[str] = set()
    if any(gate_by_id.values()):
        kid_bound = _kid_bound_tokens({row["token"] for rows in tokens_by_profile.values() for row in rows})

    messages: list[PushMessage] = []
    # (notification, token-row) per message — the walk below needs the row for
    # deactivation, ticket persistence needs the notification too.
    valid_pairs: list[tuple[Notification, dict[str, Any]]] = []
    for notification in notifications:
        payload = {"notification_id": str(notification.id), **(notification.data or {})}
        for tok in tokens_by_profile.get(notification.profile_id, []):
            token = tok["token"]
            if gate_by_id[notification.id] and token in kid_bound:
                continue
            if not PushClient.is_exponent_push_token(token):
                DeviceToken.objects.filter(id=tok["id"]).update(is_active=False)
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
            valid_pairs.append((notification, tok))

    if not messages:
        return True

    try:
        tickets: list[PushTicket] = PushClient(timeout=PUSH_TIMEOUT).publish_multiple(messages)
    except Exception as exc:
        sentry_sdk.capture_exception(exc)
        return False

    for (_notif, tok), ticket in zip(valid_pairs, tickets, strict=False):
        try:
            ticket.validate_response()
        except DeviceNotRegisteredError:
            # By token STRING — same multi-binding rule as the single path.
            DeviceToken.objects.filter(token=tok["token"], is_active=True).update(is_active=False)
        except Exception as exc:
            sentry_sdk.capture_exception(exc)
    _persist_tickets(valid_pairs, tickets)
    return True
