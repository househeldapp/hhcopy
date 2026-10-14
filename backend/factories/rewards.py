"""factory-boy factories for the rewards app (Reward, Redemption)."""

from __future__ import annotations

import factory

from apps.rewards.models import Redemption, Reward

from .users import HouseholdFactory, ProfileFactory


class RewardFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Reward

    household = factory.SubFactory(HouseholdFactory)
    name = factory.Sequence(lambda n: f"Reward {n}")
    icon = "🎁"
    # Sweep S-17: the MODEL defaults are scheduling ON + approval OFF, which is
    # the shape S-17 is about (a scheduled reward now needs a date and a parent).
    # Tests that don't care about scheduling mean an instant reward, so say so;
    # scheduling tests opt in with requires_scheduling=True.
    requires_scheduling = False


class RedemptionFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Redemption

    reward = factory.SubFactory(RewardFactory)
    # Redeemer defaults to a profile in the reward's household.
    profile = factory.SubFactory(
        ProfileFactory,
        household=factory.SelfAttribute("..reward.household"),
    )
    points_spent = 50
