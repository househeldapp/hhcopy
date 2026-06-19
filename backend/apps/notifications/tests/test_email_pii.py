"""Vuln PR-1 #6 — send_branded_email must not log recipient addresses (PII).

On a send failure the helper logs to stderr/Heroku and (via the Sentry
LoggingIntegration) to Sentry's logentry, which the PII scrub cannot
field-match inside a formatted string. So the recipient addresses must never
be interpolated into the log message — log a count instead.
"""

from __future__ import annotations

import logging

import sentry_sdk
from django.core.mail import EmailMultiAlternatives

from apps.notifications import email as email_module
from apps.notifications.email import send_branded_email


def test_send_failure_logs_recipient_count_not_addresses(monkeypatch, caplog):
    captured: list[BaseException] = []
    monkeypatch.setattr(sentry_sdk, "capture_exception", captured.append)
    # Bypass template rendering so the failure happens at send(), not render().
    monkeypatch.setattr(email_module, "render_to_string", lambda *a, **k: "body")

    def boom(*args, **kwargs):
        raise RuntimeError("smtp connection refused")

    # Patch the class imported from django.core.mail (same object email.py uses)
    # — referenced directly, not via email_module, to satisfy mypy no-reexport.
    monkeypatch.setattr(EmailMultiAlternatives, "send", boom)

    recipient = "parent@example.com"
    with caplog.at_level(logging.ERROR, logger="apps.notifications.email"):
        ok = send_branded_email(
            subject="Your trial is ending",
            recipient_list=[recipient],
            template_base="emails/trial_ending",
            context={},
        )

    assert ok is False
    assert recipient not in caplog.text  # PII (the email address) must not be logged
    assert "1 recipient" in caplog.text  # logged as a count instead
    assert len(captured) == 1  # still reported to Sentry (failure stays visible)
