"""request_assignments push fan-out — batched into ONE publish_multiple (PR-4 #6).

The parent-initiated multi-assignee request must create one notification per
assignee (behavior unchanged) but dispatch the Expo push ONCE for the whole
batch, not one blocking send per assignee.
"""

from __future__ import annotations

from datetime import date
from unittest.mock import patch

import pytest

from apps.chores.models import Chore, ChoreInstance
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


def test_request_assignments_sends_one_batched_push(owner_client, household):
    chore = ChoreFactory(household=household, schedule_type=Chore.ScheduleType.ON_REQUEST)
    kid1 = _kid_with_device(household, "Ada")
    kid2 = _kid_with_device(household, "Sam")
    _entitled_admin(owner_client, household)

    with patch("apps.notifications.push.PushClient") as mock_push_client:
        mock_push_client.return_value.publish_multiple.return_value = []
        resp = owner_client.post(
            f"/api/chores/{chore.id}/request-assignments/",
            {"assignee_ids": [str(kid1.id), str(kid2.id)], "due_date": date.today().isoformat()},
            format="json",
        )

    assert resp.status_code == 201, resp.content
    # Behavior preserved: one instance + one CHORE_REQUEST_ASSIGNED per assignee.
    assert ChoreInstance.objects.filter(chore=chore).count() == 2
    assert (
        Notification.objects.filter(profile__in=[kid1, kid2], type=Notification.Type.CHORE_REQUEST_ASSIGNED).count()
        == 2
    )
    # The whole batch goes out in ONE publish_multiple, not one per assignee.
    assert mock_push_client.return_value.publish_multiple.call_count == 1
    sent_messages = mock_push_client.return_value.publish_multiple.call_args[0][0]
    assert len(sent_messages) == 2  # one message per assignee's device token
