"""Poll Expo push receipts for pending tickets (hourly; Heroku Scheduler).

A ticket only proves Expo ACCEPTED the message; the APNs/FCM outcome lives in
the receipt, fetched separately and retained by Expo ~24h. Until now receipts
were never polled, so a downstream delivery failure — revoked APNs key, dead
token — was permanently invisible (PUSH_BINDING_TARGETING_RECON §3, and the
tripwire the last incident lacked).

Each run, in order:
  1. Fetch receipts for pending tickets ≥15 min old (Expo asks senders to wait
     before checking) in one chunked getReceipts call.
       * ok                  → mark ticket ok.
       * DeviceNotRegistered → deactivate every ACTIVE DeviceToken row with
                               that token STRING (a token names a physical
                               device; post household-binding it may be N
                               rows), mark ticket error.
       * InvalidCredentials  → Sentry ERROR (APNs-key tripwire), mark error.
       * other errors        → Sentry warning (aggregated per code), mark error.
     Tickets Expo returns no receipt for stay pending for the next run.
  2. Expire: pending tickets older than 48h will never get a receipt (Expo's
     ~24h retention) → mark error "ReceiptExpired", no Sentry.
  3. Prune: delete resolved tickets checked >7 days ago, and any row older
     than 14 days (catch-all), so the table can't grow unbounded.

Idempotent and safe to re-run: resolved tickets leave the pending set, token
deactivation repeats as a no-op, prune windows are absolute.
"""

from __future__ import annotations

from datetime import timedelta
from types import SimpleNamespace
from typing import Literal

import sentry_sdk
from django.core.management.base import BaseCommand
from django.db.models import Q
from django.utils import timezone
from exponent_server_sdk import PushClient, PushReceipt

from apps.notifications.models import DeviceToken, PushTicket
from apps.notifications.push import PUSH_TIMEOUT
from apps.scheduling.observability import scheduled_job

# Expo: "wait 15 minutes after sending" before checking receipts.
MIN_TICKET_AGE_MINUTES = 15
# Expo retains receipts ~24h; a pending ticket past this will never resolve.
PENDING_EXPIRY_HOURS = 48
# Resolved rows are working state, not history — keep a week for debugging.
RESOLVED_RETENTION_DAYS = 7
# Catch-all: nothing in this table has a reason to exist past two weeks.
MAX_ROW_AGE_DAYS = 14

EXPIRED_CODE = "ReceiptExpired"
INVALID_CREDENTIALS = "InvalidCredentials"


class Command(BaseCommand):
    help = "Poll Expo push receipts for pending tickets (hourly; Heroku Scheduler)."

    def handle(self, *args, **options) -> None:  # noqa: ARG002
        with scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_PUSH_RECEIPTS"):
            now = timezone.now()

            resolved = self._poll_receipts(now)

            expired = PushTicket.objects.filter(
                status=PushTicket.Status.PENDING,
                created_at__lt=now - timedelta(hours=PENDING_EXPIRY_HOURS),
            ).update(status=PushTicket.Status.ERROR, error_code=EXPIRED_CODE, checked_at=now)

            pruned, _ = PushTicket.objects.filter(
                Q(
                    checked_at__lt=now - timedelta(days=RESOLVED_RETENTION_DAYS),
                    status__in=[PushTicket.Status.OK, PushTicket.Status.ERROR],
                )
                | Q(created_at__lt=now - timedelta(days=MAX_ROW_AGE_DAYS))
            ).delete()

            self.stdout.write(f"resolved={resolved} expired={expired} pruned={pruned}")

    def _poll_receipts(self, now) -> int:
        """Fetch + apply receipts for due pending tickets; returns resolved count."""
        pending = list(
            PushTicket.objects.filter(
                status=PushTicket.Status.PENDING,
                created_at__lt=now - timedelta(minutes=MIN_TICKET_AGE_MINUTES),
            )
        )
        if not pending:
            return 0

        # PUSH_TIMEOUT: the third bare-PushClient site (the recon found two).
        # Same unbounded hang, and no HTTP router in front of an hourly
        # Scheduler job — so this one could stall forever with nothing to kill
        # it, and receipt polling is itself the APNs-key tripwire.
        #
        # The SDK keys getReceipts on `.id` of what it's handed — pass shims
        # carrying the EXPO ticket id, not our row pk.
        receipts: list[PushReceipt] = PushClient(timeout=PUSH_TIMEOUT).check_receipts_multiple(
            [SimpleNamespace(id=t.ticket_id) for t in pending]
        )
        by_ticket_id = {t.ticket_id: t for t in pending}

        ok_ids: list[str] = []
        error_rows: list[tuple[PushTicket, str]] = []
        dead_tokens: set[str] = set()
        error_counts: dict[str, int] = {}

        for receipt in receipts:
            row = by_ticket_id.get(receipt.id)
            if row is None:
                continue
            if receipt.is_success():
                ok_ids.append(receipt.id)
                continue
            code = (receipt.details or {}).get("error", "") or "UnknownError"
            error_rows.append((row, code))
            error_counts[code] = error_counts.get(code, 0) + 1
            if code == PushReceipt.ERROR_DEVICE_NOT_REGISTERED:
                dead_tokens.add(row.token)

        if ok_ids:
            PushTicket.objects.filter(ticket_id__in=ok_ids).update(status=PushTicket.Status.OK, checked_at=now)
        for row, code in error_rows:
            PushTicket.objects.filter(pk=row.pk).update(status=PushTicket.Status.ERROR, error_code=code, checked_at=now)
        if dead_tokens:
            # By token STRING: hit every binding of the physical device.
            DeviceToken.objects.filter(token__in=dead_tokens, is_active=True).update(is_active=False)

        # One Sentry event per error class per run — never per ticket.
        for code, count in error_counts.items():
            if code == PushReceipt.ERROR_DEVICE_NOT_REGISTERED:
                continue  # routine hygiene, handled above; not alert-worthy
            level: Literal["error", "warning"] = "error" if code == INVALID_CREDENTIALS else "warning"
            sentry_sdk.capture_message(f"Expo push receipt error {code} on {count} ticket(s)", level=level)

        return len(ok_ids) + len(error_rows)
