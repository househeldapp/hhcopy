"""Create-chore push fan-out — deferred to ONE post-commit bulk publish (Perf PR 2).

perform_create → generate_instances_for_chore(notify_assigned=True) used to
call notify() WITHOUT defer_push: a blocking Expo HTTPS round-trip per
assignee INSIDE the create-chore request (and inside the service's atomic
block). Near-regression of the request_assignments PERF #6 fix — same
contract now applies here: notification rows unchanged, push ships once via
send_expo_push_bulk registered on transaction.on_commit (so a rollback can't
push for rows that never landed, and the 201 never waits on Expo).
"""

from __future__ import annotations

from datetime import date, time, timedelta
from unittest.mock import patch

import pytest

from apps.chores.models import Chore, ChoreAssignment
from apps.chores.services import generate_instances_for_chore
from apps.notifications.models import DeviceToken, Notification
from apps.users.admin_token import issue_admin_token
from factories import ChoreFactory, HouseholdSubscriptionFactory, ProfileFactory

pytestmark = pytest.mark.django_db


@pytest.fixture()
def owner_client(api_client, household):
    api_client.force_authenticate(user=household.owner)
    return api_client


def _entitled_admin(client, household):
    HouseholdSubscriptionFactory(household=household, active=True)
    token, _ = issue_admin_token(household)
    client.credentials(HTTP_X_ADMIN_TOKEN=token)


def _kid_with_device(household, name):
    kid = ProfileFactory(household=household, name=name)
    DeviceToken.objects.create(
        profile=kid,
        token=f"ExponentPushToken[{name}-device]",
        platform=DeviceToken.Platform.IOS,
        is_active=True,
    )
    return kid


def _daily_chore(household):
    return ChoreFactory(
        household=household,
        schedule_type=Chore.ScheduleType.RECURRING,
        recurrence_pattern=Chore.RecurrencePattern.DAILY,
        complete_by_time=time(9, 0),
    )


class TestServiceDefersPush:
    def test_one_bulk_push_after_commit_zero_inline_sends(self, household, django_capture_on_commit_callbacks):
        chore = _daily_chore(household)
        kid1 = _kid_with_device(household, "Ada")
        kid2 = _kid_with_device(household, "Sam")
        ChoreAssignment.objects.create(chore=chore, profile=kid1, rotation_order=0)
        ChoreAssignment.objects.create(chore=chore, profile=kid2, rotation_order=1)

        with (
            patch("apps.chores.services.send_expo_push_bulk") as mock_bulk,
            patch("apps.notifications.services.send_expo_push") as mock_single,
        ):
            with django_capture_on_commit_callbacks(execute=True):
                generate_instances_for_chore(
                    chore=chore,
                    start_date=date.today(),
                    end_date=date.today(),
                    notify_assigned=True,
                )
                # Nothing may ship inside the transaction — the request must
                # not block on Expo, and a rollback must not have pushed.
                assert mock_bulk.call_count == 0

            assert mock_bulk.call_count == 1
        assert mock_single.call_count == 0

        (batch,) = mock_bulk.call_args.args
        assert {n.profile_id for n in batch} == {kid1.id, kid2.id}
        # Rows themselves are unchanged behavior: one per assignee, today only.
        assert Notification.objects.filter(type=Notification.Type.CHORE_ASSIGNED).count() == 2

    def test_no_today_recipients_skips_the_bulk_dispatch(self, household, django_capture_on_commit_callbacks):
        chore = _daily_chore(household)
        kid = _kid_with_device(household, "Ada")
        ChoreAssignment.objects.create(chore=chore, profile=kid, rotation_order=0)
        tomorrow = date.today() + timedelta(days=1)

        with patch("apps.chores.services.send_expo_push_bulk") as mock_bulk:
            with django_capture_on_commit_callbacks(execute=True):
                generate_instances_for_chore(
                    chore=chore,
                    start_date=tomorrow,
                    end_date=tomorrow,
                    notify_assigned=True,
                )
            assert mock_bulk.call_count == 0
        assert Notification.objects.filter(type=Notification.Type.CHORE_ASSIGNED).count() == 0

    def test_disabled_recipient_excluded_from_batch(self, household, django_capture_on_commit_callbacks):
        chore = _daily_chore(household)
        kid_on = _kid_with_device(household, "Ada")
        kid_off = ProfileFactory(household=household, name="Sam", notifications_enabled=False)
        ChoreAssignment.objects.create(chore=chore, profile=kid_on, rotation_order=0)
        ChoreAssignment.objects.create(chore=chore, profile=kid_off, rotation_order=1)

        with patch("apps.chores.services.send_expo_push_bulk") as mock_bulk:
            with django_capture_on_commit_callbacks(execute=True):
                generate_instances_for_chore(
                    chore=chore,
                    start_date=date.today(),
                    end_date=date.today(),
                    notify_assigned=True,
                )
            assert mock_bulk.call_count == 1
        (batch,) = mock_bulk.call_args.args
        assert {n.profile_id for n in batch} == {kid_on.id}


class TestCreateChoreEndpoint:
    def test_create_chore_201_with_one_batched_publish(
        self, owner_client, household, django_capture_on_commit_callbacks
    ):
        kid1 = _kid_with_device(household, "Ada")
        kid2 = _kid_with_device(household, "Sam")
        _entitled_admin(owner_client, household)

        with patch("apps.notifications.push.PushClient") as mock_push_client:
            mock_push_client.return_value.publish_multiple.return_value = []
            with django_capture_on_commit_callbacks(execute=True):
                resp = owner_client.post(
                    "/api/chores/",
                    {
                        "name": "Vacuum",
                        "schedule_type": "recurring",
                        "recurrence_pattern": "daily",
                        "reward_points": 15,
                        "complete_by_time": "09:00:00",
                        "assignments": [
                            {"profile_id": str(kid1.id)},
                            {"profile_id": str(kid2.id)},
                        ],
                    },
                    format="json",
                )
            assert resp.status_code == 201, resp.content

        # One publish_multiple for the whole create — the old inline path
        # made one Expo round-trip PER assignee (send_expo_push each).
        assert mock_push_client.return_value.publish_multiple.call_count == 1
        assert (
            Notification.objects.filter(
                type=Notification.Type.CHORE_ASSIGNED,
                profile__in=[kid1, kid2],
            ).count()
            == 2
        )
