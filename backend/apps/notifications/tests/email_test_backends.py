"""Email backends for tests, shaped like production.

Production is DemoSuppressingSMTPBackend: demo filter → send logging → SMTP.
These keep the first two layers and swap the delivery for the in-memory outbox,
or for one that fails the way SMTP does with a bad key: it raises, unless the
caller passed `fail_silently=True`, in which case it swallows the error and
reports 0 sent.
"""

from __future__ import annotations

import smtplib
from collections.abc import Sequence

from django.core.mail.backends.base import BaseEmailBackend
from django.core.mail.backends.locmem import EmailBackend as LocmemBackend
from django.core.mail.message import EmailMessage

from apps.notifications.email_backends import DemoRecipientFilterMixin, SendLoggingMixin


class FailingEmailBackend(BaseEmailBackend):
    def send_messages(self, email_messages: Sequence[EmailMessage]) -> int:
        if self.fail_silently:
            return 0
        raise smtplib.SMTPAuthenticationError(535, b"Invalid API key")


class ProductionShapedLocmemBackend(DemoRecipientFilterMixin, SendLoggingMixin, LocmemBackend):
    pass


class ProductionShapedFailingBackend(DemoRecipientFilterMixin, SendLoggingMixin, FailingEmailBackend):
    pass


DELIVERING = "apps.notifications.tests.email_test_backends.ProductionShapedLocmemBackend"
FAILING = "apps.notifications.tests.email_test_backends.ProductionShapedFailingBackend"
