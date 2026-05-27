"""factory-boy factories for the subscriptions app."""

from __future__ import annotations

import factory

from apps.subscriptions.models import HouseholdSubscription, SubscriptionPlan

from .users import HouseholdFactory


class SubscriptionPlanFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = SubscriptionPlan

    stripe_price_id = factory.Sequence(lambda n: f"price_test_{n}")
    stripe_product_id = factory.Sequence(lambda n: f"prod_test_{n}")
    name = factory.Sequence(lambda n: f"Plan {n}")
    amount_cents = 799
    interval = SubscriptionPlan.Interval.MONTHLY


class HouseholdSubscriptionFactory(factory.django.DjangoModelFactory):
    """HouseholdSubscription. household is OneToOne — each call makes its own.

    Use the `active` trait for an active subscription:
        HouseholdSubscriptionFactory(active=True)
    """

    class Meta:
        model = HouseholdSubscription

    household = factory.SubFactory(HouseholdFactory)
    plan = factory.SubFactory(SubscriptionPlanFactory)
    status = HouseholdSubscription.Status.NONE

    class Params:
        active = factory.Trait(status=HouseholdSubscription.Status.ACTIVE)
        trialing = factory.Trait(status=HouseholdSubscription.Status.TRIALING)
