"""Smoke tests for the factory-boy factories.

Validates that every factory produces a persistable object with the right
relationships. Catches factory drift when models change underneath them.
"""

from __future__ import annotations

import pytest

from apps.allowance.models import AllowanceConfig
from apps.chores.models import Chore, ChoreInstance
from apps.rewards.models import Redemption, Reward
from apps.subscriptions.models import HouseholdSubscription, SubscriptionPlan
from apps.users.models import Household, Profile, User
from factories import (
    AllowanceConfigFactory,
    ChoreFactory,
    ChoreInstanceFactory,
    HouseholdFactory,
    HouseholdSubscriptionFactory,
    ProfileFactory,
    RedemptionFactory,
    RewardFactory,
    SubscriptionPlanFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db


def test_user_factory_creates_persisted_user_with_hashed_password():
    user = UserFactory()
    assert isinstance(user, User)
    assert User.objects.filter(pk=user.pk).exists()
    assert user.email
    # Password routed through create_user → hashed, and the default works.
    assert user.check_password("testpass123")


def test_user_factory_emails_are_unique():
    a = UserFactory()
    b = UserFactory()
    assert a.email != b.email


def test_household_factory_owner_and_pin():
    household = HouseholdFactory()
    assert isinstance(household, Household)
    assert household.owner_id is not None
    # master_pin is hashed and the default '1234' verifies.
    assert household.check_master_pin("1234")


def test_profile_factory_defaults_to_member():
    profile = ProfileFactory()
    assert isinstance(profile, Profile)
    assert profile.role == Profile.Role.MEMBER
    assert profile.household_id is not None


def test_profile_factory_admin_trait():
    profile = ProfileFactory(admin=True)
    assert profile.role == Profile.Role.ADMIN


def test_chore_factory():
    chore = ChoreFactory()
    assert isinstance(chore, Chore)
    assert chore.household_id is not None
    assert chore.reward_points == 10


def test_chore_instance_assignee_shares_chore_household():
    instance = ChoreInstanceFactory()
    assert isinstance(instance, ChoreInstance)
    # The assignee profile must belong to the chore's household.
    assert instance.assigned_to.household_id == instance.chore.household_id
    assert instance.status == ChoreInstance.Status.INCOMPLETE


def test_reward_factory():
    reward = RewardFactory()
    assert isinstance(reward, Reward)
    assert reward.household_id is not None


def test_reward_and_redemption_share_household():
    redemption = RedemptionFactory()
    assert isinstance(redemption, Redemption)
    assert isinstance(redemption.reward, Reward)
    assert redemption.profile.household_id == redemption.reward.household_id
    assert redemption.points_spent == 50


def test_subscription_plan_factory_unique_price_ids():
    a = SubscriptionPlanFactory()
    b = SubscriptionPlanFactory()
    assert isinstance(a, SubscriptionPlan)
    assert a.stripe_price_id != b.stripe_price_id
    assert a.interval == SubscriptionPlan.Interval.MONTHLY


def test_household_subscription_factory_traits():
    none_sub = HouseholdSubscriptionFactory()
    assert none_sub.status == HouseholdSubscription.Status.NONE
    active_sub = HouseholdSubscriptionFactory(active=True)
    assert active_sub.status == HouseholdSubscription.Status.ACTIVE


def test_allowance_config_factory():
    config = AllowanceConfigFactory()
    assert isinstance(config, AllowanceConfig)
    assert config.period == AllowanceConfig.Period.DISABLED
    weekly = AllowanceConfigFactory(weekly=True)
    assert weekly.period == AllowanceConfig.Period.WEEKLY
    assert weekly.auto_payout is True
