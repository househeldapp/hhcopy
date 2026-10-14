"""Every email send is logged, success or failure, on every email path.

Before SendLoggingMixin, a clean log couldn't tell "sent fine" from "never
tried": only send_branded_email logged, and only when it failed. These run on
the production stack (demo filter → send logging) over a test delivery layer.
"""

from __future__ import annotations

import smtplib

import pytest
from django.core import mail
from django.core.mail import send_mail
from django.core.mail.backends.smtp import EmailBackend as SMTPEmailBackend
from django.urls import reverse

from apps.notifications import email as email_module
from apps.notifications.email import send_branded_email
from apps.notifications.email_backends import (
    DemoRecipientFilterMixin,
    DemoSuppressingSMTPBackend,
    SendLoggingMixin,
)
from apps.notifications.tests.email_test_backends import DELIVERING, FAILING

pytestmark = pytest.mark.django_db

LOGGER = "apps.notifications.email_backends"
ADDRESS = "parent@example.com"


@pytest.fixture
def delivering(settings):
    settings.EMAIL_BACKEND = DELIVERING
    return settings


def _send_lines(caplog: pytest.LogCaptureFixture) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.name == LOGGER and r.getMessage().startswith("email.")]


def test_a_successful_send_is_logged_and_still_delivered(delivering, caplog):
    caplog.set_level("INFO", logger=LOGGER)
    sent = send_mail("HouseHeld master PIN reset", "body", "no-reply@househeld.app", [ADDRESS])

    assert sent == 1
    assert len(mail.outbox) == 1
    assert _send_lines(caplog) == ["email.sent subject='HouseHeld master PIN reset' recipients=1"]
    assert ADDRESS not in caplog.text


def test_a_failed_send_is_logged_and_still_raises(delivering, caplog):
    delivering.EMAIL_BACKEND = FAILING
    caplog.set_level("INFO", logger=LOGGER)

    with pytest.raises(smtplib.SMTPAuthenticationError):
        send_mail("HouseHeld master PIN reset", "body", "no-reply@househeld.app", [ADDRESS])

    assert _send_lines(caplog) == [
        "email.failed subject='HouseHeld master PIN reset' recipients=1 error=SMTPAuthenticationError"
    ]
    assert ADDRESS not in caplog.text


def test_a_silently_swallowed_send_is_still_logged(delivering, caplog):
    # The old recovery path: fail_silently=True turned a failure into 0 sent
    # and no trace.
    delivering.EMAIL_BACKEND = FAILING
    caplog.set_level("INFO", logger=LOGGER)

    sent = send_mail("Subject", "body", "no-reply@househeld.app", [ADDRESS], fail_silently=True)

    assert sent == 0
    assert _send_lines(caplog) == ["email.not_sent subject='Subject' recipients=1"]


def test_the_password_reset_email_is_logged(delivering, caplog, client, user):
    caplog.set_level("INFO", logger=LOGGER)

    resp = client.post(reverse("password_reset"), {"email": user.email})

    assert resp.status_code == 302
    lines = _send_lines(caplog)
    assert len(lines) == 1 and lines[0].startswith("email.sent ")
    assert user.email not in caplog.text


def test_a_branded_email_is_logged(delivering, caplog, monkeypatch):
    monkeypatch.setattr(email_module, "render_to_string", lambda *a, **k: "body")
    caplog.set_level("INFO", logger=LOGGER)

    assert send_branded_email(
        subject="HouseHeld — payment receipt",
        recipient_list=[ADDRESS],
        template_base="emails/invoice_paid",
        context={},
    )

    assert _send_lines(caplog) == ["email.sent subject='HouseHeld — payment receipt' recipients=1"]


def test_a_skipped_demo_message_is_not_logged_as_sent(delivering, caplog):
    # The demo filter sits above the logging, so a skip shows only as the
    # filter's own "Email skipped" line, never as "email.sent".
    caplog.set_level("INFO", logger=LOGGER)

    send_mail("Hi", "body", "no-reply@househeld.app", ["review@demo.household"])

    assert "Email skipped" in caplog.text
    assert _send_lines(caplog) == []


def test_mixed_recipients_log_only_the_real_ones(delivering, caplog):
    caplog.set_level("INFO", logger=LOGGER)

    send_mail("Hi", "body", "no-reply@househeld.app", [ADDRESS, "kid@demo.household"])

    assert _send_lines(caplog) == ["email.sent subject='Hi' recipients=1"]


def test_production_backend_filters_then_logs_then_sends():
    mro = DemoSuppressingSMTPBackend.__mro__
    assert mro.index(DemoRecipientFilterMixin) < mro.index(SendLoggingMixin) < mro.index(SMTPEmailBackend)
