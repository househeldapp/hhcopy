"""Helpers for creating in-app notifications + Expo push dispatch."""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

import sentry_sdk
from django.utils import timezone

from apps.users.models import Profile

from .models import Notification
from .push import send_expo_push, send_expo_push_bulk

__all__ = ["notify", "notify_admins", "notify_household", "send_expo_push_bulk", "create_on_request_reminders"]

logger = logging.getLogger(__name__)


def notify(
    profile: Profile,
    *,
    type: str,
    title: str,
    body: str,
    data: dict[str, Any] | None = None,
    dedupe_key: str = "",
    defer_push: bool = False,
    prefix_recipient_name: bool = True,
) -> Notification | None:
    # Drop at creation time when the recipient has notifications disabled.
    # Returning None (rather than raising) lets call sites stay simple.
    if not profile.notifications_enabled:
        return None
    # Notif refresh (v2): per-person notifications carry the recipient's name on
    # the TITLE as well as the body ("[user name] - <label>"). Because notify()
    # runs once per recipient, prefixing here renders the right name for every
    # path — direct sends AND notify_admins/notify_household fan-outs (each
    # admin's own name). Call sites pass the bare label. Account-level notices
    # (e.g. "Trial Ends In 3 Days") opt out via prefix_recipient_name=False.
    #
    # APPLE_KIDS_1_3 §B2: titles transit Expo's push service (a third party
    # under Guideline 1.3) in cleartext, so a CHILD recipient's name in the
    # title informs only Expo — the child already knows whose device this is.
    # Kid-bound sends therefore take the same opt-out path as account-level
    # notices. Parent (admin) recipients keep their own name: it distinguishes
    # co-parents on a shared household fan-out, and it is not child PII.
    if prefix_recipient_name and profile.role != Profile.Role.ADMIN:
        prefix_recipient_name = False
    if prefix_recipient_name and title:
        title = f"{profile.name} - {title}"
    if dedupe_key:
        notification, created = Notification.objects.get_or_create(
            profile=profile,
            dedupe_key=dedupe_key,
            defaults={"type": type, "title": title, "body": body, "data": data or {}},
        )
    else:
        notification = Notification.objects.create(
            profile=profile,
            type=type,
            title=title,
            body=body,
            data=data or {},
        )
        created = True
    # PERF #6 (PR-4): defer_push lets a fan-out caller (request_assignments)
    # create N rows here and dispatch ONE batched publish_multiple itself via
    # send_expo_push_bulk, instead of a blocking send per recipient in-loop. The
    # caller owns delivery for deferred rows; this returns the (created) row.
    if defer_push:
        return notification
    # Push fan-out only on first insert. Push failures must not propagate
    # — the DB row is the source of truth for UX.
    if created:
        delivered = False
        try:
            delivered = send_expo_push(notification)
        except Exception as exc:
            sentry_sdk.capture_exception(exc)
        # Retry guard (#6): the dedupe row is what stops the next scheduled run
        # from re-sending. Persist it only when the push actually went out; on a
        # transient transport failure drop the just-created deduped row so the
        # next run recreates it and retries, instead of the failure permanently
        # suppressing delivery. A successful send keeps the row, so it never
        # double-fires. Notifications without a dedupe_key have no retry channel
        # (no key to recreate against) — keep them regardless.
        if not delivered and dedupe_key:
            Notification.objects.filter(pk=notification.pk).delete()
            return None
    return notification


def notify_admins(
    household,
    *,
    type: str,
    title: str,
    body: str,
    data: dict[str, Any] | None = None,
    dedupe_key: str = "",
    prefix_recipient_name: bool = True,
) -> list[Notification]:
    notifications: list[Notification] = []
    for admin in household.profiles.filter(role=Profile.Role.ADMIN, is_active=True):
        # notify() renders the title with THIS admin's own name ("[parent's
        # name] - <label>") when prefix_recipient_name is set.
        result = notify(
            admin,
            type=type,
            title=title,
            body=body,
            data=data,
            dedupe_key=dedupe_key,
            prefix_recipient_name=prefix_recipient_name,
        )
        if result is not None:
            notifications.append(result)
    return notifications


def notify_household(
    household,
    *,
    type: str,
    title: str,
    body: str,
    data: dict[str, Any] | None = None,
    dedupe_key: str = "",
    prefix_recipient_name: bool = True,
) -> list[Notification]:
    """Fan a notification out to EVERY active profile (parents + kids).

    Mirrors ``notify_admins`` but without the role filter. Use for true
    all-hands sends; per-subject Phase-2 jobs (Daily Check-In's per-profile
    counts, Overdue→assignee, Reward Due→redeemer) call ``notify`` directly.
    ``notify`` already drops recipients with notifications disabled / no device
    token, so no extra gating is needed here.
    """
    notifications: list[Notification] = []
    for profile in household.profiles.filter(is_active=True):
        result = notify(
            profile,
            type=type,
            title=title,
            body=body,
            data=data,
            dedupe_key=dedupe_key,
            prefix_recipient_name=prefix_recipient_name,
        )
        if result is not None:
            notifications.append(result)
    return notifications


# ---------------------------------------------------------------------------
# On-request chore reminders
# ---------------------------------------------------------------------------
# NOT YET WIRED — needs a scheduler PR (Heroku Scheduler / Celery beat /
# GitHub Actions cron — TBD). Same architectural deferral as PR-F's allowance
# auto-trigger and the chore-instance generator. To activate, call
# create_on_request_reminders() once per scheduling tick.
#
# When it runs, it:
#   1. Walks every active on-request chore with a non-'never' reminder_interval
#   2. Compares now() against last_on_request_reminder and the configured
#      cadence
#   3. Notifies all admins in that household if the cadence has elapsed
#   4. Stamps last_on_request_reminder so the same chore is not reminded twice
#      within one interval window
# ---------------------------------------------------------------------------

_INTERVAL_TO_DELTA: dict[str, timedelta] = {
    "daily": timedelta(days=1),
    "weekly": timedelta(weeks=1),
    "biweekly": timedelta(weeks=2),
    "monthly": timedelta(days=30),
}


def create_on_request_reminders() -> int:
    """Notify household admins about available on-request chores when due.

    Returns the number of chores for which a reminder was emitted (one chore
    can fan out to multiple admin notifications; this counts chores, not
    notifications).
    """
    # Local import to avoid circular import with apps.chores.
    from apps.chores.models import Chore

    now = timezone.now()
    chores = (
        Chore.objects.filter(
            schedule_type=Chore.ScheduleType.ON_REQUEST,
            is_active=True,
        )
        .exclude(reminder_interval=Chore.ReminderInterval.NEVER)
        .select_related("household")
    )

    reminded = 0
    for chore in chores:
        delta = _INTERVAL_TO_DELTA.get(chore.reminder_interval)
        if delta is None:
            continue
        if chore.last_on_request_reminder and (now - chore.last_on_request_reminder) < delta:
            continue
        notify_admins(
            chore.household,
            type=Notification.Type.ON_REQUEST_REMINDER,
            title="On-Request Chore Available",
            body=f"{chore.name} is ready to be requested.",
            data={"chore_id": str(chore.id), "chore_name": chore.name},
        )
        chore.last_on_request_reminder = now
        chore.save(update_fields=["last_on_request_reminder"])
        reminded += 1
    return reminded
