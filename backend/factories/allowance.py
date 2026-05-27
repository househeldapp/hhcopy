"""factory-boy factories for the allowance app."""

from __future__ import annotations

import factory

from apps.allowance.models import AllowanceConfig

from .users import HouseholdFactory


class AllowanceConfigFactory(factory.django.DjangoModelFactory):
    """Household allowance config (OneToOne with Household). Defaults to
    DISABLED period; use the `weekly` trait for an active weekly schedule."""

    class Meta:
        model = AllowanceConfig

    household = factory.SubFactory(HouseholdFactory)
    period = AllowanceConfig.Period.DISABLED

    class Params:
        weekly = factory.Trait(
            period=AllowanceConfig.Period.WEEKLY,
            auto_payout=True,
        )
