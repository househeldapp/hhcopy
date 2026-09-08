"""Admin "Send Notification" — the real send path
(docs/sweeps/FINAL_POLISH_RECON.md §5 #2).

The compose screen was a complete no-op with a false success: it wrote only
to the SENDER's local Zustand store and toasted "sent to N recipients" —
no send endpoint existed. This endpoint wires the admin-composed send into
the EXISTING delivery path (services.notify → Notification row + Expo
push), never a parallel mechanism.

  criterion 1: send to ALL → every active member gets a row AND a push
  criterion 2: send to SPECIFIC profiles → only those get it
  criterion 3: admin-gated server-side (X-Admin-Token via IsAdminProfile +
               entitlement, same discipline as chore/reward/allowance
               writes); cross-household recipients rejected
  criterion 4: validation failures are real errors (400), never silent
  (criterion 5 — safe rendering — is pinned by the existing
   NotificationItem icon-map totality test: custom_alert → megaphone,
   unknown → DEFAULT_ICON)
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.notifications.models import Notification
from apps.users.admin_token import issue_admin_token
from factories import HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db

SEND_URL = "/api/notifications/send/"


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _entitled_admin(client, household):
    """Admin token + active subscription — the standard admin-write gate."""
    HouseholdSubscriptionFactory(household=household, active=True)
    token, _ = issue_admin_token(household)
    client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return client


@pytest.fixture()
def roster(household):
    return {
        "admin": ProfileFactory(household=household, admin=True, name="Mom"),
        "kid1": ProfileFactory(household=household, name="Kid One"),
        "kid2": ProfileFactory(household=household, name="Kid Two"),
    }


class TestAdminSendAll:
    def test_criterion_1_send_to_all_creates_row_and_push_per_member(
        self, owner_client, household, roster, django_capture_on_commit_callbacks
    ):
        _entitled_admin(owner_client, household)

        # ★ The Expo send now runs on `transaction.on_commit` (it must not sit
        # inside a caller's transaction holding row locks across a call to
        # Expo). Every pytest-django test body is itself inside a transaction
        # that never commits, so without this the callbacks never fire and
        # `push.call_count` is 0 — a false negative that says "no push" when
        # production would send three. `execute=True` runs them at the end of
        # the block, which is where a real request's COMMIT would land.
        with (
            patch("apps.notifications.services.send_expo_push", return_value=True) as push,
            django_capture_on_commit_callbacks(execute=True),
        ):
            resp = owner_client.post(
                SEND_URL,
                {"title": "Dinner at 6", "body": "Wash up before you come down."},
                format="json",
            )

        assert resp.status_code == 200
        assert resp.json()["sent"] == 3
        for profile in roster.values():
            row = Notification.objects.get(profile=profile)
            assert row.type == Notification.Type.CUSTOM_ALERT
            # The admin's composed title verbatim — no recipient-name prefix
            # (that convention is for per-person event notifications).
            assert row.title == "Dinner at 6"
            assert row.body == "Wash up before you come down."
        assert push.call_count == 3

    def test_opted_out_recipient_skipped_and_count_reflects_reality(self, owner_client, household, roster):
        roster["kid2"].notifications_enabled = False
        roster["kid2"].save(update_fields=["notifications_enabled"])
        _entitled_admin(owner_client, household)

        with patch("apps.notifications.services.send_expo_push", return_value=True):
            resp = owner_client.post(SEND_URL, {"title": "Hello"}, format="json")

        assert resp.status_code == 200
        assert resp.json()["sent"] == 2
        assert not Notification.objects.filter(profile=roster["kid2"]).exists()


class TestAdminSendSpecific:
    def test_criterion_2_specific_recipients_only(self, owner_client, household, roster):
        _entitled_admin(owner_client, household)

        with patch("apps.notifications.services.send_expo_push", return_value=True):
            resp = owner_client.post(
                SEND_URL,
                {"title": "Chore time", "recipients": [str(roster["kid1"].id)]},
                format="json",
            )

        assert resp.status_code == 200
        assert resp.json()["sent"] == 1
        assert Notification.objects.filter(profile=roster["kid1"]).count() == 1
        assert not Notification.objects.filter(profile=roster["kid2"]).exists()
        assert not Notification.objects.filter(profile=roster["admin"]).exists()


class TestAdminSendGating:
    def test_criterion_3_no_admin_token_forbidden(self, owner_client, household, roster):
        HouseholdSubscriptionFactory(household=household, active=True)

        resp = owner_client.post(SEND_URL, {"title": "Hi"}, format="json")

        assert resp.status_code in (402, 403)
        assert not Notification.objects.exists()

    def test_criterion_3_unauthenticated_rejected(self, api_client):
        assert api_client.post(SEND_URL, {"title": "Hi"}, format="json").status_code == 401

    def test_criterion_3_cross_household_recipient_rejected(self, owner_client, household, roster):
        stranger = ProfileFactory()  # different household
        _entitled_admin(owner_client, household)

        resp = owner_client.post(
            SEND_URL,
            {"title": "Hi", "recipients": [str(stranger.id)]},
            format="json",
        )

        assert resp.status_code == 400
        assert not Notification.objects.exists()


class TestAdminSendValidation:
    def test_criterion_4_missing_title_is_a_real_400(self, owner_client, household, roster):
        _entitled_admin(owner_client, household)

        resp = owner_client.post(SEND_URL, {"title": "  ", "body": "x"}, format="json")

        assert resp.status_code == 400
        assert not Notification.objects.exists()

    def test_criterion_4_empty_specific_recipients_is_a_real_400(self, owner_client, household, roster):
        _entitled_admin(owner_client, household)

        resp = owner_client.post(SEND_URL, {"title": "Hi", "recipients": []}, format="json")

        assert resp.status_code == 400
        assert not Notification.objects.exists()
