"""Backfill repair for orphaned recurring chores
(docs/sweeps/TESTEMAIL3_ASSIGNEE_BUG_RECON.md).

An ACTIVE RECURRING chore with ZERO ChoreAssignments can never generate an
instance — it sits in the Chores list permanently off-calendar with no
signal. Two known origins: child-profile deletion CASCADE before the
pipeline gained chore cleanup (testemail2's two), and pre-#315 wizard
commits that silently skipped unresolvable assignee names (the 2026-05/06
artifact set). Deactivating them surfaces each as Paused +
"Needs Assignment" in the admin list, where the parent can reassign,
resume, or delete deliberately.

on_request chores are excluded — they legitimately carry no chore-level
assignments (assigned per-instance at request time).

Dry-run by default; pass --execute to write.
"""

from __future__ import annotations

from typing import Any

from django.core.management.base import BaseCommand
from django.db.models import Count

from apps.chores.models import Chore


class Command(BaseCommand):
    help = "Deactivate active recurring chores with zero assignments (dry-run by default; pass --execute to write)."

    def add_arguments(self, parser: Any) -> None:
        parser.add_argument(
            "--execute",
            action="store_true",
            help="Apply the deactivation. Without this flag the command only reports.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        orphans = list(
            Chore.objects.filter(is_active=True, schedule_type=Chore.ScheduleType.RECURRING)
            .annotate(assignment_count=Count("assignments"))
            .filter(assignment_count=0)
            .select_related("household", "household__owner")
            .order_by("created_at")
        )

        for chore in orphans:
            self.stdout.write(
                f"{chore.id}  {chore.household.owner.email}  {chore.name!r}  created {chore.created_at:%Y-%m-%d}"
            )

        if not options["execute"]:
            self.stdout.write(
                self.style.WARNING(f"DRY RUN — {len(orphans)} orphaned chore(s) found; pass --execute to deactivate.")
            )
            return

        updated = Chore.objects.filter(id__in=[c.id for c in orphans]).update(is_active=False)
        self.stdout.write(self.style.SUCCESS(f"Deactivated {updated} orphaned chore(s)."))
