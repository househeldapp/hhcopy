"""Apple IAP provider columns + the anti-bleed binding constraint.

Design a1 (docs/sweeps/APPLE_IAP_STOREKIT_SCOPE_RECON.md §10.1): the $1 consent
charge stays on Stripe; the recurring subscription moves to StoreKit.

★ Additive only — every column is nullable or defaulted, and `provider` defaults
to "stripe", so existing rows keep their exact current behaviour and no data
migration is needed. There is no backfill step and none is owed.

★ The operation that matters is `unique_apple_original_transaction_id`. One
Apple subscription must entitle at most ONE household, and Apple delivers
notifications at least once and possibly concurrently — so a service-layer check
alone can lose a race. This constraint is what makes double-binding impossible
rather than unlikely. Partial (non-empty) so that Stripe-only rows, which all
share "", do not collide with each other.

★ First migration to ship under a SINGLE deploy mechanism (PR #716 retired
deploy-backend.yml). Previously two release phases raced on `manage.py migrate`;
now exactly one release phase applies this.
"""

import django.db.models.deletion
import uuid
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("subscriptions", "0004_play_external_transaction_reporting"),
        ("users", "0013_household_daily_checkin_hour_and_more"),
    ]

    operations = [
        migrations.CreateModel(
            name="AppleBindingConflict",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("apple_original_transaction_id", models.CharField(db_index=True, max_length=64)),
                (
                    "source",
                    models.CharField(
                        choices=[
                            ("notification", "App Store Server Notification"),
                            ("client_sync", "Client-triggered verification"),
                            ("restore", "Restore purchases"),
                        ],
                        max_length=16,
                    ),
                ),
                ("apple_environment", models.CharField(blank=True, default="", max_length=16)),
                ("metadata", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={
                "db_table": "apple_binding_conflicts",
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddField(
            model_name="householdsubscription",
            name="apple_account_token",
            field=models.UUIDField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="householdsubscription",
            name="apple_auto_renew",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="householdsubscription",
            name="apple_environment",
            field=models.CharField(
                blank=True,
                choices=[("", "Unknown"), ("Sandbox", "Sandbox"), ("Production", "Production")],
                default="",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="householdsubscription",
            name="apple_expires_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="householdsubscription",
            name="apple_is_revoked",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="householdsubscription",
            name="apple_original_transaction_id",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="householdsubscription",
            name="apple_product_id",
            field=models.CharField(blank=True, default="", max_length=128),
        ),
        migrations.AddField(
            model_name="householdsubscription",
            name="provider",
            field=models.CharField(
                choices=[("stripe", "Stripe"), ("apple", "Apple App Store")], default="stripe", max_length=16
            ),
        ),
        migrations.AddConstraint(
            model_name="householdsubscription",
            constraint=models.UniqueConstraint(
                condition=models.Q(("apple_original_transaction_id", ""), _negated=True),
                fields=("apple_original_transaction_id",),
                name="unique_apple_original_transaction_id",
            ),
        ),
        migrations.AddConstraint(
            model_name="householdsubscription",
            constraint=models.UniqueConstraint(
                condition=models.Q(("apple_account_token__isnull", False)),
                fields=("apple_account_token",),
                name="unique_apple_account_token",
            ),
        ),
        migrations.AddField(
            model_name="applebindingconflict",
            name="claimant_household",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="apple_binding_conflicts_as_claimant",
                to="users.household",
            ),
        ),
        migrations.AddField(
            model_name="applebindingconflict",
            name="incumbent_household",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="apple_binding_conflicts_as_incumbent",
                to="users.household",
            ),
        ),
        migrations.AddIndex(
            model_name="applebindingconflict",
            index=models.Index(
                fields=["apple_original_transaction_id", "-created_at"], name="abc_orig_txn_created_idx"
            ),
        ),
    ]
