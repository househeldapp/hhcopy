"""Deduplicate active Reward rows per (household, name) and add a partial
unique constraint matching the chores/0004 pattern.

Forward-only data cleanup — non-canonical duplicates are deactivated, not
deleted, so the data is recoverable manually if needed. Reverse migration
is a no-op (re-activating deactivated rows would re-introduce dupes the
constraint then forbids).
"""

from __future__ import annotations

import logging

from django.db import migrations, models


logger = logging.getLogger(__name__)


def _dedupe_rewards(apps, schema_editor):
    Reward = apps.get_model("rewards", "Reward")
    Redemption = apps.get_model("rewards", "Redemption")

    grouped: dict[tuple, list] = {}
    for reward in Reward.objects.filter(is_active=True).order_by("created_at"):
        grouped.setdefault((reward.household_id, reward.name), []).append(reward)

    for (household_id, name), rewards in grouped.items():
        if len(rewards) <= 1:
            continue
        # Canonical = most redemptions, oldest as tiebreak.
        ranked = sorted(
            rewards,
            key=lambda r: (
                -Redemption.objects.filter(reward=r).count(),
                r.created_at,
            ),
        )
        canonical = ranked[0]
        losers = ranked[1:]
        loser_ids = [str(r.id) for r in losers]
        Reward.objects.filter(id__in=[r.id for r in losers]).update(is_active=False)
        logger.info(
            "[dedupe] household=%s reward_name=%r canonical=%s deactivated=%s",
            household_id,
            name,
            canonical.id,
            loser_ids,
        )


def _noop_reverse(apps, schema_editor):
    return


class Migration(migrations.Migration):
    dependencies = [
        ("rewards", "0002_rebalance_suggested_reward_prices"),
    ]

    operations = [
        migrations.RunPython(_dedupe_rewards, _noop_reverse),
        migrations.AddConstraint(
            model_name="reward",
            constraint=models.UniqueConstraint(
                fields=["household", "name"],
                condition=models.Q(is_active=True),
                name="unique_active_reward_name_per_household",
            ),
        ),
    ]
