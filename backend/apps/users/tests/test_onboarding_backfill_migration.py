"""Tests for the 0009_backfill_onboarding_completed_at data migration.

Calls the migration's ``backfill`` function directly against the live
apps registry. Simpler + faster than the MigrationExecutor schema-
roll-back dance, and exercises the same code path.

Idempotency check: re-calling the function against already-stamped
rows is a no-op.
"""

from __future__ import annotations

import importlib
from datetime import timedelta

import pytest
from django.apps import apps as django_apps
from django.utils import timezone

from apps.users.models import Household, User

_MIGRATION_MODULE = "apps.users.migrations.0009_backfill_onboarding_completed_at"


def _backfill():
    module = importlib.import_module(_MIGRATION_MODULE)
    module.backfill(django_apps, None)


@pytest.mark.django_db
class TestBackfillOnboardingCompletedAt:
    def test_stamps_null_rows_with_created_at(self):
        user = User.objects.create_user(email="legacy@example.com", password="pw")
        household = Household(owner=user, name="Legacy Family")
        household.set_master_pin("1234")
        household.save()
        # Explicitly null the field after save — auto-stamping happens
        # during signup-and-claim now, but the legacy row state is
        # "household exists, onboarding never completed".
        Household.objects.filter(pk=household.pk).update(onboarding_completed_at=None)
        household.refresh_from_db()
        original_created_at = household.created_at
        assert household.onboarding_completed_at is None

        _backfill()

        household.refresh_from_db()
        # Stamped to original created_at (modulo DB datetime precision).
        assert household.onboarding_completed_at is not None
        delta = abs((household.onboarding_completed_at - original_created_at).total_seconds())
        assert delta < 1

    def test_does_not_overwrite_existing_stamps(self):
        user = User.objects.create_user(email="stamped@example.com", password="pw")
        household = Household(owner=user, name="Already Stamped")
        household.set_master_pin("1234")
        household.save()
        pre_stamp = timezone.now() - timedelta(days=10)
        Household.objects.filter(pk=household.pk).update(onboarding_completed_at=pre_stamp)

        _backfill()

        household.refresh_from_db()
        # Stamp unchanged.
        assert household.onboarding_completed_at is not None
        delta = abs((household.onboarding_completed_at - pre_stamp).total_seconds())
        assert delta < 1

    def test_idempotent_second_call_is_noop(self):
        user = User.objects.create_user(email="legacy2@example.com", password="pw")
        household = Household(owner=user, name="Legacy 2")
        household.set_master_pin("1234")
        household.save()
        Household.objects.filter(pk=household.pk).update(onboarding_completed_at=None)

        _backfill()
        household.refresh_from_db()
        first_stamp = household.onboarding_completed_at

        _backfill()
        household.refresh_from_db()
        # No change between runs — second call hits the
        # onboarding_completed_at__isnull=True filter and finds 0 rows.
        assert household.onboarding_completed_at == first_stamp

    def test_mixed_population_only_stamps_nulls(self):
        # Two households: one stamped, one not.
        u1 = User.objects.create_user(email="u1@example.com", password="pw")
        h1 = Household(owner=u1, name="Already")
        h1.set_master_pin("1111")
        h1.save()
        pre_stamp = timezone.now() - timedelta(days=5)
        Household.objects.filter(pk=h1.pk).update(onboarding_completed_at=pre_stamp)

        u2 = User.objects.create_user(email="u2@example.com", password="pw")
        h2 = Household(owner=u2, name="Legacy")
        h2.set_master_pin("2222")
        h2.save()
        Household.objects.filter(pk=h2.pk).update(onboarding_completed_at=None)

        _backfill()

        h1.refresh_from_db()
        h2.refresh_from_db()
        # h1 untouched.
        assert h1.onboarding_completed_at is not None
        assert abs((h1.onboarding_completed_at - pre_stamp).total_seconds()) < 1
        # h2 stamped.
        assert h2.onboarding_completed_at is not None
        assert abs((h2.onboarding_completed_at - h2.created_at).total_seconds()) < 1
