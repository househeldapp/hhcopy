"""Idempotency keys on AllowancePayment + PointTransaction.

Adds nullable string fields with partial unique constraints so legacy rows
(blank string) don't conflict and only client-supplied keys are deduped.
"""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("allowance", "0002_allowanceconfig_custom_rules_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="allowancepayment",
            name="idempotency_key",
            field=models.CharField(blank=True, db_index=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="pointtransaction",
            name="idempotency_key",
            field=models.CharField(blank=True, db_index=True, default="", max_length=64),
        ),
        migrations.AddConstraint(
            model_name="allowancepayment",
            constraint=models.UniqueConstraint(
                condition=models.Q(idempotency_key__gt=""),
                fields=("idempotency_key",),
                name="unique_allowance_payment_idempotency_key",
            ),
        ),
        migrations.AddConstraint(
            model_name="pointtransaction",
            constraint=models.UniqueConstraint(
                condition=models.Q(idempotency_key__gt=""),
                fields=("idempotency_key",),
                name="unique_point_transaction_idempotency_key",
            ),
        ),
    ]
