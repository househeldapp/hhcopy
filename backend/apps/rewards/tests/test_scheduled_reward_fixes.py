"""Sweep S-17 and S-18 — scheduled rewards.

S-17: every reward editor locks "Require approval" on while "Require
scheduling" is on ("Scheduled rewards always require approval"), but the
create defaults were scheduling ON + approval OFF. A no-approval reward is
fulfilled at purchase (Decision 3), so the kid got it instantly, with no date
and no parent. The server now keeps the editors' rule.

S-18: the kid's schedule step sent the time as shown ("4:38 PM"); the
serializer took ISO only and answered 400 — on Android, where picking a time
is how the step works, a scheduled reward could never be redeemed.
"""

from __future__ import annotations

from datetime import time
from unittest.mock import patch

import pytest

from apps.rewards.models import Redemption, Reward
from factories import HouseholdSubscriptionFactory, ProfileFactory, RewardFactory

pytestmark = pytest.mark.django_db

REWARDS_URL = "/api/rewards/"
REDEMPTIONS_URL = "/api/rewards/redemptions/"


@pytest.fixture(autouse=True)
def _no_push():
    with patch("apps.notifications.services.send_expo_push"):
        yield


@pytest.fixture()
def parent(parent_client, household):
    HouseholdSubscriptionFactory(household=household, active=True)
    return parent_client


class TestScheduledRewardsNeedApproval:
    def test_creating_with_the_old_defaults_stores_approval_on(self, parent):
        resp = parent.post(
            REWARDS_URL,
            {"name": "Movie Night", "requires_scheduling": True, "requires_approval": False},
            format="json",
        )
        assert resp.status_code == 201, resp.content
        assert resp.data["requires_approval"] is True
        assert Reward.objects.get(pk=resp.data["id"]).requires_approval is True

    def test_turning_scheduling_on_later_turns_approval_on(self, parent, household):
        reward = RewardFactory(household=household, requires_scheduling=False, requires_approval=False)
        resp = parent.patch(f"{REWARDS_URL}{reward.id}/", {"requires_scheduling": True}, format="json")
        assert resp.status_code == 200, resp.content
        assert Reward.objects.get(pk=reward.pk).requires_approval is True

    def test_an_unscheduled_reward_can_still_skip_approval(self, parent):
        resp = parent.post(
            REWARDS_URL,
            {"name": "Screen Time", "requires_scheduling": False, "requires_approval": False},
            format="json",
        )
        assert resp.status_code == 201
        assert resp.data["requires_approval"] is False


class TestScheduledTimeFormats:
    def _redeem(self, client, household, when: str):
        kid = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(
            household=household,
            user_pricing={"__all__": 20},
            requires_scheduling=True,
            requires_approval=True,
        )
        return client.post(
            REDEMPTIONS_URL,
            {
                "reward_id": str(reward.id),
                "profile_id": str(kid.id),
                "scheduled_date": "2026-10-15",
                "scheduled_time": when,
            },
            format="json",
        )

    @pytest.mark.parametrize("sent", ["4:38 PM", "4:38PM", "16:38"])
    def test_the_time_the_app_sends_is_accepted_and_stored(self, auth_client, household, sent):
        resp = self._redeem(auth_client, household, sent)
        assert resp.status_code == 201, resp.content
        assert Redemption.objects.get(pk=resp.data["id"]).scheduled_time == time(16, 38)
