"""Sweep S-17, the server half: a scheduled reward is never fulfilled without a
scheduled date.

#801 made the EDITORS store approval ON whenever scheduling is on. That left
every row that already carried the bad pair (scheduling on, approval off):
rewards created before #801, rewards created by onboarding (which doesn't go
through RewardSerializer.validate), and anything built on the model defaults,
which ARE that pair. The installed app reads the stored flags and skips its
schedule step for them, and the purchase view fulfilled them at once, with no
date and no parent.

The rule now lives on the model (`Reward.needs_approval`), in what the API
reports, and in the purchase view, and none of them trust the stored flag.
Every test that builds the legacy pair writes it with `.update()`, bypassing
the serializer's coercion, because that's how those rows exist in production.
"""

from __future__ import annotations

from datetime import date, timedelta
from unittest.mock import patch

import pytest

from apps.allowance.models import PointTransaction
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


def _legacy_scheduled_reward(household, **kw) -> Reward:
    """The pre-#801 shape: scheduling ON, approval OFF, written to the DB as is."""
    reward = RewardFactory(household=household, user_pricing={"__all__": 20}, **kw)
    Reward.objects.filter(pk=reward.pk).update(requires_scheduling=True, requires_approval=False)
    reward.refresh_from_db()
    assert (reward.requires_scheduling, reward.requires_approval) == (True, False)
    return reward


def _redeem(client, reward, kid, **extra):
    body = {"reward_id": str(reward.id), "profile_id": str(kid.id), **extra}
    return client.post(REDEMPTIONS_URL, body, format="json")


class TestNeedsApproval:
    def test_scheduling_implies_approval(self):
        assert Reward(requires_scheduling=True, requires_approval=False).needs_approval is True
        assert Reward(requires_scheduling=False, requires_approval=True).needs_approval is True
        # Control: the one shape that genuinely skips a parent.
        assert Reward(requires_scheduling=False, requires_approval=False).needs_approval is False

    def test_the_model_defaults_are_the_bad_pair(self):
        """Pinned so nobody 'fixes' this test by assuming the defaults are safe."""
        r = Reward()
        assert (r.requires_scheduling, r.requires_approval) == (True, False)
        assert r.needs_approval is True


class TestTheApiReportsEffectiveApproval:
    def test_a_legacy_row_is_reported_as_needing_approval(self, parent, household):
        reward = _legacy_scheduled_reward(household)
        resp = parent.get(f"{REWARDS_URL}{reward.id}/")
        assert resp.status_code == 200, resp.content
        # Installed apps gate their schedule step on this flag.
        assert resp.data["requires_approval"] is True
        assert resp.data["requires_scheduling"] is True

    def test_control_an_instant_reward_still_reports_no_approval(self, parent, household):
        reward = RewardFactory(household=household, requires_scheduling=False, requires_approval=False)
        resp = parent.get(f"{REWARDS_URL}{reward.id}/")
        assert resp.data["requires_approval"] is False


class TestPurchaseRule:
    def test_no_date_is_rejected_and_nothing_is_debited(self, parent, household):
        kid = ProfileFactory(household=household, points_balance=100)
        reward = _legacy_scheduled_reward(household)

        resp = _redeem(parent, reward, kid)

        assert resp.status_code == 400, resp.content
        assert "scheduled_date" in resp.data
        kid.refresh_from_db()
        assert kid.points_balance == 100
        assert not Redemption.objects.filter(reward=reward).exists()
        assert not PointTransaction.objects.filter(profile=kid).exists()

    def test_with_a_date_it_waits_for_a_parent_never_fulfilled_at_purchase(self, parent, household):
        kid = ProfileFactory(household=household, points_balance=100)
        reward = _legacy_scheduled_reward(household)
        day = date.today() + timedelta(days=3)

        resp = _redeem(parent, reward, kid, scheduled_date=day.isoformat(), scheduled_time="16:30")

        assert resp.status_code == 201, resp.content
        redemption = Redemption.objects.get(reward=reward)
        assert redemption.status == Redemption.Status.PENDING
        assert redemption.scheduled_date == day
        assert redemption.delivered_at is None
        assert redemption.processed_at is None

    def test_parents_are_asked_to_approve_it(self, parent, household):
        kid = ProfileFactory(household=household, points_balance=100)
        reward = _legacy_scheduled_reward(household)
        with patch("apps.rewards.views.notify_admins") as notify_admins:
            _redeem(parent, reward, kid, scheduled_date=(date.today() + timedelta(days=1)).isoformat())
        notify_admins.assert_called_once()

    def test_control_an_unscheduled_no_approval_reward_is_still_instant(self, parent, household):
        """Without this, 'never fulfilled at purchase' could pass by breaking
        instant rewards altogether."""
        kid = ProfileFactory(household=household, points_balance=100)
        reward = RewardFactory(
            household=household,
            user_pricing={"__all__": 20},
            requires_scheduling=False,
            requires_approval=False,
        )

        resp = _redeem(parent, reward, kid)

        assert resp.status_code == 201, resp.content
        redemption = Redemption.objects.get(reward=reward)
        assert redemption.status == Redemption.Status.FULFILLED
        assert redemption.delivered_at is not None
