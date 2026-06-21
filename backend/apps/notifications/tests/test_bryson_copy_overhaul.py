"""Bryson notification-copy overhaul (Phase 1) — body-string assertions.

Covers the three conditional bodies Bryson's rewrite introduced, exercised
through the real view code paths (not by re-stating the f-strings):

  1. Chore approved — splits on points (0 pts -> no "You earned" line).
  2. Chore rejected — splits on the parent's note.
  3. Reward denied  — splits on the parent's reason.

Titles are covered by the existing Title-Case source scan
(test_notification_titles_title_case.py); this file pins the *bodies*.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from apps.chores.models import ChoreInstance
from apps.notifications.models import Notification
from apps.rewards.models import Redemption
from apps.users.admin_token import issue_admin_token
from factories import (
    ChoreFactory,
    ChoreInstanceFactory,
    HouseholdSubscriptionFactory,
    ProfileFactory,
    RedemptionFactory,
)

pytestmark = pytest.mark.django_db


# Push fan-out hits the network; silence it module-wide.
@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


@pytest.fixture()
def admin_client(api_client, household):
    """Owner JWT + admin token + active subscription (approve/reject/deny)."""
    HouseholdSubscriptionFactory(household=household, active=True)
    api_client.force_authenticate(user=household.owner)
    token, _ = issue_admin_token(household)
    api_client.credentials(HTTP_X_ADMIN_TOKEN=token)
    return api_client


def _awaiting(household, *, name, kid_name, reward_points):
    chore = ChoreFactory(
        household=household,
        name=name,
        requires_approval=True,
        reward_points=reward_points,
    )
    kid = ProfileFactory(household=household, name=kid_name)
    inst = ChoreInstanceFactory(chore=chore, assigned_to=kid)
    inst.status = ChoreInstance.Status.AWAITING_APPROVAL
    inst.save(update_fields=["status"])
    return inst


def _body(profile, ntype):
    return Notification.objects.get(profile=profile, type=ntype).body


class TestChoreApprovedPointsSplit:
    def test_with_points_includes_earned_line(self, admin_client, household):
        inst = _awaiting(household, name="Wash the Car", kid_name="Sam", reward_points=15)
        resp = admin_client.post(f"/api/chores/instances/{inst.id}/approve/", {}, format="json")
        assert resp.status_code == 200
        body = _body(inst.assigned_to, Notification.Type.CHORE_APPROVED)
        assert body == 'Sam - "Wash the Car" has been approved. You earned 15 pts.'

    def test_zero_points_omits_earned_line(self, admin_client, household):
        inst = _awaiting(household, name="Make Bed", kid_name="Ada", reward_points=0)
        resp = admin_client.post(f"/api/chores/instances/{inst.id}/approve/", {}, format="json")
        assert resp.status_code == 200
        body = _body(inst.assigned_to, Notification.Type.CHORE_APPROVED)
        assert body == 'Ada - "Make Bed" has been approved.'
        assert "You earned" not in body


class TestChoreRejectedNoteSplit:
    def test_with_note_appends_parent_note(self, admin_client, household):
        inst = _awaiting(household, name="Take Out Trash", kid_name="Sam", reward_points=10)
        resp = admin_client.post(
            f"/api/chores/instances/{inst.id}/reject/",
            {"feedback": "Bin is still full"},
            format="json",
        )
        assert resp.status_code == 200
        body = _body(inst.assigned_to, Notification.Type.CHORE_REJECTED)
        assert body == 'Sam - "Take Out Trash" was rejected. Bin is still full'

    def test_without_note_adds_try_again_nudge(self, admin_client, household):
        # Notif refresh (v2): no-note redo gains a "Please try again." nudge.
        inst = _awaiting(household, name="Sweep Floor", kid_name="Ada", reward_points=10)
        resp = admin_client.post(f"/api/chores/instances/{inst.id}/reject/", {}, format="json")
        assert resp.status_code == 200
        body = _body(inst.assigned_to, Notification.Type.CHORE_REJECTED)
        assert body == 'Ada - "Sweep Floor" was rejected. Please try again.'


class TestRequestDeclinedNoteSplit:
    def _pending_request(self, household, *, name, kid_name):
        chore = ChoreFactory(household=household, name=name, schedule_type="on_request")
        kid = ProfileFactory(household=household, name=kid_name)
        inst = ChoreInstanceFactory(chore=chore, assigned_to=kid)
        inst.status = ChoreInstance.Status.PENDING_REQUEST
        inst.save(update_fields=["status"])
        return inst

    def test_with_note_appends_parent_reason(self, admin_client, household):
        inst = self._pending_request(household, name="Mow the Lawn", kid_name="Sam")
        resp = admin_client.post(
            f"/api/chores/instances/{inst.id}/decline-request/",
            {"feedback": "Not until your room is clean"},
            format="json",
        )
        assert resp.status_code == 200
        body = _body(inst.assigned_to, Notification.Type.CHORE_REQUEST_DECLINED)
        assert body == 'Sam - Your request to "Mow the Lawn" was declined. Not until your room is clean'

    def test_without_note_is_bare_sentence(self, admin_client, household):
        inst = self._pending_request(household, name="Walk the Dog", kid_name="Ada")
        resp = admin_client.post(f"/api/chores/instances/{inst.id}/decline-request/", {}, format="json")
        assert resp.status_code == 200
        body = _body(inst.assigned_to, Notification.Type.CHORE_REQUEST_DECLINED)
        assert body == 'Ada - Your request to "Walk the Dog" was declined.'


class TestNewChoreAssignment:
    """CHORE_ASSIGNED is wired for the event-based path: a chore created and
    assigned now, due today, fires "New Chore Assignment". The nightly cron
    (daily auto-generation) deliberately leaves this silent — Phase 2."""

    def test_chore_created_due_today_notifies_assignee(self, household):
        from datetime import date, time

        from apps.chores.services import generate_instances_for_chore

        kid = ProfileFactory(household=household, name="Sam")
        chore = ChoreFactory(
            household=household,
            name="Feed the Dog",
            recurrence_pattern="daily",
            complete_by_time=time(17, 30),
        )
        chore.assignments.create(profile=kid)

        with patch("apps.notifications.services.send_expo_push"):
            generate_instances_for_chore(
                chore=chore,
                start_date=date.today(),
                end_date=date.today(),
                notify_assigned=True,
            )

        body = _body(kid, Notification.Type.CHORE_ASSIGNED)
        assert body == 'Sam - You have been assigned to "Feed the Dog" and it’s due by 5:30 PM.'

    def test_cron_path_stays_silent(self, household):
        from datetime import date, time

        from apps.chores.services import generate_instances_for_chore

        kid = ProfileFactory(household=household, name="Ada")
        chore = ChoreFactory(
            household=household,
            name="Water Plants",
            recurrence_pattern="daily",
            complete_by_time=time(9, 0),
        )
        chore.assignments.create(profile=kid)

        with patch("apps.notifications.services.send_expo_push"):
            # Default notify_assigned=False — mirrors the nightly cron call.
            generate_instances_for_chore(chore=chore, start_date=date.today(), end_date=date.today())

        assert not Notification.objects.filter(profile=kid, type=Notification.Type.CHORE_ASSIGNED).exists()


class TestRewardDeniedReasonSplit:
    def _pending(self, household, *, reward_name, kid_name):
        kid = ProfileFactory(household=household, name=kid_name, points_balance=100)
        redemption = RedemptionFactory(
            reward__household=household,
            reward__name=reward_name,
            profile=kid,
            status=Redemption.Status.PENDING,
            points_spent=30,
        )
        return redemption

    def test_with_reason_appends_reason(self, admin_client, household):
        redemption = self._pending(household, reward_name="Movie Night", kid_name="Sam")
        resp = admin_client.post(
            f"/api/rewards/redemptions/{redemption.id}/deny/",
            {"reason": "Save it for the weekend"},
            format="json",
        )
        assert resp.status_code == 200
        body = _body(redemption.profile, Notification.Type.REWARD_DENIED)
        # Quotes normalized to a matching curly pair (source-doc typo fixed).
        assert body == "Your ‘Movie Night’ redemption was denied. Save it for the weekend"

    def test_without_reason_is_bare_sentence(self, admin_client, household):
        redemption = self._pending(household, reward_name="Extra Screen Time", kid_name="Ada")
        resp = admin_client.post(
            f"/api/rewards/redemptions/{redemption.id}/deny/",
            {},
            format="json",
        )
        assert resp.status_code == 200
        body = _body(redemption.profile, Notification.Type.REWARD_DENIED)
        assert body == "Your ‘Extra Screen Time’ redemption was denied."
