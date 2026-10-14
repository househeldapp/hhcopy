"""Mail to @demo.household is never sent, and the skip is logged.

2026-10-14: 3 of the last 4 production sends bounced, all to @demo.household
(fake mailboxes), which risks the Resend account and with it every real parent's
mail. The filter lives in the email BACKEND, so every send path is covered.
These tests drive real paths (send_mail, branded email, the master-PIN recovery
endpoint) through the filter on top of the in-memory outbox. Every "skipped"
assertion is paired with a control proving a real address still gets mail, so
the test can't pass by suppressing everything.
"""

from __future__ import annotations

import logging
from pathlib import Path

import pytest
from django.conf import settings
from django.core import mail
from django.core.mail import EmailMessage, send_mail
from django.core.mail.backends.locmem import EmailBackend as LocmemBackend

from apps.notifications.email import send_branded_email
from apps.notifications.email_backends import DemoRecipientFilterMixin


class FilteredLocmemBackend(DemoRecipientFilterMixin, LocmemBackend):
    """The production filter on top of Django's in-memory outbox."""


@pytest.fixture()
def filtered(settings):
    """The production filter over the in-memory outbox, for every send path."""
    settings.EMAIL_BACKEND = "apps.notifications.tests.test_demo_email_suppression.FilteredLocmemBackend"


LOGGER = "apps.notifications.email_backends"


@pytest.mark.usefixtures("filtered")
class TestTheFilter:
    def test_a_demo_only_message_is_not_sent_and_the_skip_is_logged(self, caplog):
        with caplog.at_level(logging.INFO, logger=LOGGER):
            handled = send_mail("Hi", "body", "no-reply@househeld.app", ["review@demo.household"])
        assert mail.outbox == []
        # Counted as handled, so callers don't log a deliberate skip as a failure.
        assert handled == 1
        assert "Email skipped" in caplog.text
        # The log names the domain, never the address (Heroku logs reach Sentry).
        assert "review@demo.household" not in caplog.text

    def test_control_a_real_address_is_still_sent(self):
        send_mail("Hi", "body", "no-reply@househeld.app", ["parent@example.com"])
        assert len(mail.outbox) == 1
        assert mail.outbox[0].to == ["parent@example.com"]

    def test_mixed_recipients_keep_only_the_real_ones(self):
        msg = EmailMessage(
            "Hi",
            "body",
            "no-reply@househeld.app",
            to=["parent@example.com", "kid@demo.household"],
            cc=["Coach <coach@DEMO.household>"],
            bcc=["auditor@example.com"],
        )
        msg.send()
        assert len(mail.outbox) == 1
        sent = mail.outbox[0]
        assert sent.to == ["parent@example.com"]
        assert sent.cc == []
        assert sent.bcc == ["auditor@example.com"]

    def test_lookalike_domains_are_not_suppressed(self):
        send_mail("Hi", "body", "no-reply@househeld.app", ["a@notdemo.household", "b@demo.household.com"])
        assert mail.outbox[0].to == ["a@notdemo.household", "b@demo.household.com"]

    def test_branded_email_reports_a_demo_skip_as_handled_not_failed(self, caplog):
        with caplog.at_level(logging.WARNING, logger="apps.notifications.email"):
            ok = send_branded_email(
                subject="Your receipt",
                template_base="emails/trial_ending",
                context={"household_name": "Demo", "trial_end_date": "Oct 20"},
                recipient_list=["review@demo.household"],
            )
        assert ok is True
        assert mail.outbox == []
        assert "zero recipients" not in caplog.text


@pytest.mark.usefixtures("filtered")
@pytest.mark.django_db
class TestMasterPinRecoveryPath:
    """The path that sends with fail_silently=True, end to end through the API."""

    URL = "/api/household/recover-master-pin/"

    def test_demo_owner_gets_no_mail(self, api_client, household, user):
        user.email = "setupwalk@demo.household"
        user.save(update_fields=["email"])
        resp = api_client.post(self.URL, {"email": "setupwalk@demo.household"}, format="json")
        assert resp.status_code == 200
        assert mail.outbox == []

    def test_control_a_real_owner_still_gets_the_code(self, api_client, household, user):
        resp = api_client.post(self.URL, {"email": user.email}, format="json")
        assert resp.status_code == 200
        assert len(mail.outbox) == 1
        assert mail.outbox[0].to == [user.email]


def test_production_uses_the_suppressing_backend():
    """Pinned so the filter can't be dropped from prod by an edit to EMAIL_BACKEND."""
    prod = (Path(settings.BASE_DIR) / "config" / "settings" / "prod.py").read_text()
    assert 'EMAIL_BACKEND = "apps.notifications.email_backends.DemoSuppressingSMTPBackend"' in prod
