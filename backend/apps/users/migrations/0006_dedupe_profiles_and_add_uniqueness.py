"""Deduplicate active Profile rows per (household, name) and add a partial
unique constraint. Mirrors the chores/0004 + rewards/0003 pattern.

Canonical pick: profile with most ChoreInstance rows; tiebreak by oldest
created_at. Losers are deactivated, never deleted.
"""

from __future__ import annotations

import logging

from django.db import migrations, models


logger = logging.getLogger(__name__)


def _dedupe_profiles(apps, schema_editor):
    Profile = apps.get_model("users", "Profile")
    ChoreInstance = apps.get_model("chores", "ChoreInstance")

    grouped: dict[tuple, list] = {}
    for profile in Profile.objects.filter(is_active=True).order_by("created_at"):
        grouped.setdefault((profile.household_id, profile.name), []).append(profile)

    for (household_id, name), profiles in grouped.items():
        if len(profiles) <= 1:
            continue
        ranked = sorted(
            profiles,
            key=lambda p: (
                -ChoreInstance.objects.filter(assigned_to=p).count(),
                p.created_at,
            ),
        )
        canonical = ranked[0]
        losers = ranked[1:]
        loser_ids = [str(p.id) for p in losers]
        Profile.objects.filter(id__in=[p.id for p in losers]).update(is_active=False)
        logger.info(
            "[dedupe] household=%s profile_name=%r canonical=%s deactivated=%s",
            household_id,
            name,
            canonical.id,
            loser_ids,
        )


def _noop_reverse(apps, schema_editor):
    return


class Migration(migrations.Migration):
    dependencies = [
        ("users", "0005_household_onboarding_completed_at"),
        ("chores", "0004_dedupe_chores_and_add_uniqueness"),
    ]

    operations = [
        migrations.RunPython(_dedupe_profiles, _noop_reverse),
        migrations.AddConstraint(
            model_name="profile",
            constraint=models.UniqueConstraint(
                fields=["household", "name"],
                condition=models.Q(is_active=True),
                name="unique_active_profile_name_per_household",
            ),
        ),
    ]
