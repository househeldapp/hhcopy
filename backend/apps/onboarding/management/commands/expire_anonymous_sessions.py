"""Delete expired, unclaimed anonymous sessions.

Run from cron / Heroku Scheduler at any cadence — daily is fine. The
operation is idempotent: re-running deletes nothing if nothing else
has expired since the last run.

A claimed session is preserved indefinitely (until its owning User is
deleted, at which point the FK SET_NULL on User.delete leaves the row
in place with claimed_by_user_id=NULL; those will then get caught by
the next sweep as "unclaimed and expired"). That's intentional —
historical claim records stay around for support forensics.
"""

from __future__ import annotations

import logging

from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.onboarding.models import AnonymousSession
from apps.rewards.image_storage import SETUP_IMAGE_PREFIX

logger = logging.getLogger(__name__)


def _purge_setup_images(session_id) -> int:
    """Delete any orphaned setup/{session_id}/ reward images (QA-7 PR-C).

    Sessions that converted already had their temp image migrated + deleted
    at claim; this catches sessions that never converted. Storage-agnostic
    (S3 in prod, FileSystemStorage in dev/test). Best-effort.
    """
    prefix = f"{SETUP_IMAGE_PREFIX}/{session_id}"
    removed = 0
    try:
        _dirs, files = default_storage.listdir(prefix)
    except Exception:  # noqa: BLE001 — prefix may not exist; nothing to purge
        return 0
    for name in files:
        try:
            default_storage.delete(f"{prefix}/{name}")
            removed += 1
        except Exception as exc:  # noqa: BLE001 — best-effort
            logger.warning("Orphan setup image delete failed (%s/%s): %s", prefix, name, exc)
    return removed


class Command(BaseCommand):
    help = "Delete expired, unclaimed AnonymousSession rows (and their orphaned setup images)."

    def handle(self, *args, **options) -> None:
        cutoff = timezone.now()
        qs = AnonymousSession.objects.filter(
            expires_at__lt=cutoff,
            claimed_by_user__isnull=True,
        )
        count = qs.count()
        # Purge orphaned temp reward images before dropping the rows.
        images_removed = sum(_purge_setup_images(sid) for sid in qs.values_list("id", flat=True))
        qs.delete()
        summary = f"Deleted {count} expired anonymous session(s); purged {images_removed} orphaned setup image(s)."
        self.stdout.write(self.style.SUCCESS(summary))
