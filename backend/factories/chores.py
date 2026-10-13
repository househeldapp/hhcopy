"""factory-boy factories for the chores app (Chore, ChoreInstance)."""

from __future__ import annotations

import factory
from django.utils import timezone

from apps.chores.models import Chore, ChoreInstance

from .users import HouseholdFactory, ProfileFactory


class ChoreFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Chore

    household = factory.SubFactory(HouseholdFactory)
    name = factory.Sequence(lambda n: f"Chore {n}")
    icon = "🧹"
    reward_points = 10


class ChoreInstanceFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = ChoreInstance

    chore = factory.SubFactory(ChoreFactory)
    # Default the assignee to a profile in the SAME household as the chore,
    # so instance-level tests don't accidentally cross household boundaries.
    assigned_to = factory.SubFactory(
        ProfileFactory,
        household=factory.SelfAttribute("..chore.household"),
    )
    # The household's today (Household.timezone defaults to UTC), not the test
    # machine's: completion refuses a due date after the household's today
    # (D-5), so a machine-local date would flake east of UTC after midnight.
    due_date = factory.LazyFunction(lambda: timezone.now().date())
