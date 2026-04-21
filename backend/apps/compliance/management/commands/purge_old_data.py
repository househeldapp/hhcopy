"""COPPA data-minimization retention cleanup.

COPPA requires operators to retain children's data only as long as needed for
the original purpose. This command enforces documented retention windows:

  - Approved chore instances older than CHORE_INSTANCE_RETENTION_DAYS → delete
  - Read notifications older than NOTIFICATION_RETENTION_DAYS → delete
  - Expired DataExportRequest payloads → clear payload, mark EXPIRED
  - XP / PointTransaction older than AUDIT_RETENTION_YEARS → delete

Run daily via cron:
  uv run python manage.py purge_old_data
"""

from __future__ import annotations

from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.allowance.models import PointTransaction
from apps.chores.models import ChoreInstance
from apps.compliance.models import DataExportRequest
from apps.gamification.models import XPTransaction
from apps.notifications.models import Notification

# Retention windows — document these in the public privacy policy.
CHORE_INSTANCE_RETENTION_DAYS = 365  # approved/rejected chore instances
NOTIFICATION_RETENTION_DAYS = 90
TRANSACTION_RETENTION_DAYS = 365 * 3  # 3-year audit window for point/xp ledger


class Command(BaseCommand):
    help = "Enforce data retention windows — deletes old chore instances, notifications, transactions."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Print what would be deleted without actually deleting.",
        )

    def handle(self, *args, **options) -> None:
        dry = options["dry_run"]
        now = timezone.now()

        cutoff_instance = now - timedelta(days=CHORE_INSTANCE_RETENTION_DAYS)
        cutoff_notification = now - timedelta(days=NOTIFICATION_RETENTION_DAYS)
        cutoff_txn = now - timedelta(days=TRANSACTION_RETENTION_DAYS)

        # Only delete terminal-state chore instances (approved/rejected).
        stale_instances = ChoreInstance.objects.filter(
            status__in=[ChoreInstance.Status.APPROVED, ChoreInstance.Status.REJECTED],
            created_at__lt=cutoff_instance,
        )
        # Only delete read notifications.
        stale_notifications = Notification.objects.filter(
            is_read=True,
            created_at__lt=cutoff_notification,
        )
        stale_xp = XPTransaction.objects.filter(created_at__lt=cutoff_txn)
        stale_pt = PointTransaction.objects.filter(created_at__lt=cutoff_txn)

        expired_exports = DataExportRequest.objects.filter(
            expires_at__lt=now,
            status=DataExportRequest.Status.COMPLETED,
        ).exclude(payload__isnull=True)

        counts = {
            "chore_instances": stale_instances.count(),
            "notifications": stale_notifications.count(),
            "xp_transactions": stale_xp.count(),
            "point_transactions": stale_pt.count(),
            "expired_exports_to_clear": expired_exports.count(),
        }

        self.stdout.write(self.style.WARNING("Retention cleanup plan:"))
        for k, v in counts.items():
            self.stdout.write(f"  {k}: {v}")

        if dry:
            self.stdout.write(self.style.SUCCESS("\nDry run — no deletions performed."))
            return

        with transaction.atomic():
            deleted_ci, _ = stale_instances.delete()
            deleted_n, _ = stale_notifications.delete()
            deleted_xp, _ = stale_xp.delete()
            deleted_pt, _ = stale_pt.delete()
            cleared_exports = expired_exports.update(
                payload=None,
                status=DataExportRequest.Status.EXPIRED,
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"\nDeleted: chore_instances={deleted_ci}, notifications={deleted_n}, "
                f"xp_transactions={deleted_xp}, point_transactions={deleted_pt}, "
                f"expired_exports_cleared={cleared_exports}"
            )
        )
