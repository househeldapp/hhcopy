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

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.onboarding.models import AnonymousSession


class Command(BaseCommand):
    help = "Delete expired, unclaimed AnonymousSession rows."

    def handle(self, *args, **options) -> None:
        cutoff = timezone.now()
        qs = AnonymousSession.objects.filter(
            expires_at__lt=cutoff,
            claimed_by_user__isnull=True,
        )
        count = qs.count()
        qs.delete()
        self.stdout.write(self.style.SUCCESS(f"Deleted {count} expired anonymous session(s)."))
