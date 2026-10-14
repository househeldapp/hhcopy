"""Master-PIN recovery when the email can't be sent.

The code used to go out with `fail_silently=True`: a failed send returned 200,
the parent waited for a code that never came, and nothing recorded it. A failed
send now reaches error reporting and the parent is told to try again.
"""

from __future__ import annotations

from unittest import mock

import pytest

from apps.notifications.tests.email_test_backends import FAILING
from apps.users.views import RECOVERY_EMAIL_NOT_SENT

pytestmark = pytest.mark.django_db

URL = "/api/household/recover-master-pin/"


@pytest.fixture
def failing_mail(settings):
    settings.EMAIL_BACKEND = FAILING


def test_failed_send_tells_the_parent_and_reports_it(api_client, household, failing_mail):
    with mock.patch("apps.users.views.sentry_sdk.capture_exception") as capture:
        resp = api_client.post(URL, {"email": household.owner.email}, format="json")

    assert resp.status_code == 503
    assert resp.json()["detail"] == RECOVERY_EMAIL_NOT_SENT
    capture.assert_called_once()


def test_failed_send_leaves_no_redeemable_code(api_client, household, failing_mail):
    api_client.post(URL, {"email": household.owner.email}, format="json")

    household.refresh_from_db()
    assert household.pin_reset_token == ""
    assert household.pin_reset_expires_at is None


def test_failed_send_is_logged_without_the_address(api_client, household, failing_mail, caplog):
    caplog.set_level("INFO")
    api_client.post(URL, {"email": household.owner.email}, format="json")

    failed = [r.getMessage() for r in caplog.records if r.getMessage().startswith("email.failed")]
    assert failed == ["email.failed subject='HouseHeld master PIN reset' recipients=1 error=SMTPAuthenticationError"]
    assert household.owner.email not in caplog.text


def test_unknown_email_still_returns_200_when_mail_is_down(api_client, failing_mail):
    # Control: no account, no send attempted, nothing to fail. The
    # don't-leak-which-emails-exist response is unchanged.
    resp = api_client.post(URL, {"email": "nobody@example.com"}, format="json")

    assert resp.status_code == 200


def test_a_failed_send_is_reported_to_sentry_once(api_client, household, failing_mail, caplog):
    # Sentry's logging integration turns any ERROR record into its own event,
    # so an ERROR log next to capture_exception reported every failure twice.
    caplog.set_level("INFO")
    with mock.patch("apps.users.views.sentry_sdk.capture_exception") as capture:
        api_client.post(URL, {"email": household.owner.email}, format="json")

    capture.assert_called_once()
    view_errors = [r for r in caplog.records if r.name == "apps.users.views" and r.levelname in ("ERROR", "CRITICAL")]
    assert view_errors == []
    # Still visible in the logs, as a warning (a breadcrumb in Sentry, not an event).
    assert any(r.name == "apps.users.views" and r.levelname == "WARNING" for r in caplog.records)
