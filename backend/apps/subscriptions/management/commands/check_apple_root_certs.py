"""Scheduled guard against a silently-expiring Apple trust root.

★ Why this exists as a job rather than a comment: the failure it prevents is the
worst shape this path can take. If a pinned root expires, EVERY App Store Server
Notification stops verifying at once — renewals, refunds and revocations all stop
landing — and the only outward sign would be a rise in 500s from a webhook
nobody watches. This turns a cliff into a countdown.

Run it daily from Heroku Scheduler. It exits non-zero when a root is already
expired or unusable, so the scheduler surfaces it.
"""

from __future__ import annotations

from django.core.management.base import BaseCommand, CommandError

from apps.subscriptions.apple_certs import (
    EXPIRY_WARN_DAYS,
    AppleRootCertificateError,
    root_statuses,
    roots_healthy,
    warn_if_expiring,
)


class Command(BaseCommand):
    help = "Verify the pinned Apple root certificates are present, unaltered and in date."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--horizon-days",
            type=int,
            default=EXPIRY_WARN_DAYS,
            help=f"Warn when a root expires within this many days (default {EXPIRY_WARN_DAYS}).",
        )

    def handle(self, *args, **options) -> None:
        horizon = options["horizon_days"]

        try:
            statuses = root_statuses()
        except AppleRootCertificateError as exc:
            # Digest mismatch or unparseable file — never benign.
            raise CommandError(str(exc)) from exc

        for s in statuses:
            self.stdout.write(
                f"{s.filename}: {s.subject} — valid to {s.not_valid_after.date().isoformat()} "
                f"({s.days_until_expiry} days)"
            )

        healthy, reason = roots_healthy()
        if not healthy:
            raise CommandError(f"Apple root certificates UNUSABLE: {reason}")

        soon = warn_if_expiring(horizon_days=horizon)
        if soon:
            names = ", ".join(s.filename for s in soon)
            raise CommandError(f"Apple root certificate(s) expiring within {horizon} days: {names}")

        self.stdout.write(self.style.SUCCESS("Apple root certificates OK."))
