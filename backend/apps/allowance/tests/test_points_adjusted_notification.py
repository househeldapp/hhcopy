"""Bryson #8 — "Points Adjusted" push on manual point adjustments.

A parent adjusting a kid's points (allowance/adjust -> PointAdjustment
create) notifies the adjusted profile with EXACT Bryson copy:

    Title: "Points Adjusted"
    Body:  "[points] pts have been added to your profile."   (amount >= 0)
           "[points] pts have been removed from your profile." (amount < 0)
           (S-14, Leke-approved 2026-10-14: was "added FROM your profile")
           + " For: [reason]" ONLY when the parent supplied a reason.

★ The title was originally "[name] - Points Adjusted" (notify()'s recipient
prefix). APPLE_KIDS_1_3 §B2 strips the name from KID-BOUND titles, because
this notification's recipient IS the adjusted child and the title transits
Expo. Bryson's exact-copy spec is superseded for the title only; the body is
untouched.

One push per adjustment (dedupe key + the idempotency-replay early return).
"""

from __future__ import annotations

import pytest

from apps.notifications.models import Notification
from apps.users.admin_token import issue_admin_token
from factories import HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db

ADJUSTMENTS_URL = "/api/allowance/adjustments/"


@pytest.fixture()
def admin_client(api_client, household):
    HouseholdSubscriptionFactory(household=household, active=True)
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


class TestPointsAdjustedNotification:
    def test_positive_adjustment_sends_added_push_with_reason(self, admin_client, household):
        """Criterion 1 + 4: added copy, exact title, ' For: {reason}' appended."""
        kid = ProfileFactory(household=household, name="Emma", points_balance=10)
        resp = admin_client.post(
            ADJUSTMENTS_URL,
            {"profile": str(kid.id), "amount": 50, "reason": "Great week"},
            format="json",
        )
        assert resp.status_code == 201
        note = Notification.objects.get(profile=kid, type=Notification.Type.POINTS_ADJUSTED)
        assert note.title == "Points Adjusted"  # Kids 1.3: kid-bound title carries no name
        assert note.body == "50 pts have been added to your profile. For: Great week"

    def test_negative_adjustment_says_removed(self, admin_client, household):
        """Criterion 2: negative amount renders 'removed' with the absolute value."""
        kid = ProfileFactory(household=household, name="Ben", points_balance=100)
        resp = admin_client.post(
            ADJUSTMENTS_URL,
            {"profile": str(kid.id), "amount": -30, "reason": "Broke a rule"},
            format="json",
        )
        assert resp.status_code == 201
        note = Notification.objects.get(profile=kid, type=Notification.Type.POINTS_ADJUSTED)
        assert note.title == "Points Adjusted"  # Kids 1.3: kid-bound title carries no name
        assert note.body == "30 pts have been removed from your profile. For: Broke a rule"

    def test_no_reason_omits_for_segment_entirely(self, admin_client, household):
        """Criterion 3: blank reason -> no ' For:' segment, no trailing text."""
        kid = ProfileFactory(household=household, name="Zoe", points_balance=0)
        resp = admin_client.post(ADJUSTMENTS_URL, {"profile": str(kid.id), "amount": 20}, format="json")
        assert resp.status_code == 201
        note = Notification.objects.get(profile=kid, type=Notification.Type.POINTS_ADJUSTED)
        assert note.body == "20 pts have been added to your profile."
        assert "For:" not in note.body

    def test_one_push_per_adjustment_to_the_adjusted_profile(self, admin_client, household):
        """Criterion 5: idempotent replays don't double-notify; only the
        adjusted kid gets the notification."""
        kid = ProfileFactory(household=household, name="Ada", points_balance=0)
        other = ProfileFactory(household=household, name="Sam", points_balance=0)
        payload = {
            "profile": str(kid.id),
            "amount": 10,
            "reason": "x",
            "idempotency_key": "adj-push-key-1",
        }
        first = admin_client.post(ADJUSTMENTS_URL, payload, format="json")
        replay = admin_client.post(ADJUSTMENTS_URL, payload, format="json")
        assert first.status_code == 201
        assert replay.status_code == 200  # replay returns the existing row
        assert Notification.objects.filter(type=Notification.Type.POINTS_ADJUSTED).count() == 1
        note = Notification.objects.get(type=Notification.Type.POINTS_ADJUSTED)
        assert note.profile_id == kid.id
        assert Notification.objects.filter(profile=other).count() == 0

    def test_disabled_notifications_profile_gets_no_row(self, admin_client, household):
        """The standard notify() gate applies — no row for opted-out kids."""
        kid = ProfileFactory(household=household, name="Quiet", points_balance=0)
        kid.notifications_enabled = False
        kid.save(update_fields=["notifications_enabled"])
        resp = admin_client.post(ADJUSTMENTS_URL, {"profile": str(kid.id), "amount": 5}, format="json")
        assert resp.status_code == 201  # adjustment still books
        assert not Notification.objects.filter(profile=kid).exists()
