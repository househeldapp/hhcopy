"""Helpers for creating in-app notifications + (future) Expo push dispatch."""

from __future__ import annotations

from typing import Any

from apps.users.models import Profile

from .models import Notification


def notify(
    profile: Profile,
    *,
    type: str,
    title: str,
    body: str,
    data: dict[str, Any] | None = None,
) -> Notification | None:
    # Drop at creation time when the recipient has notifications disabled.
    # Returning None (rather than raising) lets call sites stay simple.
    if not profile.notifications_enabled:
        return None
    return Notification.objects.create(
        profile=profile,
        type=type,
        title=title,
        body=body,
        data=data or {},
    )


def notify_admins(
    household,
    *,
    type: str,
    title: str,
    body: str,
    data: dict[str, Any] | None = None,
) -> list[Notification]:
    notifications: list[Notification] = []
    for admin in household.profiles.filter(role=Profile.Role.ADMIN, is_active=True):
        result = notify(admin, type=type, title=title, body=body, data=data)
        if result is not None:
            notifications.append(result)
    return notifications
