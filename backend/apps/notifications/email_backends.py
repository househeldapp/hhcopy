"""Email backends.

★ Why this exists: demo accounts (`*@demo.household`: the App Review demo, the
setup-walk household, seed data) are not real mailboxes. Production mail to them
bounces, and on 2026-10-14 the Resend log showed 3 of the last 4 production
sends bounced, all to @demo.household. At our volume that's a 75% bounce rate,
which can get the Resend account flagged, and with it every real parent's
password reset, PIN code and receipt.

It sits at the BACKEND on purpose: every send path ends in
`send_messages` (branded emails, master-PIN recovery's `send_mail`, Django's
password-reset form), so one filter covers all of them, including future ones.

Logs carry counts and the suppressed DOMAIN only, never an address: these log
lines reach Heroku and, via the logging integration, Sentry.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence

from django.core.mail.backends.base import BaseEmailBackend
from django.core.mail.backends.smtp import EmailBackend as SMTPEmailBackend
from django.core.mail.message import EmailMessage

logger = logging.getLogger(__name__)

SUPPRESSED_DOMAINS: tuple[str, ...] = ("demo.household",)


def _is_suppressed(address: str) -> bool:
    # Tolerates "Name <addr@host>" and trailing ">"; matching is on the domain.
    domain = address.strip().rstrip(">").rsplit("@", 1)[-1].lower()
    return domain in SUPPRESSED_DOMAINS


class DemoRecipientFilterMixin:
    """Drops recipients at SUPPRESSED_DOMAINS before the real backend sends.

    A message whose every recipient is suppressed isn't sent at all, and counts
    as handled in the return value, so callers like `send_branded_email` don't
    log a deliberate skip as a delivery failure. The skip is logged here, once,
    as what it is.
    """

    def send_messages(self, email_messages: Sequence[EmailMessage]) -> int:
        if not email_messages:
            return 0
        to_send: list[EmailMessage] = []
        skipped = 0
        for message in email_messages:
            dropped = 0
            for field in ("to", "cc", "bcc"):
                kept = [a for a in getattr(message, field) or [] if not _is_suppressed(a)]
                dropped += len(getattr(message, field) or []) - len(kept)
                setattr(message, field, kept)
            if not message.recipients():
                skipped += 1
                logger.info(
                    "Email skipped: all %d recipient(s) at a suppressed demo domain (%s)",
                    dropped,
                    ",".join(SUPPRESSED_DOMAINS),
                )
                continue
            if dropped:
                logger.info("Email sent without %d suppressed demo recipient(s)", dropped)
            to_send.append(message)
        sent = super().send_messages(to_send) if to_send else 0  # type: ignore[misc]
        return (sent or 0) + skipped


_SUBJECT_MAX = 80


class SendLoggingMixin(BaseEmailBackend):
    """Logs every send attempt, success or failure, one line per message.

    Before this a clean log couldn't tell "sent fine" from "never tried": only
    `send_branded_email` logged, and only on failure, and master-PIN recovery
    sent with `fail_silently=True`, so its failures left no trace at all.

        email.sent      subject='…' recipients=1
        email.not_sent  … (the backend reported 0 sent, e.g. fail_silently)
        email.failed    … error=SMTPAuthenticationError (re-raised to the caller)

    The subject (fixed product copy everywhere in this app) and a recipient
    COUNT, never an address. Failures log at WARNING, not ERROR, so Sentry
    keeps them as breadcrumbs; the exception reaches Sentry once, through the
    caller (Django's 500 handling or an explicit capture_exception).

    Sits UNDER the demo filter in the MRO, so it sees only what is really sent:
    a skipped demo message logs the filter's "Email skipped" line and nothing
    else.
    """

    def send_messages(self, email_messages: Sequence[EmailMessage]) -> int:
        messages = list(email_messages)
        if not messages:
            return 0
        try:
            sent = super().send_messages(messages) or 0
        except Exception as exc:
            for message in messages:
                logger.warning(
                    "email.failed subject=%r recipients=%d error=%s",
                    str(message.subject or "")[:_SUBJECT_MAX],
                    len(message.recipients()),
                    type(exc).__name__,
                )
            raise
        # A count, not which messages: a short count marks the whole batch.
        # In practice every caller sends one message at a time.
        delivered = sent == len(messages)
        for message in messages:
            (logger.info if delivered else logger.warning)(
                "%s subject=%r recipients=%d",
                "email.sent" if delivered else "email.not_sent",
                str(message.subject or "")[:_SUBJECT_MAX],
                len(message.recipients()),
            )
        return sent


class DemoSuppressingSMTPBackend(DemoRecipientFilterMixin, SendLoggingMixin, SMTPEmailBackend):
    """Production backend: Resend SMTP, minus demo mailboxes, every send logged."""
