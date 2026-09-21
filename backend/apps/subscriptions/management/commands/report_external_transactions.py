"""Drain the Google Play `externaltransactions` reporting outbox.

The low-latency path is `transaction.on_commit` from the Stripe webhook. This
command is the backstop for everything that path cannot guarantee:

  * an on_commit attempt that failed — which neither rolls back nor returns 500,
    so **Stripe never retries it** and without this command the report would be
    silently lost,
  * Play being unreachable or rate-limiting at the moment of the webhook,
  * and every report in any environment with no service-account credential, so
    rows sit `pending` until one is configured.

★ SCHEDULED — daily on Heroku Scheduler, verified 2026-09-14. That entry is
load-bearing, not housekeeping: without it the outbox never drains and no
transaction is ever reported, the same failure mode as `settle_xp_periods`
(nobody levels), `poll_push_receipts`, and `sweep_missed_yesterday`. Heroku
Scheduler has no API, so the verification note in DEFERRED.md is the only
record that it exists — do not "re-add" it without checking the dashboard.

★ This command deliberately does NOT wrap its loop in `transaction.atomic`.
Django runs `on_commit` callbacks INLINE under autocommit, which is how
management commands run; wrapping the loop would defer every callback to a
commit the loop never reaches, and `attempt_report` would appear to do nothing.
Same lesson as the notification sweeps.
"""

from __future__ import annotations

from django.core.management.base import BaseCommand

from apps.scheduling.observability import scheduled_job
from apps.subscriptions.reporting import drain_outbox, undelivered_reports

# Ceiling on retries per row. A payload Play rejects for a structural reason
# will never succeed, and hammering it wastes quota and buries real failures in
# the log. A row that hits the ceiling stays `failed` for alerting.
DEFAULT_MAX_ATTEMPTS = 8

# Batch bound so one run cannot hold a dyno indefinitely if a backlog built up.
DEFAULT_LIMIT = 200


class Command(BaseCommand):
    help = "Report queued external transactions to Google Play (outbox drain)."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--limit",
            type=int,
            default=DEFAULT_LIMIT,
            help=f"Maximum rows to attempt in one run (default {DEFAULT_LIMIT}).",
        )
        parser.add_argument(
            "--max-attempts",
            type=int,
            default=DEFAULT_MAX_ATTEMPTS,
            help=f"Skip rows that have already failed this many times (default {DEFAULT_MAX_ATTEMPTS}).",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report what would be attempted without calling Play.",
        )

    def handle(self, *args, **options) -> None:
        with scheduled_job(self, heartbeat_env="HEALTHCHECK_URL_REPORT_EXTERNAL_TRANSACTIONS"):
            limit: int = options["limit"]
            max_attempts: int = options["max_attempts"]
            dry_run: bool = options.get("dry_run", False)

            if dry_run:
                pending = undelivered_reports(max_attempts=max_attempts, limit=limit)
                for report in pending:
                    self.stdout.write(
                        f"would report {report.external_transaction_id} "
                        f"({report.kind}, {report.state}, attempts={report.attempts})"
                    )
                self.stdout.write(self.style.SUCCESS(f"{len(pending)} row(s) would be attempted"))
                return

            summary = drain_outbox(limit=limit, max_attempts=max_attempts)

            for external_transaction_id, detail in summary.failures:
                self.stderr.write(f"{external_transaction_id}: {detail}")

            if not summary.configured:
                # Say so loudly rather than printing "0 failed" for a run that
                # never tried anything. A silent no-op here would read as "the
                # outbox is healthy". On production this warning means
                # PLAY_REPORTING_SERVICE_ACCOUNT_JSON is unset or empty.
                self.stdout.write(
                    self.style.WARNING(
                        f"Play reporting client is not configured — {summary.left_pending} row(s) left pending, "
                        "no attempts made. Set PLAY_REPORTING_SERVICE_ACCOUNT_JSON to enable reporting."
                    )
                )
                self.stdout.write(
                    f"pruned {summary.pruned} unconsumed link token(s), {summary.handoffs_pruned} expired handoff(s)"
                )
                return

            line = (
                f"external transactions: {summary.reported} reported, {summary.failed} failed, "
                f"{summary.pruned} token(s) pruned, {summary.handoffs_pruned} handoff(s) pruned, "
                f"{summary.at_ceiling} at attempt ceiling"
            )
            style = self.style.WARNING if (summary.failed or summary.at_ceiling) else self.style.SUCCESS
            self.stdout.write(style(line))
