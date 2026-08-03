"""Models for the setup-first onboarding flow (QA Wave 3 Phase 3).

The ``AnonymousSession`` table backs the pre-signup setup experience: a
visitor lands on ``/(setup)/welcome``, an ``AnonymousSession`` row is
minted server-side, the UUID is stored in client-side AsyncStorage, and
the visitor fills out members / chores / rewards / allowance through a
sequence of PATCH requests.

R2 moved that buffering client-side and R3 #2b removed the
``signup-and-claim`` endpoint that used to convert the accumulated
``data`` JSON into a household and mark the session ``claimed``. Nothing
claims a session today; the row is a scratchpad for the setup screens
(and the anonymous reward-image upload it authorises) until it expires.

Unclaimed sessions expire 7 days after creation; a cron job
(``expire_anonymous_sessions`` management command) deletes the dead
rows so we don't accumulate orphan setup state forever.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.db import models
from django.utils import timezone

SESSION_TTL = timedelta(days=7)


class AnonymousSession(models.Model):
    """Pre-signup setup state, keyed by UUID, owned by no User until claimed."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    # Free-form setup state. Shape is enforced at the serializer layer
    # (commit-setup) rather than the model layer so the setup screens can
    # write partial state without schema migrations every time the UX adds
    # a new field.
    data = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    expires_at = models.DateTimeField()

    # Set by ``mark_claimed``. No endpoint calls it since R3 #2b removed
    # signup-and-claim; retained for the historical rows. The FK uses SET_NULL so that
    # if a user is later deleted, the historical claim record survives —
    # useful for forensics on a "the trial worked but my account is
    # gone" support ticket. Sessions whose owner has been deleted will
    # still get expired by the cron once their original 7-day TTL passes,
    # since the cron is scoped to unclaimed sessions only.
    claimed_by_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="claimed_sessions",
    )
    claimed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "onboarding_anonymous_session"
        indexes = [
            models.Index(fields=["expires_at"], name="idx_anonsess_expires_at"),
            models.Index(fields=["claimed_by_user"], name="idx_anonsess_claimed_by"),
        ]

    def __str__(self) -> str:
        state = "claimed" if self.claimed_by_user_id else "unclaimed"
        return f"AnonymousSession {self.id} ({state})"

    def save(self, *args: Any, **kwargs: Any) -> None:
        # Stamp expires_at on first save so callers don't have to know
        # about the TTL constant. Subsequent saves preserve whatever
        # expires_at value the caller has (callers can extend it
        # explicitly if a "save my progress" feature lands later).
        if not self.expires_at:
            self.expires_at = timezone.now() + SESSION_TTL
        super().save(*args, **kwargs)

    @property
    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at

    @property
    def is_claimed(self) -> bool:
        return self.claimed_by_user_id is not None

    def mark_claimed(self, user) -> None:
        """Atomically stamp the claim. Caller is responsible for the
        wider transaction that also creates the Household + Profiles."""
        self.claimed_by_user = user
        self.claimed_at = timezone.now()
        self.save(update_fields=["claimed_by_user", "claimed_at", "updated_at"])
