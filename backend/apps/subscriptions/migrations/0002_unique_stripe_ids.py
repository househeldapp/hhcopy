"""Partial unique constraints on Stripe customer + subscription IDs.

These IDs are unique upstream at Stripe, so no data cleanup is needed —
production rows already satisfy the constraint. The constraint exists to
catch local mismatches if `_resolve_household` ever maps two locals to
the same Stripe customer.
"""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("subscriptions", "0001_initial"),
    ]

    operations = [
        migrations.AddConstraint(
            model_name="householdsubscription",
            constraint=models.UniqueConstraint(
                fields=["stripe_subscription_id"],
                condition=~models.Q(stripe_subscription_id=""),
                name="unique_stripe_subscription_id",
            ),
        ),
        migrations.AddConstraint(
            model_name="householdsubscription",
            constraint=models.UniqueConstraint(
                fields=["stripe_customer_id"],
                condition=~models.Q(stripe_customer_id=""),
                name="unique_stripe_customer_id",
            ),
        ),
    ]
