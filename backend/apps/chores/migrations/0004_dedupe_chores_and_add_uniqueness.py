"""Deduplicate Chore + ChoreInstance rows and add uniqueness constraints.

Forward-only data cleanup. Reverse migration is a no-op for the
RunPython steps (we deactivate, not delete, so the data is recoverable
manually via Django admin or shell, but auto-reversal would be
unsafe — re-activating all the deactivated rows would re-introduce the
duplicates the constraint then forbids).
"""

from __future__ import annotations

import logging

from django.db import migrations, models


logger = logging.getLogger(__name__)


def _dedupe_chores(apps, schema_editor):
    """Per (household, name), keep the chore with the most ChoreInstance
    rows. Tiebreaker: oldest by created_at. Mark the rest is_active=False.
    Logs each group's outcome for audit.
    """
    Chore = apps.get_model("chores", "Chore")
    ChoreInstance = apps.get_model("chores", "ChoreInstance")

    # Group only active chores — already-inactive rows don't conflict with
    # the partial unique constraint we're about to add.
    grouped: dict[tuple, list] = {}
    for chore in Chore.objects.filter(is_active=True).order_by("created_at"):
        grouped.setdefault((chore.household_id, chore.name), []).append(chore)

    for (household_id, name), chores in grouped.items():
        if len(chores) <= 1:
            continue
        ranked = sorted(
            chores,
            key=lambda c: (
                -ChoreInstance.objects.filter(chore=c).count(),
                c.created_at,
            ),
        )
        canonical = ranked[0]
        losers = ranked[1:]
        loser_ids = [str(c.id) for c in losers]
        Chore.objects.filter(id__in=[c.id for c in losers]).update(is_active=False)
        logger.info(
            "[dedupe] household=%s name=%r canonical=%s deactivated=%s",
            household_id,
            name,
            canonical.id,
            loser_ids,
        )


def _dedupe_chore_instances(apps, schema_editor):
    """Per (chore, assigned_to, due_date), keep the row with the most
    progress. Status precedence (most-progressed first):
      approved > awaiting_approval > pending_request > rejected
      > upcoming > incomplete
    Tiebreak by oldest created_at. Delete the rest.
    """
    ChoreInstance = apps.get_model("chores", "ChoreInstance")

    status_rank = {
        "approved": 0,
        "awaiting_approval": 1,
        "pending_request": 2,
        "rejected": 3,
        "upcoming": 4,
        "incomplete": 5,
    }

    grouped: dict[tuple, list] = {}
    for inst in ChoreInstance.objects.all().order_by("created_at"):
        grouped.setdefault((inst.chore_id, inst.assigned_to_id, inst.due_date), []).append(inst)

    for key, instances in grouped.items():
        if len(instances) <= 1:
            continue
        ranked = sorted(
            instances,
            key=lambda i: (status_rank.get(i.status, 99), i.created_at),
        )
        canonical = ranked[0]
        losers = ranked[1:]
        loser_ids = [str(i.id) for i in losers]
        ChoreInstance.objects.filter(id__in=[i.id for i in losers]).delete()
        logger.info(
            "[dedupe] chore=%s assigned_to=%s due_date=%s canonical=%s deleted=%s",
            key[0],
            key[1],
            key[2],
            canonical.id,
            loser_ids,
        )


def _noop_reverse(apps, schema_editor):
    """Reverse is a no-op — see module docstring."""
    return


class Migration(migrations.Migration):
    dependencies = [
        ("chores", "0003_chore_last_on_request_reminder_and_more"),
    ]

    operations = [
        # 1. Deactivate duplicate Chore rows so the partial unique constraint
        #    can be added without IntegrityError.
        migrations.RunPython(_dedupe_chores, _noop_reverse),
        # 2. Delete duplicate ChoreInstance rows so the (chore, assigned_to,
        #    due_date) unique constraint can be added.
        migrations.RunPython(_dedupe_chore_instances, _noop_reverse),
        # 3. Disallow new active duplicates on the same household+name.
        migrations.AddConstraint(
            model_name="chore",
            constraint=models.UniqueConstraint(
                fields=["household", "name"],
                condition=models.Q(is_active=True),
                name="unique_active_chore_name_per_household",
            ),
        ),
        # 4. Disallow same-day duplicates of the same instance.
        migrations.AddConstraint(
            model_name="choreinstance",
            constraint=models.UniqueConstraint(
                fields=["chore", "assigned_to", "due_date"],
                name="unique_chore_instance_per_day",
            ),
        ),
    ]
