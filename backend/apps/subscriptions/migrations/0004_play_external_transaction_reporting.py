"""Google Play `externaltransactions` reporting: outbox + link tokens.

Two CreateModels, no data migration, no backfill.

★ Deploy note (DEFERRED.md, "the two-Heroku-release gap"): `househeld-prod-api`
has two independent deploy mechanisms and BOTH run `backend/Procfile`'s release
phase. The gap between them is now ~1 second and the order is non-deterministic,
and Django takes no lock across a `migrate` run — so two release phases can both
see an unapplied migration. Apply this one deliberately BEFORE merging the
release PR:

    heroku run python manage.py migrate --app househeld-prod-api

Both release phases should then log "No migrations to apply.", which is also the
verification.
"""

import uuid

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('subscriptions', '0003_scheduled_plan_change'),
        ('users', '0013_household_daily_checkin_hour_and_more'),
    ]

    operations = [
        migrations.CreateModel(
            name='ExternalTransactionReport',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('external_transaction_id', models.CharField(max_length=63)),
                ('initial_external_transaction_id', models.CharField(blank=True, default='', max_length=63)),
                ('stripe_subscription_id', models.CharField(blank=True, db_index=True, default='', max_length=128)),
                ('stripe_invoice_id', models.CharField(blank=True, default='', max_length=128)),
                ('stripe_charge_id', models.CharField(blank=True, default='', max_length=128)),
                ('kind', models.CharField(choices=[('initial', 'Initial'), ('renewal', 'Renewal'), ('proration', 'Proration'), ('refund', 'Refund')], max_length=16)),
                ('amount_micros', models.BigIntegerField(default=0)),
                ('tax_micros', models.BigIntegerField(default=0)),
                ('currency', models.CharField(default='usd', max_length=8)),
                ('refunded_micros', models.BigIntegerField(default=0)),
                ('region_code', models.CharField(default='US', max_length=2)),
                ('transaction_time', models.DateTimeField()),
                ('state', models.CharField(choices=[('pending', 'Pending'), ('reported', 'Reported'), ('failed', 'Failed')], default='pending', max_length=16)),
                ('attempts', models.IntegerField(default=0)),
                ('last_error', models.TextField(blank=True, default='')),
                ('reported_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('household', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='external_transaction_reports', to='users.household')),
            ],
            options={
                'db_table': 'external_transaction_reports',
                'ordering': ['-created_at'],
            },
        ),
        migrations.CreateModel(
            name='AndroidLinkToken',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('token', models.CharField(max_length=1024)),
                ('consumed_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('household', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='android_link_tokens', to='users.household')),
                ('consumed_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='consumed_tokens', to='subscriptions.externaltransactionreport')),
            ],
            options={
                'db_table': 'android_link_tokens',
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='externaltransactionreport',
            index=models.Index(fields=['state', 'created_at'], name='etr_state_created_idx'),
        ),
        migrations.AddConstraint(
            model_name='externaltransactionreport',
            constraint=models.UniqueConstraint(fields=('external_transaction_id',), name='uniq_external_transaction_id'),
        ),
        migrations.AddConstraint(
            model_name='externaltransactionreport',
            constraint=models.UniqueConstraint(condition=models.Q(('stripe_invoice_id', ''), _negated=True), fields=('stripe_invoice_id',), name='uniq_etr_stripe_invoice_id_nonempty'),
        ),
        migrations.AddIndex(
            model_name='androidlinktoken',
            index=models.Index(fields=['household', 'consumed_at'], name='alt_household_consumed_idx'),
        ),
    ]
