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
) -> Notification:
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
    notifications = []
    for admin in household.profiles.filter(role=Profile.Role.ADMIN, is_active=True):
        notifications.append(
            notify(admin, type=type, title=title, body=body, data=data)
        )
    return notifications
